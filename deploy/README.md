---
title: Road Damage Mapper
emoji: 🛣️
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Road Damage Mapper

Point your camera at a road while walking or driving; this app detects
potholes and cracks in real time, measures each one's shape, geotags it,
and generates a downloadable map when you stop.

Built with a fine-tuned YOLO26 instance-segmentation model (FastAPI
backend) and a vanilla-JS frontend (camera + GPS capture, Leaflet map,
PNG/GeoJSON export). Source: see the repository files in this Space.

**Note:** open this Space's direct `https://<owner>-<space-name>.hf.space`
URL rather than the `huggingface.co/spaces/...` page to use the camera —
the latter loads the app inside an iframe, and browsers block camera/
location access for embedded iframes from a different origin.
