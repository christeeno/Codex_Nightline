"""Tests for the model-backed report worker, YOLO adapters, and runtime safety."""

import asyncio
from types import SimpleNamespace

import cv2
import httpx
import numpy as np

from app.adapters.bike_helmet import BikeHelmetAdapter
from app.adapters.license_plate_detector import OpenCVPlateDetector
from app.adapters.pothole_detection import PotholeDetectionAdapter
from app.core.config import Settings
from app.main import app
from app.schemas.incidents import BoundingBox
from app.services.model_runtime import resolve_device
from app.services.report_processing import (
    _find_matching_recent,
    _pothole_candidates,
    _traffic_candidates,
)


class FakeBox:
    def __init__(self, class_id: int, confidence: float, coordinates: list[float]) -> None:
        self.cls = np.array([class_id])
        self.conf = np.array([confidence])
        self.xyxy = np.array([coordinates])


class FakeModel:
    def __init__(self, names=None, boxes=None) -> None:
        self.names = names or {0: "Bike_Rider", 1: "Helmet", 2: "No_Helmet"}
        self.boxes = boxes if boxes is not None else [
            FakeBox(0, 0.93, [10, 10, 100, 100]),
            FakeBox(2, 0.82, [30, 20, 55, 45]),
        ]

    def predict(self, *_: object, **__: object) -> list[SimpleNamespace]:
        return [SimpleNamespace(names=self.names, boxes=self.boxes)]


def test_report_worker_accepts_upstream_bike_rider_and_no_helmet_classes() -> None:
    settings = Settings(traffic_confidence_threshold=0.4)

    candidates = _traffic_candidates(
        FakeModel(), np.zeros((120, 120, 3), dtype=np.uint8), 0.4, settings
    )

    assert len(candidates) == 1
    assert candidates[0][0] == 0.82
    assert candidates[0][1].left == 10


def test_report_worker_picks_best_overlapping_rider_and_normalizes_hyphen_label() -> None:
    settings = Settings(traffic_confidence_threshold=0.35, helmet_rider_min_overlap=0.2)
    model = FakeModel(
        names={0: "Bike_Rider", 1: "no-helmet"},
        boxes=[
            # Slight accidental overlap on left
            FakeBox(0, 0.88, [0, 10, 40, 100]),
            # Strong overlap containing the no-helmet box
            FakeBox(0, 0.94, [30, 10, 110, 110]),
            FakeBox(1, 0.85, [35, 18, 70, 50]),
        ],
    )
    candidates = _traffic_candidates(model, np.zeros((120, 120, 3), dtype=np.uint8), 0.35, settings)
    assert len(candidates) == 1
    assert candidates[0][1].left == 30


def test_pothole_candidates_preserve_boxes_and_apply_road_roi() -> None:
    settings = Settings(pothole_confidence=0.4, roi_enabled=True, road_roi_top_ratio=0.4)
    model = FakeModel(
        names={0: "pothole", 1: "crack"},
        boxes=[
            # Above ROI -> filtered
            FakeBox(0, 0.95, [20, 10, 50, 30]),
            # Crack -> filtered
            FakeBox(1, 0.99, [20, 80, 60, 110]),
            # Valid pothole inside ROI -> preserved with bbox
            FakeBox(0, 0.72, [25, 70, 65, 105]),
        ],
    )
    candidates = _pothole_candidates(model, np.zeros((120, 120, 3), dtype=np.uint8), 0.4, settings)
    assert len(candidates) == 1
    score, box = candidates[0]
    assert score == 0.72
    assert (box.left, box.top, box.right, box.bottom) == (25.0, 70.0, 65.0, 105.0)


def test_spatial_dedup_keeps_distinct_simultaneous_incidents() -> None:
    existing = SimpleNamespace(
        type="POTHOLE",
        timestamp=1.0,
        bounding_box=[10.0, 80.0, 40.0, 100.0],
    )
    same = _find_matching_recent(
        [existing], "POTHOLE", 1.5, BoundingBox(left=12, top=80, right=42, bottom=100), 3.0
    )
    other_lane = _find_matching_recent(
        [existing], "POTHOLE", 1.5, BoundingBox(left=200, top=80, right=240, bottom=105), 3.0
    )
    assert same is existing
    assert other_lane is None


def test_pothole_adapter_caches_failed_model_load() -> None:
    calls = 0

    def failing_factory(_: str):
        nonlocal calls
        calls += 1
        raise RuntimeError("offline")

    adapter = PotholeDetectionAdapter(Settings(model_path="missing.pt"), model_factory=failing_factory)
    frame = np.zeros((64, 64, 3), dtype=np.uint8)
    assert adapter.detect(frame) == []
    assert adapter.detect(frame) == []
    assert calls == 1


def test_bike_helmet_adapter_falls_back_to_predict_when_track_fails(tmp_path) -> None:
    weight = tmp_path / "best.pt"
    weight.write_bytes(b"stub")

    class TrackFailingModel(FakeModel):
        def __init__(self) -> None:
            super().__init__()
            self.predict_calls = 0

        def to(self, _: str):
            return self

        def track(self, *_: object, **__: object):
            raise ModuleNotFoundError("No module named 'lap'")

        def predict(self, *args: object, **kwargs: object):
            self.predict_calls += 1
            return super().predict(*args, **kwargs)

    model = TrackFailingModel()
    settings = Settings(bike_helmet_model_path=str(weight), bike_helmet_device="cpu")
    adapter = BikeHelmetAdapter(settings, model_factory=lambda _: model)
    results = adapter.detect(np.zeros((120, 120, 3), dtype=np.uint8))

    assert len(results) == 1
    assert model.predict_calls == 1


def test_plate_detector_finds_high_contrast_rectangle_in_lower_half() -> None:
    frame = np.full((200, 200, 3), 25, dtype=np.uint8)
    cv2.rectangle(frame, (40, 130), (140, 165), (245, 245, 245), thickness=-1)
    cv2.rectangle(frame, (40, 130), (140, 165), (0, 0, 0), thickness=2)
    detector = OpenCVPlateDetector(Settings(plate_confidence=0.4))
    candidate = detector.detect(frame, BoundingBox(left=10, top=10, right=180, bottom=190))
    assert candidate is not None
    assert candidate.confidence >= 0.4


def test_device_resolution_cpu_and_system_status_endpoint() -> None:
    cpu = resolve_device("cpu")
    assert cpu.resolved == "cpu"

    unknown = resolve_device("bogus-device")
    assert unknown.resolved == "cpu"
    assert unknown.fallback_reason is not None

    async def fetch_status() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            return await client.get("/system/status")

    response = asyncio.run(fetch_status())
    assert response.status_code == 200
    data = response.json()["data"]
    assert "device" in data
    assert "helmet_weights_ready" in data
    assert "pothole_weights_ready" in data
    assert "max_upload_size_mb" in data
