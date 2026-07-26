/**
 * Road Damage Mapper — frontend
 * ---------------------------------------------------------------------
 * Flow:
 *   1. Start scan  -> open camera + start GPS watch
 *   2. Every CAPTURE_INTERVAL_MS, grab a frame, send it to the backend's
 *      /detect endpoint, tag whatever comes back with the current GPS fix
 *   3. Stop scan   -> cluster nearby repeat-detections of the same damage
 *      into single points, render them on a Leaflet map, enable downloads
 *
 * Everything after "Start scan" runs client-side except the one POST to
 * BACKEND_URL/detect (config.js), which is expected to be your own local
 * FastAPI server from backend/.
 */

// ---------------------------------------------------------------------
// State
// ---------------------------------------------------------------------
let stream = null;
let watchId = null;
let captureTimer = null;
let sessionStartedAt = null;
let clockTimer = null;

let currentPosition = null; // {latitude, longitude, accuracy}
let rawDetections = [];      // every detection this session, pre-clustering
let map = null;              // Leaflet map instance, created on stop

// ---------------------------------------------------------------------
// DOM refs
// ---------------------------------------------------------------------
const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const overlayCtx = overlay.getContext("2d");
const viewport = document.getElementById("viewport");

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const hintText = document.getElementById("hintText");

const statusPill = document.getElementById("statusPill");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");

const gpsValue = document.getElementById("gpsValue");
const detCount = document.getElementById("detCount");
const timeValue = document.getElementById("timeValue");

const reportPanel = document.getElementById("reportPanel");
const summaryChips = document.getElementById("summaryChips");
const downloadMapBtn = document.getElementById("downloadMapBtn");
const downloadDataBtn = document.getElementById("downloadDataBtn");
const resetBtn = document.getElementById("resetBtn");

// ---------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------
function setStatus(mode, text) {
  statusPill.classList.remove("live", "ready");
  if (mode) statusPill.classList.add(mode);
  statusText.textContent = text;
}

function setHint(text) {
  hintText.textContent = text || "";
}

