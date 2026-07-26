"""
Road Damage Mapper — detection backend
----------------------------------------
A small FastAPI server that takes a single JPEG frame, runs it through a
YOLO instance-segmentation model, and returns each detected damage instance
as a class name, confidence score, pixel-space polygon (the damage "shape"),
and a normalized area so the frontend can classify severity.

Run locally:
    pip install -r requirements.txt
    uvicorn main:app --host 0.0.0.0 --port 8000 --reload
"""

import io
import logging

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from ultralytics import YOLO

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("road-damage-mapper")

# ---------------------------------------------------------------------------
# Model loading
# ---------------------------------------------------------------------------
# Point this at your fine-tuned weights once training/ has produced one
# (see training/train_on_colab.ipynb). Until then it falls back to the
# generic COCO-pretrained model so you can build/test the rest of the app
# — it just won't recognize potholes/cracks specifically yet.
MODEL_PATH = "model/best.pt"
FALLBACK_MODEL = "yolo26n-seg.pt"

try:
    model = YOLO(MODEL_PATH)
    log.info(f"Loaded fine-tuned model from {MODEL_PATH}. Classes: {model.names}")
except Exception:
    log.warning(
        f"Could not find {MODEL_PATH} — falling back to {FALLBACK_MODEL} "
        "(generic object detector, NOT trained on road damage). "
        "Train your own model with training/train_on_colab.ipynb, then drop "
        "best.pt into backend/model/ and restart this server."
    )
    model = YOLO(FALLBACK_MODEL)

# Severity thresholds, expressed as a fraction of total frame area covered
# by the damage mask. These are a reasonable starting heuristic, NOT a
# calibrated real-world measurement — see the README for how to improve
# this with camera calibration later.
SEVERITY_THRESHOLDS = {"low": 0.005, "medium": 0.02}


def classify_severity(area_ratio: float) -> str:
    if area_ratio < SEVERITY_THRESHOLDS["low"]:
        return "low"
    if area_ratio < SEVERITY_THRESHOLDS["medium"]:
        return "medium"
    return "high"


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
app = FastAPI(title="Road Damage Mapper — Detection API")

# Wide-open CORS for local development so the frontend (served from a
# different port/origin) can call this API from a phone or laptop browser.
# Tighten allow_origins to your deployed frontend URL before sharing this
# publicly.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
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
