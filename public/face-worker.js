/* global Vision, importScripts, ImageBitmap */
"use strict";

// IMAGE mode treats each frame independently, so one worker can alternate
// the two cameras without mixing up their faces. Only eye positions
// return to the page, and the transferred pixels are released immediately.
function findEyes(detections) {
  let best = null;
  let bestScore = 0;
  for (const face of detections) {
    // BlazeFace's first two keypoints mark the eyes, in anatomical order.
    const [a, b] = face.keypoints;
    if (!a || !b) continue;
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    const eyes = [left.x, left.y, right.x, right.y];
    if (!eyes.every((v) => v >= 0 && v <= 1) || left.x === right.x) continue;
    // Favor a nearby, confident face over someone in the background.
    const score = (face.boundingBox?.width ?? 1) * face.categories[0].score;
    if (score > bestScore) {
      best = eyes;
      bestScore = score;
    }
  }
  return best;
}

async function start() {
  importScripts("/vision/vision_bundle.js");
  // TensorFlow Lite also writes its CPU initialization notice to stderr.
  self.Module = {
    printErr(line) {
      if (line.startsWith("INFO:")) console.info(line);
      else console.error(line);
    },
  };
  const detector = await Vision.FaceDetector.createFromOptions(
    {
      wasmLoaderPath: "/vision/vision_wasm_internal.js",
      wasmBinaryPath: "/vision/vision_wasm_internal.wasm",
    },
    {
      baseOptions: { modelAssetPath: "/vision/detector.tflite", delegate: "CPU" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.55,
    },
  );
  self.onmessage = ({ data }) => {
    const { id, frame } = data ?? {};
    const bitmap = frame instanceof ImageBitmap;
    try {
      const eyes = bitmap && frame.width && frame.height ? findEyes(detector.detect(frame).detections) : null;
      self.postMessage({ type: "result", id, eyes });
    } catch {
      self.postMessage({ type: "error" });
    } finally {
      if (bitmap) frame.close();
    }
  };
  self.postMessage({ type: "ready" });
}

start().catch(() => self.postMessage({ type: "error" }));
