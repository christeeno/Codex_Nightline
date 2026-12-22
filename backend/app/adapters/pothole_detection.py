"""Adapter around the PeterHdd pothole model."""
from __future__ import annotations
import logging
from collections.abc import Callable
from typing import Any
import numpy as np
from app.core.config import Settings
from app.schemas import BoundingBox
logger = logging.getLogger(__name__)

class PotholeDetectionAdapter:
    def __init__(self, settings: Settings, model_factory: Callable[[str], Any] | None = None) -> None:
        self._settings = settings
        self._model_factory = model_factory
        self._model: Any | None = None
        self._load_attempted = False
        self._device = "cpu"

    def load_model(self) -> bool:
        if self._model is not None:
            return True
        if self._load_attempted:
            return False
        self._load_attempted = True
        try:
            from app.services.model_runtime import (
                ensure_local_weights,
                move_model_safe,
                resolve_device,
            )

            factory = self._model_factory
            if factory is None:
                weight_path = str(
                    ensure_local_weights(
                        self._settings.model_path,
                        cache_dir=f"{self._settings.weights_folder}/pothole",
                        cache_filename="best.pt",
                    )
                )
                from ultralytics import YOLO

                factory = YOLO
            else:
                weight_path = self._settings.model_path
            self._model = factory(weight_path)
            device_info = resolve_device(self._settings.device)
            self._device = move_model_safe(self._model, device_info.resolved)
            logger.info("Pothole model loaded path=%s device=%s", weight_path, self._device)
            return True
        except Exception as exc:
            logger.warning("Pothole model load failed: %s", exc)
            self._model = None
            return False

    def detect(self, frame: np.ndarray) -> list[tuple[BoundingBox, float]]:
        if not isinstance(frame, np.ndarray) or frame.ndim < 2 or frame.size == 0:
            return []
        if not self.load_model() or self._model is None:
            return []
        try:
            from app.services.model_runtime import run_yolo_predict

            results, self._device = run_yolo_predict(
                self._model,
                frame,
                conf=self._settings.pothole_confidence,
                iou=self._settings.yolo_nms_iou,
                imgsz=self._settings.yolo_imgsz,
                device=self._device,
                use_half=self._settings.yolo_half,
            )
            if not results:
                return []
            height, width = frame.shape[:2]
            result, candidates = results[0], []
            for box in getattr(result, "boxes", []) or []:
                class_id = int(_scalar(box.cls))
                names = getattr(result, "names", {})
                if isinstance(names, dict):
                    raw_name = names.get(class_id, class_id)
                elif isinstance(names, (list, tuple)) and 0 <= class_id < len(names):
                    raw_name = names[class_id]
                else:
                    raw_name = class_id
                label = str(raw_name).strip().lower().replace("_", " ").replace("-", " ")
                confidence = _scalar(box.conf)
                xyxy = box.xyxy.detach().cpu().numpy() if hasattr(box.xyxy, "detach") else np.asarray(box.xyxy)
                coords = xyxy.reshape(-1).tolist()
                if label in {"pothole", "0"} and confidence >= self._settings.pothole_confidence and len(coords) == 4:
                    x1 = max(0.0, min(float(width), float(coords[0])))
                    y1 = max(0.0, min(float(height), float(coords[1])))
                    x2 = max(0.0, min(float(width), float(coords[2])))
                    y2 = max(0.0, min(float(height), float(coords[3])))
                    if x2 > x1 and y2 > y1:
                        candidates.append((BoundingBox(x1=x1, y1=y1, x2=x2, y2=y2), confidence))
            return candidates
        except Exception as exc:
            logger.warning("Pothole inference failed: %s", exc)
            return []


def _scalar(value: Any) -> float:
    return float(value.item()) if hasattr(value, "item") else float(np.asarray(value).reshape(-1)[0])
