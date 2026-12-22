# PARA AI

PARA AI turns citizen-provided dashcam footage into reviewable road-safety reports. It detects motorcycle helmet violations and potholes on GPU (with safe CPU fallback), attaches timestamped evidence with real normalized bounding boxes, runs PaddleOCR only when a helmet violation is confirmed, and can deliver approved reports to a configured government authority after human review.

## Interface & Live Pipeline

### Brutalist 3D Landing & Spatial Corridor
Stark concrete (`#F0EEE9`), asphalt black (`#0A0A0A`), and safety orange (`#FF3D00`) interface featuring an interactive Three.js 3D road-survey corridor (`RoadScanner3D`) with pointer parallax, scrolling highway mesh, motorcycle/rider YOLO bounding box, pothole ROI contour, and live GPU/CPU runtime status.

![PARA AI Brutalist 3D Landing UI](docs/screenshots/landing-ui.png)

### Live Processing Telemetry
Real-time backend progress (`frames_read`, `detections_count`, `live_incidents`, active `device`, `inference_mode`) paired with a 3D sampled-frame stack (`PipelineCube3D`) and a direct **Open Verification Console** action at `100%`.

![PARA AI Processing Telemetry](docs/screenshots/processing-ui.png)

### Verification Console (Human-in-the-Loop)
Inspect real evidence frames with normalized bounding-box overlays, switch to the source video at the exact timestamp, approve/reject with keyboard shortcuts (`A` / `R` / `J` / `K`), and submit verified reports.

![PARA AI Verification Console](docs/screenshots/verification-console.png)

## Architecture

```text
Dashcam upload → OpenCV video reader → Processing worker (CUDA / CPU fallback)
                       ├→ Helmet YOLO (+ COCO yolo11n rider gating if needed) → OpenCV plate crop → PaddleOCR
                       └→ Pothole YOLO (pothole class only, road ROI filtered)
                                      ↓
                         Spatial/temporal dedup → Human review console
                                      ↓
                  Configured authority API (or mock docket) → SQLite ledger
```

The backend reads the complete video stream sequentially. Traffic (`5 FPS`) and road (`2 FPS`) inference are scheduled by timestamp; no duration or frame-count cap is applied. Models and OCR engines are cached per process and reused across reports.

## Technology stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Three.js (vanilla WebGL with SVG/CSS fallbacks & `prefers-reduced-motion` support)
- **Backend:** FastAPI, SQLAlchemy, SQLite, Uvicorn
- **Video/evidence:** OpenCV
- **AI:** Ultralytics YOLO (CUDA auto-detect + CPU fallback), PaddleOCR

## Supported & Recommended AI Models

| Purpose | Model | Local path (`backend/.env`) | Notes |
| --- | --- | --- | --- |
| Helmet violations (recommended) | `nnsohamnn/helmet-detection-yolo11` (`yolov11m(100epochs).pt`) | `BIKE_HELMET_MODEL_PATH=weights/helmet_yolo11m.pt` | Paired automatically with lightweight COCO `yolo11n.pt` (`person` + `motorcycle` overlap) so pedestrians are not flagged |
| Helmet violations (legacy vendor) | `Viddesh1/Bike-Helmet-Detectionv2` | `BIKE_HELMET_MODEL_PATH=vendor/Bike-Helmet-Detectionv2/weights/best.pt` | Exposes `Bike_Rider`, `Helmet`, `No_Helmet` |
| Potholes (recommended) | `vinothvikas1987/pothole-detection-yolov8` (`best.pt`, RDD) | `MODEL_PATH=weights/pothole_yolov8s.pt` | Multi-country Road Damage Dataset; automatically filtered to class `Pothole` only (cracks excluded) |
| Potholes (default remote) | `PeterHdd/pothole-detection-yolo` | `MODEL_PATH=weights/pothole/best.pt` | Auto-cached to `backend/weights/pothole/best.pt` |
| License plates | PaddleOCR (`en`) | Downloaded on first local init | Gated strictly to confirmed helmet violations; requires Python `3.12` (or `3.13`) |

