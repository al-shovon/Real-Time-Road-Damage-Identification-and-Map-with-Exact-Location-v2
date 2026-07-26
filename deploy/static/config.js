// -----------------------------------------------------------------------
// Same file works for local dev AND the deployed Hugging Face Space.
// -----------------------------------------------------------------------
// Locally, the frontend (port 5500) and backend (port 8000) run as two
// separate servers, so we need the explicit localhost:8000 URL. Once
// deployed together on one Space, this same file is served FROM that
// backend, on the same origin -- so an empty string (meaning "call
// whatever origin this page came from") is correct instead.
const BACKEND_URL =
  location.hostname === "localhost" || location.hostname === "127.0.0.1"
    ? "http://localhost:8000"
    : "";

// How often (ms) to grab a frame from the camera and send it for
// detection. Lower = more responsive but more load on the backend.
const CAPTURE_INTERVAL_MS = 2000;

// Frame is downscaled to this width before upload, to keep requests fast.
const CAPTURE_WIDTH = 640;

// Two detections of the same damage type within this distance (meters)
// are treated as the same real-world pothole/crack and merged, so driving
// slowly past one pothole doesn't log it 10 times.
const CLUSTER_RADIUS_METERS = 8;
