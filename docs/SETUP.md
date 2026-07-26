# Setup & Development Guide

Everything needed to train the model, run the app locally, and deploy it
live for free. Follow these in order — each step depends on the last.

## Prerequisites

- Python 3.10+
- A Google account (for Colab's free GPU)
- A free [Roboflow](https://roboflow.com) account (for training data)
- Git, plus free [GitHub](https://github.com) and [Render](https://render.com)
  accounts (for deployment only — not needed to run this locally)

## 1. Train the detection model

Open `training/train_on_colab.ipynb` in [Google Colab](https://colab.research.google.com)
(**File → Upload notebook**), set the runtime to a **T4 GPU**
(**Runtime → Change runtime type**), and run the cells top to bottom.

The notebook pulls a labeled pothole/crack instance-segmentation dataset
from Roboflow Universe and fine-tunes a YOLO26-seg model on it. Expect
~10 minutes of setup plus ~20-40 minutes of training. It ends with a
`best.pt` download.

Place that file at `backend/model/best.pt`.

> **Skipping this for now?** `backend/main.py` automatically falls back to
> a generic COCO-pretrained model, so the rest of the app is fully
> testable before training finishes — it just won't recognize potholes
> specifically until you swap in your own weights.

## 2. Run the backend

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

**Verify:** `http://localhost:8000` returns `{"status":"ok", "classes": {...}}`.
If `classes` shows COCO categories (person, car, bicycle...) instead of
your damage classes, `best.pt` isn't at the expected path.

## 3. Run the frontend

Camera and location access require a secure context — `localhost`
specifically satisfies this; a plain HTTP address on another device will
not.

```bash
cd frontend
python3 -m http.server 5500
```

Open `http://localhost:5500` on the same machine as the backend, click
**Start scan**, and allow the camera/location prompts.

## 4. Testing on a phone over your local network

`localhost` means "this device," so a phone can't reach your laptop's
server that way, and a plain LAN IP (`http://192.168.x.x:5500`) won't
satisfy the browser's secure-context requirement either. For quick local
testing, tunnel both ports with [ngrok](https://ngrok.com)
(`ngrok http 5500` and `ngrok http 8000`) and point `frontend/config.js`'s
`BACKEND_URL` at the ngrok URL. For anything more permanent, skip to
deployment below.

## 5. Deploying it live, for free

This splits along the existing folder structure: the frontend as a
**Render Static Site** (instant, never sleeps) and the backend as a
**Render Web Service** (free, but sleeps after 15 minutes of inactivity —
~30-60s cold start on the next request).

### 5.1 Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit"
```

Create a new **public** repo at [github.com/new](https://github.com/new)
(don't let it auto-generate a README — this repo already has one), then:

```bash
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/road-damage-mapper.git
git push -u origin main
```

Confirm on github.com that `backend/model/best.pt` actually made it into
the repo, with a real file size.

### 5.2 Deploy the backend

1. Sign up at [render.com](https://render.com) (free, no card required).
2. **New → Web Service**, connect the GitHub repo.
3. **Root Directory:** `backend`
4. **Build Command:** `pip install -r requirements.txt`
5. **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
6. **Instance Type:** Free → **Create Web Service**.
7. Wait for the build (PyTorch install is the slow part). Once live,
   copy the URL Render gives it.

### 5.3 Point the frontend at it

```js
// frontend/config.js
const BACKEND_URL = "https://your-backend-name.onrender.com";
```

```bash
git add frontend/config.js
git commit -m "Point frontend at deployed backend"
git push
```

### 5.4 Deploy the frontend

1. Render → **New → Static Site**, same repo.
2. **Root Directory:** `frontend`.
3. **Create Static Site.**

This is the URL to actually share — it's instant and never sleeps.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Colab: `ModuleNotFoundError` on a cell that worked before | Colab wipes its environment on reconnect/idle — **Runtime → Run all** from the top |
| Downloaded weights file is named `best.pt.zip` | Normal — PyTorch checkpoints are internally zip-formatted. Just remove the `.zip` extension, don't extract it |
| Render build fails immediately | Root Directory typo — must be exactly `backend` or `frontend` |
| Backend builds but crashes on start | Start Command must use `$PORT`, not a hardcoded port number |
| Backend live, but shows COCO classes | `best.pt` missing from the repo (check `.gitignore` doesn't exclude `*.pt`) |
| Frontend loads, "Can't reach the detection backend" | `BACKEND_URL` in `config.js` doesn't match the real Render backend URL |
| Works on laptop, not phone | Double-check you're using the deployed Render URL, not `localhost` |
| Camera/location blocked | Click the address-bar padlock → site settings → allow → reload |
| PNG map export comes out blank/black | GPS coordinates weren't captured for that session — check the GeoJSON export for `null` coordinates (see project history / commit log for a real example of this bug and its fix) |