## Installation

Prerequisites: **Node.js 20+**, **Python 3.12** (recommended via `uv` for `paddlepaddle` compatibility), and optional NVIDIA CUDA GPU.

```bash
npm install
cd backend
uv python install 3.12
uv venv --python 3.12 .venv
source .venv/bin/activate
uv pip install -r requirements.txt
cp .env.example .env
```

### Download recommended weights

From the repository root:

```bash
mkdir -p backend/weights
# Helmet detection (YOLO11m)
curl -fL -o backend/weights/helmet_yolo11m.pt \
  "https://huggingface.co/nnsohamnn/helmet-detection-yolo11/resolve/main/yolov11m%28100epochs%29.pt"
# Pothole detection (RDD YOLOv8s)
curl -fL -o backend/weights/pothole_yolov8s.pt \
  "https://huggingface.co/vinothvikas1987/pothole-detection-yolov8/resolve/main/best.pt"
```

Then set in `backend/.env`:

```env
BIKE_HELMET_MODEL_PATH=weights/helmet_yolo11m.pt
MODEL_PATH=weights/pothole_yolov8s.pt
DEVICE=auto
BIKE_HELMET_DEVICE=auto
```

Never commit `.env`, model weights (`*.pt`), uploaded videos, or SQLite databases.

### Government delivery setup

Set `GOVERNMENT_SUBMISSION_URL` to the HTTPS endpoint supplied by the relevant authority (or its approved integration gateway). Set `GOVERNMENT_SUBMISSION_API_TOKEN` if that endpoint uses Bearer authentication and name it with `GOVERNMENT_AUTHORITY_NAME` for the receipt shown to the user. Without a URL, the submit action creates a clearly labeled mock report only; it never contacts a real authority.

On submission, PARA AI sends one JSON `POST` containing the report metadata and only the reviewer-approved incidents (with JPEG evidence as Base64 by default). Set `GOVERNMENT_INCLUDE_EVIDENCE_IMAGES=false` if the authority handles evidence separately. `POST /mock-government/reports` is available for demo clients.

## Run the application

In one terminal (backend):

```bash
cd backend
source .venv/bin/activate
uvicorn main:app --reload
```

In another terminal (frontend):

```bash
npm run dev
```

- Frontend UI: `http://localhost:3000`
- Backend API docs: `http://localhost:8000/docs`
- Runtime diagnostics: `http://localhost:8000/system/status`

## API workflow

| Endpoint | Purpose |
| --- | --- |
| `GET /system/status` | Inspect CUDA/GPU availability, VRAM, ML packages, and local weight readiness |
| `POST /upload` | Upload and validate MP4, MOV, or AVI footage |
| `POST /analyze/{report_id}` | Start background analysis (accepts optional JSON `{ "mode": "auto\|yolo\|demo", "confidence": 0.35, "iou": 0.45, "device": "auto" }`) |
| `GET /reports` / `GET /reports/{id}` | List or inspect reports |
| `GET /reports/{id}/progress` | Poll real timestamp-accurate progress, detection counts, device, and warnings |
| `GET /reports/{id}/incidents` | Fetch the review timeline with normalized bounding boxes |
| `POST /reports/{id}/incidents/{incident_id}/approve` | Approve a reviewed incident |
| `POST /reports/{id}/incidents/{incident_id}/reject` | Reject a false positive |
| `POST /reports/{id}/submit` | Deliver approved incidents to the configured authority (or generate a mock docket) |
| `GET /dashboard` | Fetch SQLite-backed ledger totals and recent activity |

## Limitations & future scope

- Plate reading depends on crop size, motion blur, lighting, and PaddleOCR model download access; unreadable or offline plates safely return `UNKNOWN`.
- Official `paddlepaddle` wheels on PyPI currently support Python `3.9–3.13` (not `3.14`); use the Python `3.12` `.venv` setup above.
- Without a configured authority endpoint, government submission prepares a labeled mock docket only.
- SQLite is used for local portability, not concurrent production-scale deployment.