function formatCoord(lat, lon) {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

function formatClock(ms) {
  const totalSec = Math.floor(ms / 1000);
  const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const s = String(totalSec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

// Haversine distance in meters between two lat/lon points.
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ---------------------------------------------------------------------
// Start / stop
// ---------------------------------------------------------------------
startBtn.addEventListener("click", startScan);
stopBtn.addEventListener("click", stopScan);
resetBtn.addEventListener("click", resetSession);

async function startScan() {
  startBtn.disabled = true;
  setHint("Requesting camera…");

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
  } catch (err) {
    setHint(
      "Camera access was blocked. Allow camera permission for this site in your browser settings, then press start scan again."
    );
    startBtn.disabled = false;
    return;
  }

  video.srcObject = stream;
  await new Promise((resolve) => (video.onloadedmetadata = resolve));
  video.play();
  sizeOverlayToViewport();

  setHint("Requesting location…");
  const gotFirstFix = await new Promise((resolve) => {
    if (!("geolocation" in navigator)) {
      setHint("This browser doesn't support location access.");
      resolve(false);
      return;
    }
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        currentPosition = pos.coords;
        gpsValue.textContent = formatCoord(
          pos.coords.latitude,
          pos.coords.longitude
        );
        resolve(true);
      },
      (err) => {
        setHint(
          "Location access was blocked. Allow location permission for this site, then press start scan again."
        );
        resolve(false);
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
  });

  if (!gotFirstFix) {
    stream.getTracks().forEach((t) => t.stop());
    startBtn.disabled = false;
    return;
  }

  // Live state
  rawDetections = [];
  detCount.textContent = "0";
  sessionStartedAt = Date.now();
  viewport.classList.add("active");
  setStatus("live", "Scanning");
  setHint("Move the camera over the road surface. Detections log automatically.");

  startBtn.disabled = true;
  stopBtn.disabled = false;

  clockTimer = setInterval(() => {
    timeValue.textContent = formatClock(Date.now() - sessionStartedAt);
  }, 1000);

  captureTimer = setInterval(captureFrame, CAPTURE_INTERVAL_MS);
  captureFrame(); // don't wait a full interval for the first one
}

function stopScan() {
  clearInterval(captureTimer);
  clearInterval(clockTimer);
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  if (stream) stream.getTracks().forEach((t) => t.stop());

  viewport.classList.remove("active");
  viewport.classList.add("done");
  setStatus("ready", "Session complete");
  setHint("");
  startBtn.disabled = false;
  stopBtn.disabled = true;
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);

  buildReport();
}

function resetSession() {
  rawDetections = [];
  if (map) {
    map.remove();
    map = null;
  }
  reportPanel.hidden = true;
  viewport.classList.remove("done");
  document.getElementById("placeholder").style.display = "flex";
  detCount.textContent = "0";
  timeValue.textContent = "00:00";
  gpsValue.textContent = "—, —";
  setStatus(null, "Idle");
}

// ---------------------------------------------------------------------
// Capture + detect loop
// ---------------------------------------------------------------------
function sizeOverlayToViewport() {
  const rect = viewport.getBoundingClientRect();
  overlay.width = rect.width;
  overlay.height = rect.height;
}
window.addEventListener("resize", () => {
  if (viewport.classList.contains("active")) sizeOverlayToViewport();
});

async function captureFrame() {
  if (!currentPosition || video.videoWidth === 0) return;

  const scale = CAPTURE_WIDTH / video.videoWidth;
  const cw = CAPTURE_WIDTH;
  const ch = Math.round(video.videoHeight * scale);

  const captureCanvas = document.createElement("canvas");
  captureCanvas.width = cw;
  captureCanvas.height = ch;
  captureCanvas.getContext("2d").drawImage(video, 0, 0, cw, ch);

  // currentPosition is a GeolocationCoordinates object. Its latitude/
  // longitude/accuracy are getters defined on the prototype, not plain
  // own properties -- so `{ ...currentPosition }` silently copies
  // nothing. Pull each field out by name instead.
  const posSnapshot = {
    latitude: currentPosition.latitude,
    longitude: currentPosition.longitude,
    accuracy: currentPosition.accuracy,
  };
  const takenAt = Date.now();

  captureCanvas.toBlob(
    async (blob) => {
      if (!blob) return;
      const form = new FormData();
      form.append("file", blob, "frame.jpg");

      let data;
      try {
        const res = await fetch(`${BACKEND_URL}/detect`, {
          method: "POST",
          body: form,
        });
        if (!res.ok) throw new Error(`Backend returned ${res.status}`);
        data = await res.json();
      } catch (err) {
        setHint(
          `Can't reach the detection backend at ${BACKEND_URL} — is it running? (uvicorn main:app --reload)`
        );
        return;
      }

      if (!data.detections || data.detections.length === 0) {
        drawOverlay([], cw, ch);
        return;
      }

      for (const det of data.detections) {
        rawDetections.push({
          ...det,
          lat: posSnapshot.latitude,
          lon: posSnapshot.longitude,
          accuracy: posSnapshot.accuracy,
          timestamp: takenAt,
        });
      }
      detCount.textContent = String(rawDetections.length);
      drawOverlay(data.detections, cw, ch);
    },
    "image/jpeg",
    0.82
  );
}

// Maps a point from captured-frame space -> native video space -> the
// on-screen video element's space (which is cropped by object-fit: cover).
function drawOverlay(detections, cw, ch) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const dw = overlay.width;
  const dh = overlay.height;

  const coverScale = Math.max(dw / vw, dh / vh);
  const offsetX = (dw - vw * coverScale) / 2;
  const offsetY = (dh - vh * coverScale) / 2;
  const toNative = cw / vw; // == ch / vh

  overlayCtx.clearRect(0, 0, dw, dh);
  overlayCtx.lineWidth = 2;
  overlayCtx.font = "12px 'IBM Plex Mono', monospace";

  const severityColor = { low: "#9fd356", medium: "#f2994a", high: "#e0524a" };

  for (const det of detections) {
    overlayCtx.strokeStyle = severityColor[det.severity] || "#f2c94c";
    overlayCtx.beginPath();
    det.polygon.forEach(([px, py], i) => {
      const x = (px / toNative) * coverScale + offsetX;
      const y = (py / toNative) * coverScale + offsetY;
      if (i === 0) overlayCtx.moveTo(x, y);
      else overlayCtx.lineTo(x, y);
    });
    overlayCtx.closePath();
    overlayCtx.stroke();

    const labelX = (det.bbox[0] / toNative) * coverScale + offsetX;
    const labelY = (det.bbox[1] / toNative) * coverScale + offsetY - 6;
    overlayCtx.fillStyle = severityColor[det.severity] || "#f2c94c";
    overlayCtx.fillText(`${det.class} ${(det.confidence * 100).toFixed(0)}%`, labelX, Math.max(labelY, 12));
  }
}

