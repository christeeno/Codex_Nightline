"""Shared device, weight-path, caching, and runtime diagnostics for YOLO/OCR."""

from __future__ import annotations

from dataclasses import asdict, dataclass
import logging
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

# backend/ directory regardless of current working directory
BACKEND_ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class DeviceInfo:
    """Resolved PyTorch/Ultralytics execution device details."""

    requested: str
    resolved: str
    cuda_available: bool
    gpu_name: str | None = None
    vram_total_mb: int | None = None
    fallback_reason: str | None = None


@dataclass(frozen=True)
class RuntimeStatus:
    """Snapshot of local ML runtime readiness for diagnostics endpoints."""

    device: DeviceInfo
    ultralytics_available: bool
    paddleocr_available: bool
    opencv_available: bool
    helmet_weights_path: str
    helmet_weights_ready: bool
    pothole_weights_source: str
    pothole_weights_ready: bool
    demo_inference_enabled: bool
    max_upload_size_mb: int

    def to_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        payload["device"] = asdict(self.device)
        return payload


def resolve_local_path(raw_path: str) -> Path:
    """Resolve a configured relative path against cwd first, then backend root."""
    candidate = Path(raw_path)
    if candidate.is_absolute() or candidate.exists():
        return candidate
    rooted = BACKEND_ROOT / raw_path
    if rooted.exists():
        return rooted
    # Default new relative paths under backend root so runtime artifacts stay contained.
    return rooted


