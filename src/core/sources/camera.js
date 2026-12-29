// Camera source: webcam + MediaPipe Gesture Recognizer. Browser only; loaded lazily in start().
import { reduceLandmarks } from '../tracker.js';

const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35';
const MODULE_URL = `${BASE}/vision_bundle.mjs`;
const WASM_URL = `${BASE}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

export function createCameraSource(opts = {}) {
  const moduleUrl = opts.moduleUrl || MODULE_URL;
  const wasmUrl = opts.wasmUrl || WASM_URL;
  const modelUrl = opts.modelUrl || MODEL_URL;
  let video = null;
  let stream = null;
  let recognizer = null;
  let lastVideoTime = -1;

  function release() {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    if (video) {
      video.srcObject = null;
      if (video.parentNode) video.parentNode.removeChild(video);
    }
    video = null;
    if (recognizer) {
      try { recognizer.close(); } catch (e) { /* ignore */ }
    }
    recognizer = null;
    lastVideoTime = -1;
  }

  async function createRecognizer(vision, fileset, delegate) {
    return vision.GestureRecognizer.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  }

  return {
    async start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' },
        });
        video = document.createElement('video');
        video.style.display = 'none';
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        document.body.appendChild(video);
        await video.play();

        const vision = await import(moduleUrl);
        const fileset = await vision.FilesetResolver.forVisionTasks(wasmUrl);
        try {
          recognizer = await createRecognizer(vision, fileset, 'GPU');
        } catch (e) {
          recognizer = await createRecognizer(vision, fileset, 'CPU');
        }
      } catch (e) {
        release();
        throw e;
      }
    },

    stop() {
      release();
    },

    // Read-only access for the camera preview panel: the hidden <video>, or null before start / after stop.
    video() {
      return video;
    },

    read(tSec) {
      if (!recognizer || !video || video.readyState < 2) return null;
      if (video.currentTime === lastVideoTime) return null;
      lastVideoTime = video.currentTime;
      const res = recognizer.recognizeForVideo(video, performance.now());
      const landmarks = res.landmarks || [];
      const worlds = res.worldLandmarks || [];
      const gestures = res.gestures || [];
      const handednesses = res.handednesses || res.handedness || [];
      const hands = [];
      for (let i = 0; i < landmarks.length; i++) {
        hands.push(reduceLandmarks(
          landmarks[i],
          gestures[i]?.[0]?.categoryName,
          handednesses[i]?.[0]?.categoryName,
          worlds[i],
        ));
      }
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const frame = { t: tSec, hands };
      if (vw > 0 && vh > 0) frame.aspect = vw / vh;
      return frame;
    },
  };
}
