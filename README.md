# 🛣️ Road Damage Mapper

**Real-time road damage detection and geospatial mapping — running entirely
in the browser, backed by a custom fine-tuned computer vision model.**

Point a phone or laptop camera at a road while walking or driving. The app
detects potholes and cracks frame-by-frame, segments each one's actual
shape (not just a bounding box), geotags it against live GPS, and — on
stop — generates an interactive map of everything found, exportable as a
PNG or GeoJSON.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Python](https://img.shields.io/badge/Python-3.10+-blue)
![YOLO26](https://img.shields.io/badge/Model-YOLO26--seg-orange)

**🔗 [Live demo](#)** — replace this link with your deployed Render URL
(see `docs/SETUP.md`). Use the app's own URL directly, not a link that
wraps it in a frame — camera/location permissions need the page to be
top-level.

![Architecture diagram](docs/architecture.svg)

## Why this project

Most "road damage detection" tutorials stop at running a pretrained model
on a static image. This one builds the full pipeline a real pavement-
inspection tool would need: live capture → detection → shape measurement
→ geotagging → deduplication → a map you can actually hand someone. It's
also deployed and reachable from any phone, not just a local script.

## Features

- **In-browser capture** — camera + GPS via standard Web APIs, no app
  install, works on both desktop and mobile browsers
- **Instance segmentation, not just boxes** — a fine-tuned YOLO26-seg
  model outputs each damage instance's actual pixel-mask shape, which is
  what makes area/severity estimation possible at all
- **Live detection overlay** — bounding shapes drawn over the camera feed
  in real time, correctly aligned despite the video's `object-fit: cover`
  cropping (a genuinely fiddly bit of coordinate math)
- **Automatic deduplication** — repeat detections of the same pothole
  across consecutive frames are merged by GPS distance + class, not
  logged as dozens of separate points
- **Exportable results** — an interactive Leaflet map plus one-click PNG
  and GeoJSON downloads
- **Actually deployed** — free, live hosting (see below), not just a
  local demo

## How it works

1. The browser grabs a frame every ~2 seconds along with the current GPS
   fix and POSTs it to the backend.
2. FastAPI runs the frame through the fine-tuned YOLO26 segmentation
   model and returns each detection's class, confidence, pixel polygon,
   and normalized area.
3. The browser classifies severity from that area, clusters nearby
   repeat detections together, and — once you stop the scan — renders
   everything on a Leaflet map.

## Tech stack

| Layer | Tools |
|---|---|
| **CV / ML** | YOLO26 (Ultralytics), fine-tuned via transfer learning; OpenCV; PyTorch |
| **Training** | Google Colab (free GPU), dataset from Roboflow Universe |
| **Backend** | Python, FastAPI |
| **Frontend** | Vanilla JS, HTML5 (`getUserMedia`, Geolocation API), Leaflet.js |
| **Deployment** | Render (Static Site + Web Service), GitHub |

## Model

Fine-tuned from `yolo26n-seg` (Ultralytics) on the
[Road Damage Detection](https://universe.roboflow.com/rdd-heop9/road-damage-detection-ytvlw)
instance-segmentation dataset (Roboflow Universe, CC BY 4.0), detecting
potholes and cracks.

<!--
Fill in your actual numbers from the Colab training run (the notebook
prints these in the "Check how it did" cell):
-->
| Metric | Value |
|---|---|
| mAP50 (box) | `<fill in>` |
| mAP50 (mask) | `<fill in>` |
| Training images | `<fill in>` |
| Epochs | 60 |

## Project structure

```
training/   Colab notebook to fine-tune YOLO26-seg on a Roboflow dataset
backend/    FastAPI server — one endpoint, POST /detect
frontend/   Camera + GPS capture, live overlay, map, PNG/GeoJSON export
deploy/     Alternative all-in-one bundle for a single-host deployment
docs/       Architecture diagram + full setup/deployment walkthrough
```

## Getting started

```bash
git clone https://github.com/YOUR_USERNAME/road-damage-mapper.git
cd road-damage-mapper/backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload   # http://localhost:8000

# in a second terminal
cd ../frontend
python3 -m http.server 5500 # http://localhost:5500
```

You'll need a trained `best.pt` in `backend/model/` first — full training,
local setup, and free deployment steps are in
**[`docs/SETUP.md`](docs/SETUP.md)**.

## Limitations & future work

Documenting these honestly rather than glossing over them:

- **Area is reported as "% of frame," not real-world cm²/m².** True
  ground measurements need camera calibration (known mount height/angle)
  and a homography transform from pixels to ground distance — a solid
  follow-up project on its own.
- **Deduplication is distance + class based** (merges same-type
  detections within ~8m), not frame-to-frame object tracking like
  ByteTrack. Works reasonably at walking/driving pace, but a tracked
  approach would be more robust.
- **Severity thresholds are a starting heuristic**, not a calibrated
  standard like Pavement Condition Index (PCI). Worth tuning against real
  camera output.
- **Backend cold starts** on the free Render tier after 15 minutes of
  inactivity (~30-60s to wake). A paid tier or a periodic keep-alive ping
  would remove this for a production use case.

## License

MIT — see [LICENSE](LICENSE).

## Acknowledgments

Training data from the
[Road Damage Detection](https://universe.roboflow.com/rdd-heop9/road-damage-detection-ytvlw)
dataset on Roboflow Universe (CC BY 4.0). Built on
[Ultralytics YOLO26](https://github.com/ultralytics/ultralytics).