// ---------------------------------------------------------------------
// Post-session: cluster nearby repeats, build the report + map
// ---------------------------------------------------------------------
function clusterDetections(detections, radiusMeters) {
  const clusters = [];
  for (const det of detections) {
    const match = clusters.find(
      (c) =>
        c.class === det.class &&
        distanceMeters(c.lat, c.lon, det.lat, det.lon) <= radiusMeters
    );
    if (match) {
      match.count += 1;
      // Keep the highest-confidence observation's shape/severity as the
      // representative one for this cluster.
      if (det.confidence > match.confidence) {
        Object.assign(match, {
          confidence: det.confidence,
          severity: det.severity,
          area_ratio: det.area_ratio,
        });
      }
    } else {
      clusters.push({ ...det, count: 1 });
    }
  }
  return clusters;
}

function buildReport() {
  const clusters = clusterDetections(rawDetections, CLUSTER_RADIUS_METERS);
  reportPanel.hidden = false;
  reportPanel.dataset.clusters = JSON.stringify(clusters);

  renderChips(clusters);
  renderMap(clusters);
}

function renderChips(clusters) {
  const counts = { low: 0, medium: 0, high: 0 };
  clusters.forEach((c) => counts[c.severity]++);

  summaryChips.innerHTML = "";
  const total = document.createElement("span");
  total.className = "chip";
  total.innerHTML = `<b>${clusters.length}</b> damage point${clusters.length === 1 ? "" : "s"}`;
  summaryChips.appendChild(total);

  for (const sev of ["high", "medium", "low"]) {
    if (!counts[sev]) continue;
    const chip = document.createElement("span");
    chip.className = `chip ${sev}`;
    chip.innerHTML = `<b>${counts[sev]}</b> ${sev}`;
    summaryChips.appendChild(chip);
  }

  if (clusters.length === 0) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = "No damage detected this session";
    summaryChips.appendChild(chip);
  }
}

let tilesReadyPromise = null;

function renderMap(clusters) {
  if (map) {
    map.remove();
    map = null;
  }

  const center = clusters.length
    ? [clusters[0].lat, clusters[0].lon]
    : [0, 0];
  map = L.map("map", { attributionControl: true }).setView(center, 17);

  const tileLayer = L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    { attribution: "&copy; OpenStreetMap contributors", crossOrigin: true }
  ).addTo(map);

  tilesReadyPromise = new Promise((resolve) => {
    tileLayer.once("load", resolve);
    setTimeout(resolve, 4000); // safety net if 'load' never fires
  });

  const severityColor = { low: "#9fd356", medium: "#f2994a", high: "#e0524a" };

  clusters.forEach((c) => {
    const radius = 7 + Math.min(c.area_ratio * 400, 18);
    const marker = L.circleMarker([c.lat, c.lon], {
      radius,
      color: severityColor[c.severity],
      weight: 2,
      fillColor: severityColor[c.severity],
      fillOpacity: 0.55,
    }).addTo(map);

    marker.bindPopup(
      `<div class="pop-title">${c.class} — ${c.severity}</div>` +
        `<div class="pop-mono">confidence ${(c.confidence * 100).toFixed(0)}% · seen ${c.count}x</div>` +
        `<div class="pop-mono">${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}</div>`
    );
  });

  if (clusters.length > 1) {
    map.fitBounds(
      clusters.map((c) => [c.lat, c.lon]),
      { padding: [40, 40] }
    );
  }
}

// ---------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------
downloadMapBtn.addEventListener("click", async () => {
  const mapEl = document.getElementById("map");
  downloadMapBtn.disabled = true;
  downloadMapBtn.textContent = "Rendering…";
  try {
    if (tilesReadyPromise) await tilesReadyPromise;
    const dataUrl = await domtoimage.toPng(mapEl, {
      width: mapEl.clientWidth,
      height: mapEl.clientHeight,
    });
    triggerDownload(dataUrl, "road-damage-map.png");
  } catch (err) {
    setHint("Couldn't render the map image — see console for details.");
    console.error(err);
  } finally {
    downloadMapBtn.disabled = false;
    downloadMapBtn.textContent = "Download map (PNG)";
  }
});

downloadDataBtn.addEventListener("click", () => {
  const clusters = JSON.parse(reportPanel.dataset.clusters || "[]");
  const geojson = {
    type: "FeatureCollection",
    features: clusters.map((c) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [c.lon, c.lat] },
      properties: {
        damage_type: c.class,
        severity: c.severity,
        confidence: c.confidence,
        area_ratio: c.area_ratio,
        times_observed: c.count,
      },
    })),
  };
  const blob = new Blob([JSON.stringify(geojson, null, 2)], {
    type: "application/geo+json",
  });
  triggerDownload(URL.createObjectURL(blob), "road-damage-data.geojson");
});

function triggerDownload(href, filename) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
