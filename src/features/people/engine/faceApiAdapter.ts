import * as api from '@vladmandic/face-api/dist/face-api.esm-nobundle.js';
import * as tf from '@tensorflow/tfjs';
import { setThreadsCount, setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { estimateFacePose } from './pose';
import { FACE_MODEL, type FaceBackend, type FaceFeatures, type FaceModelAdapter } from './types';
import { FACE_DETECTION_MIN_CONFIDENCE, FACE_AUTOMATIC_MIN_CONFIDENCE, retainFaceDetection } from './detectionPolicy';

async function detectMirroredFaces(image: OffscreenCanvas, options: api.SsdMobilenetv1Options) {
  const mirrored = new OffscreenCanvas(image.width, image.height);
  try {
    const context = mirrored.getContext('2d')!;
    context.translate(image.width, 0);
    context.scale(-1, 1);
    context.drawImage(image, 0, 0);
    return await api.detectAllFaces(mirrored as unknown as HTMLCanvasElement, options);
  } finally {
    mirrored.width = mirrored.height = 1;
  }
}

// No second bundled TF registry. These exact versions are pinned together.
export class FaceApiAdapter implements FaceModelAdapter {
  async loadModel(base: string, backend: FaceBackend) {
    class MissingElement {}
    api.env.setEnv({
      Canvas: OffscreenCanvas, CanvasRenderingContext2D: new OffscreenCanvas(1, 1).getContext('2d')!.constructor,
      Image: MissingElement, Video: MissingElement, ImageData,
      createCanvasElement: () => new OffscreenCanvas(1, 1), createImageElement: () => new MissingElement(), createVideoElement: () => new MissingElement(), readFile: async () => { throw new Error('Worker file IO disabled'); }, fetch: globalThis.fetch.bind(globalThis),
    } as unknown as api.Environment);
    setWasmPaths(`${base}runtime/`); setThreadsCount(1);
    tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false);
    let chosen = backend;
    if (backend === 'auto') {
      try { chosen = await tf.setBackend('wasm') ? 'wasm' : 'cpu'; } catch { chosen = 'cpu'; }
    }
    if (!await tf.setBackend(chosen === 'auto' ? 'cpu' : chosen)) throw new Error('얼굴 실행 환경을 시작하지 못했습니다.');
    await tf.ready();
    try {
      await Promise.all([api.nets.ssdMobilenetv1.loadFromUri(base), api.nets.faceLandmark68Net.loadFromUri(base), api.nets.faceRecognitionNet.loadFromUri(base)]);
    } catch (error) { this.disposeModel(); throw error; }
  }
  async detectFaces(image: OffscreenCanvas): Promise<FaceFeatures[]> {
    // Keep FaceAPI's 68-point alignment and original descriptor pipeline.
    const options = new api.SsdMobilenetv1Options({ minConfidence: FACE_DETECTION_MIN_CONFIDENCE, maxResults: 100 });
    const faces = await api.detectAllFaces(image as unknown as HTMLCanvasElement, options).withFaceLandmarks().withFaceDescriptors();
    const results: FaceFeatures[] = [];
    let mirroredDetections: api.FaceDetection[] | undefined;
    for (const face of faces.filter(face => retainFaceDetection(face.detection))) {
      const { x, y, width, height } = face.detection.box;
      const eyes = [face.landmarks.getLeftEye(), face.landmarks.getRightEye()].map((points) => ({
        x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
        y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
      }));
      const eyeDeltaX = eyes[1].x - eyes[0].x;
      const eyeDeltaY = eyes[1].y - eyes[0].y;
      const rollDegrees = Math.atan2(eyeDeltaY, eyeDeltaX) * 180 / Math.PI;
      const nose = face.landmarks.getNose()[3];
      const eyeSpan = Math.abs(eyeDeltaX);
      const asymmetry = Math.abs(nose.x - (eyes[0].x + eyes[1].x) / 2) / Math.max(eyeSpan, 1);
      // Turned/low-confidence faces stay visible for explicit confirmation.
      const positions=face.landmarks.positions;
      const pose=estimateFacePose([30,8,36,45,48,54].map(i=>positions[i]),image.width,image.height);
      // A weak candidate with tightly clustered eyes and an unusable pose can
      // still be a real face. Require a matching detection in a flipped view.
      const weakDetection = face.detection.score < FACE_AUTOMATIC_MIN_CONFIDENCE;
      if (weakDetection && pose.quality === 'unknown' && Math.hypot(eyeDeltaX, eyeDeltaY) < width / 4) {
        mirroredDetections ??= await detectMirroredFaces(image, options);
        const mirroredBox = new api.Box({ x: image.width - x - width, y, width, height });
        if (!mirroredDetections.some(candidate => api.iou(candidate.box, mirroredBox) >= 0.5)) continue;
      }

      const size = Math.min(Math.max(width, height) * 1.35, image.width, image.height);
      const left = Math.max(0, Math.min(image.width - size, x + width / 2 - size / 2));
      const top = Math.max(0, Math.min(image.height - size, y + height / 2 - size / 2));
      const crop = new OffscreenCanvas(144, 144);
      crop.getContext('2d')!.drawImage(image, left, top, size, size, 0, 0, 144, 144);
      const blob = await crop.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const thumbnail = `data:image/jpeg;base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}`;
      const usable = face.detection.score >= FACE_AUTOMATIC_MIN_CONFIDENCE && Math.min(width, height) >= 60 && Math.abs(rollDegrees) <= 25 && asymmetry <= 0.35;
      results.push({ descriptor: Array.from(face.descriptor), thumbnail, modelVersion: FACE_MODEL,
        box: [x / image.width, y / image.height, width / image.width, height / image.height],
        quality: usable ? 'usable' : 'review', view: pose.view, pose, rollDegrees });
    }
    return results;
  }
  // The public operation is deliberately the same landmark-aligned pipeline.
  async extractDescriptor(image: OffscreenCanvas) { const faces = await this.detectFaces(image); if (faces.length !== 1) throw new Error('하나의 얼굴을 선택해 주세요.'); return faces[0].descriptor; }
  getModelVersion() { return FACE_MODEL; }
  disposeModel() { for (const net of [api.nets.ssdMobilenetv1, api.nets.faceLandmark68Net, api.nets.faceRecognitionNet]) if (net.isLoaded) net.dispose(); }
}
export function runtimeInfo() {
  const memory = tf.memory();
  return { backend: tf.getBackend(), tensors: memory.numTensors, tensorBytes: memory.numBytes,
    simd: tf.getBackend() === 'wasm' && tf.env().getBool('WASM_HAS_SIMD_SUPPORT') };
}
