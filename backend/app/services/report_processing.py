"""The full-video analysis worker used by the public analysis endpoint.

The worker reads every frame in order.  Inference is scheduled by timestamp at
the configured engine rates, which keeps work bounded without imposing a video
duration or frame-count limit.  Models and OCR runtimes are cached at module
scope and reused across reports.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import logging
import math
from pathlib import Path
from time import monotonic
from typing import Any

import numpy as np
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.adapters.license_plate_detector import OpenCVPlateDetector
from app.adapters.paddle_ocr import PaddleOCRAdapter
from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.models.report import Incident, Report
from app.schemas.incidents import BoundingBox
from app.services.frame_sampling import FrameSampler
from app.services.license_plate_recognition import LicensePlateRecognitionService
from app.services.model_runtime import (
    clear_cuda_cache,
    ensure_local_weights,
    move_model_safe,
    resolve_device,
    run_yolo_predict,
)
from app.services.video_reader import VideoOpenError, VideoReader

logger = logging.getLogger(__name__)
_models: dict[tuple[str, str], tuple[Any, str]] = {}
_ocr_service: LicensePlateRecognitionService | None = None


class ModelLoadError(RuntimeError):
    """Raised when a configured, required model cannot be loaded."""


@dataclass(frozen=True)
class AnalysisOptions:
    """Optional per-run overrides supplied by the analyze endpoint."""

    mode: str = "auto"  # "auto" | "yolo" | "demo"
    confidence: float | None = None
    iou: float | None = None
    device: str | None = None


def _get_ocr_service(current_settings: Settings) -> LicensePlateRecognitionService:
    """Reuse a single PaddleOCR runtime instead of reloading per violation."""
    global _ocr_service
    if _ocr_service is None:
        _ocr_service = LicensePlateRecognitionService(
            OpenCVPlateDetector(current_settings),
            PaddleOCRAdapter(current_settings),
            current_settings,
        )
    return _ocr_service


def _model(
    name: str,
    path: str,
    *,
    requested_device: str,
    cache_subdir: str,
    current_settings: Settings,
) -> tuple[Any, str]:
    """Load and cache a YOLO model on the resolved CUDA/CPU device."""
    device_info = resolve_device(requested_device)
    cache_key = (name, f"{path}|{device_info.resolved}")
    if cache_key in _models:
        return _models[cache_key]

    try:
        local_weight = ensure_local_weights(
            path,
            cache_dir=Path(current_settings.weights_folder) / cache_subdir,
            cache_filename="best.pt",
        )
    except Exception as exc:
        raise ModelLoadError(
            f"{name} weights unavailable at '{path}': {exc}. See README.md model setup."
        ) from exc

    try:
        from ultralytics import YOLO

        model = YOLO(str(local_weight))
        active_device = move_model_safe(model, device_info.resolved)
        _models[cache_key] = (model, active_device)
        logger.info("%s model loaded path=%s device=%s", name, local_weight, active_device)
        return model, active_device
    except Exception as exc:  # pragma: no cover - depends on local model runtime
        raise ModelLoadError(f"Unable to load {name} model: {exc}") from exc


def _optional_model(
    name: str,
    path: str,
    warnings: list[str],
    *,
    allow_fallback: bool,
    requested_device: str,
    cache_subdir: str,
    current_settings: Settings,
) -> tuple[Any | None, str]:
    """Load a model, honoring strict YOLO mode vs fallback demo mode."""
    try:
        return _model(
            name,
            path,
            requested_device=requested_device,
            cache_subdir=cache_subdir,
            current_settings=current_settings,
        )
    except ModelLoadError as exc:
        if not allow_fallback:
            raise
        message = str(exc)
        warnings.append(message)
        logger.warning("%s; continuing in demo mode without this detector", message)
        return None, resolve_device(requested_device).resolved


def _normalize_label(raw: Any) -> str:
    return " ".join(str(raw).strip().lower().replace("_", " ").replace("-", " ").split())


def _boxes(
    model: Any,
    image: np.ndarray,
    confidence: float,
    *,
    iou: float = 0.45,
    imgsz: int = 640,
    device: str = "cpu",
    use_half: bool = False,
) -> list[tuple[str, float, BoundingBox]]:
    """Normalize Ultralytics output without depending on a model-specific class map."""
    results, _ = run_yolo_predict(
        model,
        image,
        conf=confidence,
        iou=iou,
        imgsz=imgsz,
        device=device,
        use_half=use_half,
    )
    if not results:
        return []
    result = results[0]
    names = getattr(result, "names", {})
    height, width = image.shape[:2]
    normalized: list[tuple[str, float, BoundingBox]] = []
    for box in getattr(result, "boxes", []) or []:
        try:
            class_id = int(float(box.cls.item()))
            score = float(box.conf.item())
            xyxy = box.xyxy.detach().cpu().numpy() if hasattr(box.xyxy, "detach") else np.asarray(box.xyxy)
            raw_coords = xyxy.reshape(-1).tolist()
        except Exception:  # noqa: BLE001
            continue
        if len(raw_coords) != 4 or score < confidence:
            continue
        if isinstance(names, dict):
            raw_label = names.get(class_id, class_id)
        elif isinstance(names, (list, tuple)) and 0 <= class_id < len(names):
            raw_label = names[class_id]
        else:
            raw_label = class_id
        label = _normalize_label(raw_label)
        x1 = max(0.0, min(float(width), float(raw_coords[0])))
        y1 = max(0.0, min(float(height), float(raw_coords[1])))
        x2 = max(0.0, min(float(width), float(raw_coords[2])))
        y2 = max(0.0, min(float(height), float(raw_coords[3])))
        if x2 > x1 and y2 > y1:
            normalized.append((label, score, BoundingBox(left=x1, top=y1, right=x2, bottom=y2)))
    return normalized


def _overlap_ratio(first: BoundingBox, second: BoundingBox) -> float:
    left, top = max(first.left, second.left), max(first.top, second.top)
    right, bottom = min(first.right, second.right), min(first.bottom, second.bottom)
    intersection = max(0.0, right - left) * max(0.0, bottom - top)
    return intersection / max(min(first.area, second.area), 1.0)


def _iou(first: BoundingBox, second: BoundingBox) -> float:
    left, top = max(first.left, second.left), max(first.top, second.top)
    right, bottom = min(first.right, second.right), min(first.bottom, second.bottom)
    intersection = max(0.0, right - left) * max(0.0, bottom - top)
    union = first.area + second.area - intersection
    return intersection / union if union > 0 else 0.0


def _best_overlap(
    target: BoundingBox,
    choices: list[BoundingBox],
    *,
    min_overlap: float = 0.0,
) -> BoundingBox | None:
    threshold = max(0.0, min_overlap)
    matches = [
        box for box in choices if _overlap_ratio(target, box) > max(0.0, threshold - 1e-9)
    ]
    return max(matches, key=lambda box: _overlap_ratio(target, box), default=None)


_coco_rider_model: tuple[Any, str] | None = None


def _get_coco_rider_model(device: str, current_settings: Settings) -> tuple[Any | None, str]:
    """Load and cache lightweight COCO yolo11n.pt for person+motorcycle rider gating."""
    global _coco_rider_model
    if _coco_rider_model is not None:
        return _coco_rider_model
    try:
        from ultralytics import YOLO

        weight_path = Path(current_settings.weights_folder) / "yolo11n.pt"
        model = YOLO(str(weight_path if weight_path.is_file() else "yolo11n.pt"))
        active_device = move_model_safe(model, device)
        _coco_rider_model = (model, active_device)
        return _coco_rider_model
    except Exception as exc:  # noqa: BLE001
        logger.warning("COCO rider-gating model unavailable (%s); using helmet box directly", exc)
        return None, device


def _traffic_candidates(
    model: Any,
    image: np.ndarray,
    confidence: float,
    settings: Settings,
    *,
    iou: float | None = None,
    device: str = "cpu",
) -> list[tuple[float, BoundingBox]]:
    """Associate no-helmet detections with Bike_Rider or COCO person+motorcycle riders."""
    detections = _boxes(
        model,
        image,
        confidence,
        iou=settings.yolo_nms_iou if iou is None else iou,
        imgsz=settings.yolo_imgsz,
        device=device,
        use_half=settings.yolo_half,
    )
    riders = [box for label, _, box in detections if label in settings.rider_labels]
    motorcycles = [box for label, _, box in detections if label in settings.motorcycle_labels]
    missing_helmets = [
        (score, box)
        for label, score, box in detections
        if label in settings.no_helmet_labels
    ]
    if not missing_helmets:
        return []

    # Models like nnsohamnn/helmet-detection-yolo11 output only With/Without Helmet.
    # Gate them with COCO person + motorcycle overlap so pedestrians aren't flagged.
    if not riders and not motorcycles:
        coco_model, coco_device = _get_coco_rider_model(device, settings)
        if coco_model is not None:
            coco_boxes = _boxes(
                coco_model,
                image,
                max(0.25, confidence),
                iou=settings.yolo_nms_iou if iou is None else iou,
                imgsz=settings.yolo_imgsz,
                device=coco_device,
                use_half=settings.yolo_half,
            )
            persons = [box for label, _, box in coco_boxes if label == "person"]
            bikes = [box for label, _, box in coco_boxes if label in settings.motorcycle_labels]
            riders = [p for p in persons if _best_overlap(p, bikes, min_overlap=0.05) is not None]
            motorcycles = bikes

    min_overlap = float(getattr(settings, "helmet_rider_min_overlap", 0.15))
    candidates: list[tuple[float, BoundingBox]] = []
    for score, helmet in missing_helmets:
        if riders:
            rider = _best_overlap(helmet, riders, min_overlap=min_overlap)
            if rider is None:
                continue
            motorcycle = _best_overlap(rider, motorcycles, min_overlap=min_overlap) or rider
            candidates.append((score, motorcycle))
        else:
            candidates.append((score, helmet))
    return candidates


def _pothole_candidates(
    model: Any,
    image: np.ndarray,
    confidence: float,
    settings: Settings | None = None,
    *,
    iou: float | None = None,
    device: str = "cpu",
) -> list[tuple[float, BoundingBox]]:
    """Return only approved pothole class boxes inside the road ROI."""
    active_settings = settings or get_settings()
    height = image.shape[0] if isinstance(image, np.ndarray) and image.ndim >= 2 else 0
    roi_top = height * active_settings.road_roi_top_ratio if active_settings.roi_enabled else 0.0
    output: list[tuple[float, BoundingBox]] = []
    for label, score, box in _boxes(
        model,
        image,
        confidence,
        iou=active_settings.yolo_nms_iou if iou is None else iou,
        imgsz=active_settings.yolo_imgsz,
        device=device,
        use_half=active_settings.yolo_half,
    ):
        if label not in {"pothole", "0"}:
            continue
        center_y = (box.top + box.bottom) * 0.5
        if active_settings.roi_enabled and height > 0 and center_y < roi_top:
            continue
        output.append((score, box))
    return output


def _save_evidence(image: np.ndarray, report_id: str, frame_number: int, current_settings: Settings) -> str | None:
    evidence_dir = Path(current_settings.evidence_path)
    try:
        evidence_dir.mkdir(parents=True, exist_ok=True)
        target = evidence_dir / f"{report_id}-{frame_number}.jpg"
        import cv2

        return f"evidence/{target.name}" if cv2.imwrite(str(target), image) else None
    except Exception:
        logger.warning("Evidence frame could not be written", exc_info=True)
        return None


def _remove_evidence(evidence_path: str | None, current_settings: Settings) -> None:
    if not evidence_path:
        return
    try:
        filename = Path(evidence_path).name
        target = Path(current_settings.evidence_path) / filename
        target.unlink(missing_ok=True)
    except OSError:
        pass


def _normalized_box(box: BoundingBox | None, width: int, height: int) -> list[float] | None:
    if box is None or width <= 0 or height <= 0:
        return None
    return [
        round(max(0.0, min(1.0, box.left / width)), 4),
        round(max(0.0, min(1.0, box.top / height)), 4),
        round(max(0.0, min(1.0, box.right / width)), 4),
        round(max(0.0, min(1.0, box.bottom / height)), 4),
    ]


def _set_progress(
    report: Report,
    *,
    read: int,
    stage: str,
    percent: float,
    timestamp: float = 0.0,
    detections_count: int = 0,
    live_incidents: int = 0,
    device: str = "cpu",
    inference_mode: str = "model",
    model_warnings: list[str] | None = None,
) -> None:
    summary = dict(report.summary_json or {})
    summary["progress"] = {
        "frames_read": read,
        "current_timestamp": round(max(0.0, timestamp), 3),
        "percent_complete": round(min(100.0, max(0.0, percent)), 2),
        "current_stage": stage,
        "detections_count": detections_count,
        "live_incidents": live_incidents,
        "device": device,
        "inference_mode": inference_mode,
        "model_warnings": model_warnings if model_warnings is not None else summary.get("model_warnings", []),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    report.summary_json = summary


def _find_matching_recent(
    recent_list: list[Incident],
    kind: str,
    timestamp: float,
    box: BoundingBox | None,
    window_seconds: float,
) -> Incident | None:
    """Match an observation to an existing recent incident by kind, time, and spatial IoU."""
    for candidate in reversed(recent_list):
        if candidate.type != kind:
            continue
        if timestamp - candidate.timestamp > window_seconds:
            break
        if box is None or not candidate.bounding_box or len(candidate.bounding_box) != 4:
            return candidate
        existing_box = BoundingBox(
            left=candidate.bounding_box[0],
            top=candidate.bounding_box[1],
            right=candidate.bounding_box[2],
            bottom=candidate.bounding_box[3],
        )
        if _iou(existing_box, box) >= 0.10:
            return candidate
    return None


def _record(
    database: Session,
    report: Report,
    recent_incidents: list[Incident],
    *,
    kind: str,
    title: str,
    timestamp: float,
    frame_number: int,
    confidence: float,
    image: np.ndarray,
    current_settings: Settings,
    device: str,
    box: BoundingBox | None = None,
) -> bool:
    """Deduplicate neighbouring observations while retaining best evidence and plate."""
    height, width = image.shape[:2] if image.ndim >= 2 else (0, 0)
    previous = _find_matching_recent(
        recent_incidents,
        kind,
        timestamp,
        box,
        current_settings.incident_deduplication_seconds,
    )
    if previous is not None:
        if confidence <= previous.confidence:
            return False
        old_evidence = previous.evidence_path
        new_evidence = _save_evidence(image, report.id, frame_number, current_settings)
        previous.timestamp = timestamp
        previous.frame_number = frame_number
        previous.confidence = confidence
        previous.severity = "HIGH" if confidence >= 0.8 else "MEDIUM"
        if box is not None:
            previous.bounding_box = [box.left, box.top, box.right, box.bottom]
        if new_evidence is not None:
            previous.evidence_path = new_evidence
            if old_evidence and old_evidence != new_evidence:
                _remove_evidence(old_evidence, current_settings)
        details = dict(previous.details or {})
        details.update(
            {
                "frame_width": width,
                "frame_height": height,
                "bounding_box_norm": _normalized_box(box, width, height),
                "device": device,
                "source": "approved_model",
            }
        )
        if kind == "HELMET_VIOLATION" and box is not None:
            recognition = _get_ocr_service(current_settings).recognize(
                image, helmet_violation=True, motorcycle_bounding_box=box
            )
            if recognition.ocr_confidence > (previous.ocr_confidence or 0.0) and recognition.license_plate != current_settings.unknown_label:
                previous.license_plate = recognition.license_plate
                previous.ocr_confidence = recognition.ocr_confidence
            details["ocr_attempted"] = True
            details["plate_detected"] = recognition.plate_detected
        previous.details = details
        database.flush()
        return False

    plate, ocr_confidence, plate_detected = current_settings.unknown_label, 0.0, False
    if kind == "HELMET_VIOLATION" and box is not None:
        recognition = _get_ocr_service(current_settings).recognize(
            image, helmet_violation=True, motorcycle_bounding_box=box
        )
        plate = recognition.license_plate
        ocr_confidence = recognition.ocr_confidence
        plate_detected = recognition.plate_detected

    incident = Incident(
        report_id=report.id,
        type=kind,
        title=title,
        timestamp=timestamp,
        frame_number=frame_number,
        confidence=confidence,
        license_plate=plate,
        ocr_confidence=ocr_confidence,
        evidence_path=_save_evidence(image, report.id, frame_number, current_settings),
        bounding_box=[box.left, box.top, box.right, box.bottom] if box else None,
        severity="HIGH" if confidence >= 0.8 else "MEDIUM",
        reward_credits=150 if kind == "HELMET_VIOLATION" else 80,
        details={
            "ocr_attempted": kind == "HELMET_VIOLATION",
            "plate_detected": plate_detected,
            "source": "approved_model",
            "device": device,
            "frame_width": width,
            "frame_height": height,
            "bounding_box_norm": _normalized_box(box, width, height),
        },
    )
    database.add(incident)
    database.flush()
    recent_incidents.append(incident)
    return True


def process_report(report_id: str, options: AnalysisOptions | None = None) -> None:
    """Run traffic, road, OCR, and incident generation for one stored video."""
    current_settings = get_settings()
    opts = options or AnalysisOptions()
    database: Session = SessionLocal()
    started = monotonic()
    try:
        report = database.get(Report, report_id)
        if report is None:
            return
        # Clearing stale results makes a deliberate re-analysis deterministic.
        database.execute(delete(Incident).where(Incident.report_id == report.id))

        requested_device = opts.device or current_settings.device
        traffic_conf = (
            max(0.05, min(0.95, opts.confidence))
            if opts.confidence is not None
            else current_settings.traffic_confidence_threshold
        )
        pothole_conf = (
            max(0.05, min(0.95, opts.confidence))
            if opts.confidence is not None
            else current_settings.pothole_confidence
        )
        nms_iou = (
            max(0.10, min(0.90, opts.iou))
            if opts.iou is not None
            else current_settings.yolo_nms_iou
        )

        # mode == "yolo" strictly fails if models are missing; "auto" follows settings.demo_inference; "demo" skips loading missing weights gracefully.
        allow_fallback = False if opts.mode == "yolo" else (True if opts.mode == "demo" else current_settings.demo_inference)
        model_warnings: list[str] = []

        if opts.mode == "demo":
            traffic_model, traffic_device = None, resolve_device(requested_device).resolved
            pothole_model, pothole_device = None, traffic_device
            model_warnings.append("Running in explicit demo pass mode (YOLO model execution skipped).")
        else:
            traffic_model, traffic_device = _optional_model(
                "Bike-Helmet-Detectionv2",
                current_settings.bike_helmet_model_path,
                model_warnings,
                allow_fallback=allow_fallback,
                requested_device=opts.device or current_settings.bike_helmet_device,
                cache_subdir="helmet",
                current_settings=current_settings,
            )
            pothole_model, pothole_device = _optional_model(
                "PeterHdd/pothole-detection-yolo",
                current_settings.model_path,
                model_warnings,
                allow_fallback=allow_fallback,
                requested_device=requested_device,
                cache_subdir="pothole",
                current_settings=current_settings,
            )

        active_device = traffic_device if traffic_model is not None else pothole_device
        inference_mode = "demo" if (traffic_model is None and pothole_model is None) else ("hybrid" if model_warnings else "model")

        traffic_sampler = FrameSampler(current_settings.traffic_fps)
        road_sampler = FrameSampler(current_settings.road_fps)
        traffic_next = road_next = 0.0
        recorded_incidents: list[Incident] = []
        raw_detections = 0

        with VideoReader(report.video_path) as reader:
            metadata = reader.metadata
            safe_fps = metadata.fps if math.isfinite(metadata.fps) and metadata.fps > 0 else 30.0
            safe_frame_count = max(1, metadata.frame_count)
            progress_interval = max(1, int(safe_fps))

            for frame in reader.frames():
                traffic_due, traffic_next = traffic_sampler.accepts(frame, traffic_next)
                road_due, road_next = road_sampler.accepts(frame, road_next)
                if traffic_due and traffic_model is not None:
                    for confidence, motorcycle in _traffic_candidates(
                        traffic_model,
                        frame.image,
                        traffic_conf,
                        current_settings,
                        iou=nms_iou,
                        device=traffic_device,
                    ):
                        raw_detections += 1
                        _record(
                            database,
                            report,
                            recorded_incidents,
                            kind="HELMET_VIOLATION",
                            title="Missing Helmet Detection",
                            timestamp=frame.timestamp,
                            frame_number=frame.frame_number,
                            confidence=confidence,
                            image=frame.image,
                            current_settings=current_settings,
                            device=traffic_device,
                            box=motorcycle,
                        )
                if road_due and pothole_model is not None:
                    for confidence, pothole_box in _pothole_candidates(
                        pothole_model,
                        frame.image,
                        pothole_conf,
                        current_settings,
                        iou=nms_iou,
                        device=pothole_device,
                    ):
                        raw_detections += 1
                        _record(
                            database,
                            report,
                            recorded_incidents,
                            kind="POTHOLE",
                            title="Road Surface Pothole",
                            timestamp=frame.timestamp,
                            frame_number=frame.frame_number,
                            confidence=confidence,
                            image=frame.image,
                            current_settings=current_settings,
                            device=pothole_device,
                            box=pothole_box,
                        )
                if frame.frame_number % progress_interval == 0:
                    percent = (frame.frame_number + 1) / safe_frame_count * 100.0
                    _set_progress(
                        report,
                        read=frame.frame_number + 1,
                        stage="YOLO traffic & road scan" if traffic_model or pothole_model else "Frame integrity pass (demo)",
                        percent=percent,
                        timestamp=frame.timestamp,
                        detections_count=raw_detections,
                        live_incidents=len(recorded_incidents),
                        device=active_device,
                        inference_mode=inference_mode,
                        model_warnings=model_warnings,
                    )
                    database.commit()

            helmet_total = sum(1 for item in recorded_incidents if item.type == "HELMET_VIOLATION")
            pothole_total = sum(1 for item in recorded_incidents if item.type == "POTHOLE")
            report.processing_time = monotonic() - started
            report.completed_at = datetime.now(timezone.utc)
            report.status = "READY_FOR_REVIEW"
            report.summary_json = {
                "helmet_violations": helmet_total,
                "potholes": pothole_total,
                "raw_detections": raw_detections,
                "model_warnings": model_warnings,
                "inference_mode": inference_mode,
                "device": active_device,
                "yolo_confidence": traffic_conf,
                "yolo_iou": nms_iou,
            }
            _set_progress(
                report,
                read=metadata.frame_count,
                stage="Ready for human verification",
                percent=100,
                timestamp=metadata.duration,
                detections_count=raw_detections,
                live_incidents=len(recorded_incidents),
                device=active_device,
                inference_mode=inference_mode,
                model_warnings=model_warnings,
            )
            database.commit()
    except (ModelLoadError, VideoOpenError, OSError, ValueError) as exc:
        database.rollback()
        report = database.get(Report, report_id)
        if report is not None:
            report.status, report.processing_error = "FAILED", str(exc)
            _set_progress(report, read=0, stage="Failed", percent=0, inference_mode="error")
            database.commit()
        logger.exception("Analysis failed for report %s", report_id)
    except Exception:
        database.rollback()
        report = database.get(Report, report_id)
        if report is not None:
            report.status, report.processing_error = (
                "FAILED",
                "Analysis failed unexpectedly; inspect backend logs.",
            )
            _set_progress(report, read=0, stage="Failed", percent=0, inference_mode="error")
            database.commit()
        logger.exception("Unexpected analysis failure for report %s", report_id)
    finally:
        clear_cuda_cache()
        database.close()
