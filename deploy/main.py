"""
Road Damage Mapper — combined deployment app
----------------------------------------------
Identical detection logic to backend/main.py, but also serves the
frontend's static files from the SAME app on the SAME origin. That means:
  - one thing to deploy (one Hugging Face Space, one Dockerfile)
  - no CORS configuration needed (frontend and API share an origin)
  - frontend/config.js's auto-detection resolves BACKEND_URL to "" here

Local dev should keep using backend/main.py + frontend/'s two-server setup
(hot-reload on both sides is nicer for iterating). Use THIS version only
for the deployed copy.
"""

import io
import logging

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from ultralytics import YOLO

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("road-damage-mapper")

# ---------------------------------------------------------------------
# Model loading — identical to backend/main.py
# ---------------------------------------------------------------------
MODEL_PATH = "model/best.pt"
FALLBACK_MODEL = "yolo26n-seg.pt"

try:
    model = YOLO(MODEL_PATH)
    log.info(f"Loaded fine-tuned model from {MODEL_PATH}. Classes: {model.names}")
except Exception:
    log.warning(
        f"Could not find {MODEL_PATH} — falling back to {FALLBACK_MODEL} "
        "(generic object detector, NOT trained on road damage)."
    )
    model = YOLO(FALLBACK_MODEL)

SEVERITY_THRESHOLDS = {"low": 0.005, "medium": 0.02}


def classify_severity(area_ratio: float) -> str:
    if area_ratio < SEVERITY_THRESHOLDS["low"]:
        return "low"
    if area_ratio < SEVERITY_THRESHOLDS["medium"]:
        return "medium"
    return "high"


# ---------------------------------------------------------------------
# App
# ---------------------------------------------------------------------
app = FastAPI(title="Road Damage Mapper")

# Same-origin once deployed, so this is mostly a no-op safety net rather
# than a hard requirement — harmless to leave permissive for a demo.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# NOTE: this is /api/health, not "/" — "/" is reserved for the static
# frontend's index.html, mounted at the bottom of this file.
@app.get("/api/health")
def health():
    return {"status": "ok", "classes": model.names}


@app.post("/detect")
async def detect(file: UploadFile = File(...)):
    raw = await file.read()
    if not raw:
        raise HTTPException(400, "Empty upload")

    arr = np.frombuffer(raw, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(400, "Could not decode image")

    h, w = img.shape[:2]
    frame_area = float(h * w)

    results = model(img, conf=0.35, verbose=False)[0]

    detections = []
    if results.masks is not None:
        for i, polygon in enumerate(results.masks.xy):
            box = results.boxes[i]
            cls_id = int(box.cls[0])
            conf = float(box.conf[0])

            area_px = float(cv2.contourArea(polygon.astype(np.float32)))
            area_ratio = area_px / frame_area if frame_area else 0.0

            x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]

            detections.append(
                {
                    "class": model.names[cls_id],
                    "confidence": round(conf, 3),
                    "area_px": round(area_px, 1),
                    "area_ratio": round(area_ratio, 5),
                    "severity": classify_severity(area_ratio),
                    "polygon": [[round(float(x), 1), round(float(y), 1)] for x, y in polygon],
                    "bbox": [x1, y1, x2, y2],
                }
            )

    return {
        "detections": detections,
        "image_width": w,
        "image_height": h,
    }


# ---------------------------------------------------------------------
# Static frontend — must be mounted LAST so it doesn't shadow the API
# routes above. html=True makes "/" resolve to static/index.html.
# ---------------------------------------------------------------------
app.mount("/", StaticFiles(directory="static", html=True), name="static")
