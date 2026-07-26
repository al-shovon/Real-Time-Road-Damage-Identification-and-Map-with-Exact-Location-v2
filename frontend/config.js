// -----------------------------------------------------------------------
// Set this to match how you're running things right now:
// -----------------------------------------------------------------------
const BACKEND_URL = "http://localhost:8000";
// "http://localhost:8000"                     -- local dev (two servers)
// "https://your-backend-name.onrender.com"     -- deployed on Render
//                                                  (frontend + backend are
//                                                  separate services there,
//                                                  so this must be explicit)
// ""                                           -- only if frontend+backend
//                                                  are served from the same
//                                                  origin (e.g. a combined
//                                                  app on paid HF PRO)

// How often (ms) to grab a frame from the camera and send it for
// detection. Lower = more responsive but more load on the backend.
const CAPTURE_INTERVAL_MS = 2000;

// Frame is downscaled to this width before upload, to keep requests fast.
const CAPTURE_WIDTH = 640;

// Two detections of the same damage type within this distance (meters)
// are treated as the same real-world pothole/crack and merged, so driving
// slowly past one pothole doesn't log it 10 times.
const CLUSTER_RADIUS_METERS = 8;