def resolve_device(requested: str | None = None) -> DeviceInfo:
    """Resolve ``auto`` / ``cuda`` / ``cpu`` safely without crashing if CUDA is absent."""
    req = (requested or "auto").strip().lower()
    if req in {"", "default"}:
        req = "auto"

    cuda_available = False
    gpu_name: str | None = None
    vram_total_mb: int | None = None
    try:
        import torch

        cuda_available = bool(torch.cuda.is_available())
        if cuda_available:
            props = torch.cuda.get_device_properties(0)
            gpu_name = props.name
            vram_total_mb = int(props.total_memory // (1024 * 1024))
    except Exception as exc:  # noqa: BLE001 - torch may be optional in minimal test envs
        if req != "cpu":
            return DeviceInfo(
                requested=req,
                resolved="cpu",
                cuda_available=False,
                fallback_reason=f"PyTorch CUDA check failed: {exc}",
            )

    if req == "cpu":
        return DeviceInfo(
            requested=req,
            resolved="cpu",
            cuda_available=cuda_available,
            gpu_name=gpu_name,
            vram_total_mb=vram_total_mb,
        )

    if req == "auto":
        return DeviceInfo(
            requested=req,
            resolved="cuda:0" if cuda_available else "cpu",
            cuda_available=cuda_available,
            gpu_name=gpu_name,
            vram_total_mb=vram_total_mb,
            fallback_reason=None if cuda_available else "No CUDA device detected; using CPU.",
        )

    if req.startswith("cuda") or req.isdigit():
        if cuda_available:
            normalized = f"cuda:{req}" if req.isdigit() else req
            return DeviceInfo(
                requested=req,
                resolved=normalized,
                cuda_available=True,
                gpu_name=gpu_name,
                vram_total_mb=vram_total_mb,
            )
        return DeviceInfo(
            requested=req,
            resolved="cpu",
            cuda_available=False,
            fallback_reason=f"Requested device '{req}' is unavailable; fell back to CPU.",
        )

    return DeviceInfo(
        requested=req,
        resolved="cpu",
        cuda_available=cuda_available,
        gpu_name=gpu_name,
        vram_total_mb=vram_total_mb,
        fallback_reason=f"Unrecognized device '{req}'; fell back to CPU.",
    )


def _module_available(name: str) -> bool:
    import importlib.util

    return importlib.util.find_spec(name) is not None


def _is_url(value: str) -> bool:
    return value.startswith(("http://", "https://"))


def ensure_local_weights(
    configured_path: str,
    *,
    cache_dir: str | Path,
    cache_filename: str,
    timeout_seconds: float = 45.0,
) -> Path:
    """Return a local weight file path, downloading HTTP(S) URLs atomically once."""
    if not _is_url(configured_path):
        resolved = resolve_local_path(configured_path)
        if not resolved.is_file():
            raise FileNotFoundError(
                f"Model weights not found at '{resolved}'. See README.md for setup."
            )
        return resolved

    target_dir = resolve_local_path(str(cache_dir))
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / cache_filename
    if target.is_file() and target.stat().st_size > 0:
        return target

    temp_target = target.with_suffix(target.suffix + ".part")
    try:
        import httpx

        logger.info("Downloading YOLO weights from %s to %s", configured_path, target)
        with httpx.stream(
            "GET", configured_path, follow_redirects=True, timeout=timeout_seconds
        ) as response:
            response.raise_for_status()
            with temp_target.open("wb") as handle:
                for chunk in response.iter_bytes(chunk_size=1024 * 1024):
                    if chunk:
                        handle.write(chunk)
        if not temp_target.exists() or temp_target.stat().st_size == 0:
            raise OSError("Downloaded weight file was empty.")
        temp_target.replace(target)
        return target
    except Exception:
        temp_target.unlink(missing_ok=True)
        raise


def is_oom_error(exc: Exception) -> bool:
    """Detect CUDA out-of-memory errors across PyTorch and Ultralytics."""
    message = str(exc).lower()
    return "out of memory" in message or "cublas_status_alloc_failed" in message


def clear_cuda_cache() -> None:
    """Release cached VRAM after OOM or job completion."""
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:  # noqa: BLE001
        pass


def move_model_safe(model: Any, device: str) -> str:
    """Move a YOLO model to ``device``, falling back to CPU on failure."""
    if not hasattr(model, "to"):
        return device
    try:
        model.to(device)
        return device
    except Exception as exc:  # noqa: BLE001
        if device == "cpu":
            raise
        logger.warning("Failed to move model to %s (%s); falling back to cpu", device, exc)
        clear_cuda_cache()
        model.to("cpu")
        return "cpu"


def run_yolo_predict(
    model: Any,
    frame: np.ndarray,
    *,
    conf: float,
    iou: float,
    imgsz: int,
    device: str,
    use_half: bool = False,
) -> tuple[list[Any], str]:
    """Run Ultralytics ``predict`` with explicit tuning and safe CUDA->CPU fallback."""
    kwargs: dict[str, Any] = {
        "conf": conf,
        "iou": iou,
        "imgsz": imgsz,
        "verbose": False,
    }
    # Only pass device/half when running on real Ultralytics models or supporting fakes.
    if device != "cpu":
        kwargs["device"] = device
        if use_half:
            kwargs["half"] = True
    try:
        results = model.predict(frame, **kwargs)
        return list(results or []), device
    except TypeError:
        # Backwards compatibility for minimal test doubles with narrower signatures.
        results = model.predict(frame, conf=conf, verbose=False)
        return list(results or []), device
    except Exception as exc:  # noqa: BLE001
        if device != "cpu" and (is_oom_error(exc) or "cuda" in str(exc).lower()):
            logger.warning("YOLO GPU inference failed (%s); retrying on CPU", exc)
            clear_cuda_cache()
            move_model_safe(model, "cpu")
            results = model.predict(frame, conf=conf, iou=iou, imgsz=imgsz, device="cpu", verbose=False)
            return list(results or []), "cpu"
        raise


def build_runtime_status(settings: Any) -> RuntimeStatus:
    """Inspect local hardware, Python libraries, and weight files without loading models."""
    device_info = resolve_device(getattr(settings, "device", "auto"))
    helmet_path = resolve_local_path(settings.bike_helmet_model_path)
    pothole_source = settings.model_path
    if _is_url(pothole_source):
        pothole_cached = resolve_local_path(settings.weights_folder) / "pothole" / "best.pt"
        pothole_ready = pothole_cached.is_file() and pothole_cached.stat().st_size > 0
        pothole_label = str(pothole_cached) if pothole_ready else pothole_source
    else:
        pothole_resolved = resolve_local_path(pothole_source)
        pothole_ready = pothole_resolved.is_file() and pothole_resolved.stat().st_size > 0
        pothole_label = str(pothole_resolved)

    return RuntimeStatus(
        device=device_info,
        ultralytics_available=_module_available("ultralytics"),
        paddleocr_available=_module_available("paddleocr"),
        opencv_available=_module_available("cv2"),
        helmet_weights_path=str(helmet_path),
        helmet_weights_ready=helmet_path.is_file() and helmet_path.stat().st_size > 0,
        pothole_weights_source=pothole_label,
        pothole_weights_ready=pothole_ready,
        demo_inference_enabled=bool(settings.demo_inference),
        max_upload_size_mb=int(settings.max_upload_size_mb),
    )
