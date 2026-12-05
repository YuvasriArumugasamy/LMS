import React, { useState, useEffect, useRef } from 'react';
import { Modal } from './Modal';
import { Camera, RefreshCw, CheckCircle2, ShieldAlert, X, Loader2, UserCheck } from 'lucide-react';
import * as faceapi from '@vladmandic/face-api';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import visionWasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import visionWasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import api from '../services/api';

const calculateEAR = (eyePoints) => {
  const dist = (p1, p2) => Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
  const v1 = dist(eyePoints[1], eyePoints[5]);
  const v2 = dist(eyePoints[2], eyePoints[4]);
  const h1 = dist(eyePoints[0], eyePoints[3]);
  return (v1 + v2) / (2.0 * h1);
};

const CAMERA_PREVIEW_ZOOM = 1.5;

// Track model loading state globally so we don't reload on every modal open
let modelsLoaded = false;
let modelsLoading = false;
let faceMeshLandmarker = null;
let faceMeshLoading = null;

const triangulatePoints = (points) => {
  if (points.length < 3) return [];
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const working = [...points,
    { x: centerX - 20 * span, y: centerY - span },
    { x: centerX, y: centerY + 20 * span },
    { x: centerX + 20 * span, y: centerY - span }
  ];
  const superStart = points.length;
  let triangles = [[superStart, superStart + 1, superStart + 2]];
  const isInsideCircumcircle = (point, a, b, c) => {
    const ax = a.x - point.x;
    const ay = a.y - point.y;
    const bx = b.x - point.x;
    const by = b.y - point.y;
    const cx = c.x - point.x;
    const cy = c.y - point.y;
    const determinant = (ax * ax + ay * ay) * (bx * cy - cx * by)
      - (bx * bx + by * by) * (ax * cy - cx * ay)
      + (cx * cx + cy * cy) * (ax * by - bx * ay);
    const orientation = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    return orientation > 0 ? determinant > 0 : determinant < 0;
  };

  points.forEach((point, pointIndex) => {
    const bad = triangles.filter(([a, b, c]) => isInsideCircumcircle(point, working[a], working[b], working[c]));
    const boundary = new Map();
    bad.forEach(([a, b, c]) => {
      [[a, b], [b, c], [c, a]].forEach(([from, to]) => {
        const key = from < to ? `${from}:${to}` : `${to}:${from}`;
        const edge = boundary.get(key);
        if (edge) edge.count += 1;
        else boundary.set(key, { from, to, count: 1 });
      });
    });
    const badSet = new Set(bad);
    triangles = triangles.filter((triangle) => !badSet.has(triangle));
    boundary.forEach(({ from, to, count }) => {
      if (count === 1) triangles.push([from, to, pointIndex]);
    });
  });

  const edges = new Map();
  triangles.forEach(([a, b, c]) => {
    if (a >= superStart || b >= superStart || c >= superStart) return;
    [[a, b], [b, c], [c, a]].forEach(([from, to]) => {
      const key = from < to ? `${from}:${to}` : `${to}:${from}`;
      if (!edges.has(key)) edges.set(key, [from, to]);
    });
  });
  return [...edges.values()];
};

const loadFaceModels = async () => {
  if (modelsLoaded) return;
  if (modelsLoading) {
    // Wait for ongoing load
    while (modelsLoading) await new Promise((r) => setTimeout(r, 100));
    return;
  }
  modelsLoading = true;
  const MODEL_URL = '/models';
  // Optimized: Only load models we actually use for faster initialization
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL), // Back to TinyFaceDetector for speed, but will increase inputSize
    faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
  ]);
  modelsLoaded = true;
  modelsLoading = false;
};

const loadFaceMeshModel = async () => {
  if (faceMeshLandmarker) return faceMeshLandmarker;
  if (!faceMeshLoading) {
    faceMeshLoading = (async () => {
      const wasmFileset = { wasmLoaderPath: visionWasmLoaderPath, wasmBinaryPath: visionWasmBinaryPath };
      const options = {
        baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: false,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      };
      try {
        faceMeshLandmarker = await FaceLandmarker.createFromOptions(wasmFileset, options);
      } catch (gpuError) {
        console.warn('[Face Mesh] GPU delegate unavailable; retrying on CPU.', gpuError);
        faceMeshLandmarker = await FaceLandmarker.createFromOptions(wasmFileset, {
          ...options,
          baseOptions: { ...options.baseOptions, delegate: 'CPU' }
        });
      }
      return faceMeshLandmarker;
    })().finally(() => {
      faceMeshLoading = null;
    });
  }
  return faceMeshLoading;
};

export const FaceCameraModal = ({
  isOpen,
  onClose,
  mode = 'verify', // 'register' | 'verify'
  liveVerification = false,
  verifyOnCapture = false,
  employeeName = '',
  employeeId = '',
  onCaptureSuccess,
  isSubmitting = false
}) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const meshCanvasRef = useRef(null);
  const latestMeshLandmarksRef = useRef(null);
  const lastMeshDetectionRef = useRef(0);
  const streamRef = useRef(null);
  const detectionIntervalRef = useRef(null);
  const captureFaceRef = useRef(null);
  const verifyFaceRef = useRef(null);
  const faceVerifiedRef = useRef(false);
  const verificationInFlightRef = useRef(false);
  const isEyeClosedRef = useRef(false);
  const consecutiveOpenFramesRef = useRef(0);
  const livenessVerifiedRef = useRef(false);
  const maxEARRef = useRef(0.15);

  const [cameraError, setCameraError] = useState('');
  const [status, setStatus] = useState('loading_models'); // loading_models | initializing | scanning | face_detected | captured | error
  const [statusMsg, setStatusMsg] = useState('Loading face recognition models...');
  const [capturedPreview, setCapturedPreview] = useState(null);
  const [computedDescriptor, setComputedDescriptor] = useState(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceVerified, setFaceVerified] = useState(false);
  const [livenessVerified, setLivenessVerified] = useState(false);
  const [faceDistance, setFaceDistance] = useState('unknown'); // 'too_close' | 'perfect' | 'too_far' | 'unknown'
  const [blinkAttemptTime, setBlinkAttemptTime] = useState(0); // Track how long user is trying

  const drawFaceMesh = (landmarks, verified = faceVerifiedRef.current) => {
    const canvas = meshCanvasRef.current;
    if (!canvas) return;
    const video = videoRef.current;
    const width = video?.videoWidth || canvas.width || 640;
    const height = video?.videoHeight || canvas.height || 480;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (!landmarks?.length) return;

    const ovalIndices = [...new Set(
      FaceLandmarker.FACE_LANDMARKS_FACE_OVAL.flatMap(({ start, end }) => [start, end])
    )];
    const oval = ovalIndices.map((index) => landmarks[index]).filter(Boolean);
    if (oval.length < 10) return;
    const bounds = oval.reduce((box, point) => ({
      minX: Math.min(box.minX, point.x), maxX: Math.max(box.maxX, point.x),
      minY: Math.min(box.minY, point.y), maxY: Math.max(box.maxY, point.y)
    }), { minX: 1, maxX: 0, minY: 1, maxY: 0 });
    const faceWidth = bounds.maxX - bounds.minX;
    const faceHeight = bounds.maxY - bounds.minY;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const used = new Set();
    const meshPoints = [];
    const rows = 8;
    const columns = 6;
    const xOffsets = [-1, -0.6, -0.2, 0.2, 0.6, 1];

    for (let row = 0; row < rows; row += 1) {
      const yRatio = 0.06 + (row / (rows - 1)) * 0.88;
      const rowHalfWidth = 0.4 + 0.08 * Math.sin(Math.PI * yRatio);
      for (let column = 0; column < columns; column += 1) {
        const targetX = centerX + xOffsets[column] * faceWidth * rowHalfWidth;
        const targetY = bounds.minY + yRatio * faceHeight;
        let bestIndex = -1;
        let bestDistance = Infinity;
        landmarks.forEach((point, index) => {
          if (!point || used.has(index)) return;
          const dx = (point.x - targetX) / faceWidth;
          const dy = (point.y - targetY) / faceHeight;
          const distance = dx * dx + dy * dy;
          if (distance < bestDistance) {
            bestIndex = index;
            bestDistance = distance;
          }
        });
        if (bestIndex >= 0) {
          used.add(bestIndex);
          const point = landmarks[bestIndex];
          meshPoints.push({ x: point.x * width, y: point.y * height });
        }
      }
    }

    const meshEdges = triangulatePoints(meshPoints);
    context.beginPath();
    meshEdges.forEach(([from, to]) => {
      context.moveTo(meshPoints[from].x, meshPoints[from].y);
      context.lineTo(meshPoints[to].x, meshPoints[to].y);
    });
    context.strokeStyle = verified ? 'rgba(52, 211, 153, 0.68)' : 'rgba(226, 232, 240, 0.68)';
    context.lineWidth = Math.max(0.7, width / 900);
    context.stroke();

    meshPoints.forEach((point) => {
      context.beginPath();
      context.arc(point.x, point.y, Math.max(1.1, width / 500), 0, Math.PI * 2);
      context.fillStyle = verified ? 'rgba(110, 231, 183, 0.96)' : 'rgba(248, 250, 252, 0.94)';
      context.strokeStyle = 'rgba(15, 23, 42, 0.38)';
      context.lineWidth = Math.max(0.5, width / 1800);
      context.fill();
      context.stroke();
    });
  };

  useEffect(() => {
    if (isOpen) {
      isEyeClosedRef.current = false;
      consecutiveOpenFramesRef.current = 0;
      livenessVerifiedRef.current = false;
      maxEARRef.current = 0.15;
      setLivenessVerified(false);
      setCameraError('');
      setStatus('loading_models');
      setStatusMsg('Loading face recognition models...');
      setCapturedPreview(null);
      setComputedDescriptor(null);
      setFaceDetected(false);
      latestMeshLandmarksRef.current = null;
      setFaceVerified(false);
      faceVerifiedRef.current = false;
      verificationInFlightRef.current = false;
      setFaceDistance('unknown');
      setBlinkAttemptTime(Date.now());

      initModal();

      return () => {
        cleanup();
      };
    } else {
      cleanup();
    }
  }, [isOpen]);

  useEffect(() => {
    if (capturedPreview && latestMeshLandmarksRef.current) {
      requestAnimationFrame(() => drawFaceMesh(latestMeshLandmarksRef.current, faceVerified));
    }
  }, [capturedPreview, faceVerified]);

  const initModal = async () => {
    try {
      setStatus('initializing');
      setStatusMsg('Starting camera and loading face models...');
      await Promise.all([
        loadFaceModels(),
        startCamera()
      ]);
      setStatus('scanning');
      setStatusMsg('Align your face inside the frame');
      startFaceDetectionLoop();

      // Load the visual mesh in the background so it appears in both enrolment
      // and verification. It must not delay face matching or blink detection.
      loadFaceMeshModel().catch((error) => {
        console.warn('[Face Mesh] Overlay unavailable; face verification can continue.', error);
      });
    } catch (err) {
      console.error('Face model load error:', err);
      setCameraError('Failed to load face recognition models. Please refresh and try again.');
      setStatus('error');
    }
  };

  const verifyLiveFace = async () => {
    if (!isOpen || !liveVerification || faceVerifiedRef.current || verificationInFlightRef.current || !videoRef.current) return;
    verificationInFlightRef.current = true;
    setStatusMsg(verifyOnCapture ? 'Reading face and completing login...' : 'Checking your registered face...');

    if (detectionIntervalRef.current) {
      clearInterval(detectionIntervalRef.current);
      detectionIntervalRef.current = null;
    }

    try {
      const detection = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 }))
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection) {
        setStatusMsg('Hold still and blink to retry verification');
        isEyeClosedRef.current = false;
        livenessVerifiedRef.current = false;
        setLivenessVerified(false);
        startFaceDetectionLoop();
        return;
      }

      const descriptorArray = Array.from(detection.descriptor);
      if (verifyOnCapture) {
        // Password + descriptor are verified together by /auth/login. This
        // supports pre-auth biometric login without a second camera scan.
        setComputedDescriptor(descriptorArray);
        const canvas = canvasRef.current;
        if (canvas) {
          const videoWidth = videoRef.current.videoWidth || 640;
          const videoHeight = videoRef.current.videoHeight || 480;
          canvas.width = videoWidth;
          canvas.height = videoHeight;
          canvas.getContext('2d')?.drawImage(videoRef.current, 0, 0, videoWidth, videoHeight);
          setCapturedPreview(canvas.toDataURL('image/jpeg', 0.85));
        }
        setStatus('captured');
        setStatusMsg('Face scan ready. Completing secure login...');
        cleanup();
        onCaptureSuccess?.(descriptorArray);
        return;
      }

      const response = await api.post('/auth/verify-face', {
        faceDescriptor: descriptorArray
      });

      if (response.data?.data?.verified) {
        faceVerifiedRef.current = true;
        setFaceVerified(true);
        drawFaceMesh(latestMeshLandmarksRef.current, true);
        setComputedDescriptor(descriptorArray);
        const canvas = canvasRef.current;
        if (canvas) {
          const videoWidth = videoRef.current.videoWidth || 640;
          const videoHeight = videoRef.current.videoHeight || 480;
          canvas.width = videoWidth;
          canvas.height = videoHeight;
          canvas.getContext('2d')?.drawImage(videoRef.current, 0, 0, videoWidth, videoHeight);
          setCapturedPreview(canvas.toDataURL('image/jpeg', 0.85));
        }
        setStatus('captured');
        setStatusMsg('Face Match Verified ✓');
      } else {
        setStatusMsg('Face did not match. Blink to try again');
        isEyeClosedRef.current = false;
        livenessVerifiedRef.current = false;
        setLivenessVerified(false);
        setStatus('scanning');
        startFaceDetectionLoop();
      }
    } catch (error) {
      setStatusMsg(error.response?.data?.message || 'Verification unavailable. Blink to retry');
      isEyeClosedRef.current = false;
      livenessVerifiedRef.current = false;
      setLivenessVerified(false);
      setStatus('scanning');
      startFaceDetectionLoop();
    } finally {
      verificationInFlightRef.current = false;
    }
  };

  const startCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false
      });
      streamRef.current = mediaStream;
      const video = videoRef.current;
      if (!video) throw new Error('Camera preview is unavailable.');
      video.srcObject = mediaStream;
      await new Promise((resolve, reject) => {
        const onReady = async () => {
          try {
            await video.play();
            resolve();
          } catch (error) {
            reject(error);
          }
        };
        video.addEventListener('loadedmetadata', onReady, { once: true });
        if (video.readyState >= 1) onReady();
      });
    } catch (err) {
      console.error('Camera error:', err);
      setCameraError('Cannot access camera. Please allow camera permissions.');
      setStatus('error');
    }
  };

  const startFaceDetectionLoop = () => {
    let isDetecting = false;
    // Optimized: 250ms interval instead of 150ms for better performance
    detectionIntervalRef.current = setInterval(async () => {
      if (isDetecting) return;
      if (!videoRef.current || videoRef.current.readyState < 2) return;

      isDetecting = true;
      try {
        // A smaller input keeps the live tracking responsive; the full-size capture
        // below still computes the descriptor at higher resolution.
        const detection = await faceapi.detectSingleFace(
          videoRef.current,
          new faceapi.TinyFaceDetectorOptions({ inputSize: 256, scoreThreshold: 0.4 })
        ).withFaceLandmarks();

        const meshTimestamp = performance.now();
        if (faceMeshLandmarker && detection && meshTimestamp - lastMeshDetectionRef.current >= 500) {
          lastMeshDetectionRef.current = meshTimestamp;
          const meshResult = faceMeshLandmarker.detectForVideo(videoRef.current, meshTimestamp);
          latestMeshLandmarksRef.current = meshResult.faceLandmarks?.[0] || null;
          drawFaceMesh(latestMeshLandmarksRef.current, faceVerifiedRef.current);
        }

        const hasFace = !!detection;
        setFaceDetected(hasFace);

        if (hasFace) {
          // Calculate face size for distance guidance
          const box = detection.detection.box;
          const faceWidth = box.width;
          const videoWidth = videoRef.current.videoWidth || 640;
          const facePercentage = (faceWidth / videoWidth) * 100 * CAMERA_PREVIEW_ZOOM;

          // Distance guidance based on face size
          // Perfect: 25-40% of frame width
          // Too close: >40%
          // Too far: <25%
          let distanceStatus = 'unknown';
          let distanceMsg = '';

          if (facePercentage > 68) {
            distanceStatus = 'too_close';
            distanceMsg = '📏 Move back a little';
          } else if (facePercentage < 50) {
            distanceStatus = 'too_far';
            distanceMsg = '📏 Come closer to camera';
          } else {
            distanceStatus = 'perfect';
            distanceMsg = '✓ Perfect distance';
          }

          setFaceDistance(distanceStatus);

          if (!livenessVerifiedRef.current) {
            const landmarks = detection.landmarks;
            const leftEye = landmarks.getLeftEye();
            const rightEye = landmarks.getRightEye();

            const leftEAR = calculateEAR(leftEye);
            const rightEAR = calculateEAR(rightEye);
            const avgEAR = (leftEAR + rightEAR) / 2;

            // Dynamic thresholding: adapt to the user's specific eye shape and distance
            if (avgEAR > maxEARRef.current) {
              maxEARRef.current = avgEAR; // Instantly adapt to wider open eyes
            } else if (avgEAR > 0.15) {
              // Slowly decay maxEAR to account for distance changes, but don't decay during a blink
              maxEARRef.current = maxEARRef.current * 0.99 + avgEAR * 0.01;
            }

            // A blink is a rapid relative drop from the user's normal open eye state
            const BLINK_THRESHOLD = maxEARRef.current * 0.85; // 15% drop or less is considered open
            const BLINK_CLOSED_THRESHOLD = maxEARRef.current * 0.70; // 30% drop is considered clearly closed

            if (distanceStatus !== 'perfect') isEyeClosedRef.current = false;

            if (avgEAR >= BLINK_THRESHOLD) {
              // Eyes are open
              if (isEyeClosedRef.current) {
                // Blink completed - eyes were closed and now open!
                livenessVerifiedRef.current = true;
                setLivenessVerified(true);
                isEyeClosedRef.current = false;
                consecutiveOpenFramesRef.current = 0;
                setStatusMsg(liveVerification ? 'Liveness verified. Checking face...' : 'Liveness verified ✓ Auto-capturing...');

                setTimeout(() => {
                  if (liveVerification) verifyFaceRef.current?.();
                  else captureFaceRef.current?.();
                }, 75);
              }
              consecutiveOpenFramesRef.current += 1;
            } else if (avgEAR <= BLINK_CLOSED_THRESHOLD && distanceStatus === 'perfect') {
              // Eyes are definitely closed
              isEyeClosedRef.current = true;
              consecutiveOpenFramesRef.current = 0;
            } else {
              // Ambiguous state (between 15% and 30% drop) - don't reset counter, just wait
              // This allows smoother blink detection
            }

            if (faceVerifiedRef.current) {
              setStatusMsg('Face verified ✓');
            } else if (!livenessVerifiedRef.current) {
              setStatusMsg(distanceStatus === 'perfect' ? 'Please BLINK to verify liveness' : distanceMsg);
            } else if (verificationInFlightRef.current) {
              setStatusMsg('Checking your registered face...');
            } else {
              setStatusMsg(distanceStatus === 'perfect' ? 'Liveness verified. Checking face...' : distanceMsg);
            }
          }
        } else {
          setStatusMsg('Align your face inside the frame');
          setFaceDistance('unknown');
          faceVerifiedRef.current = false;
          setFaceVerified(false);
          latestMeshLandmarksRef.current = null;
          drawFaceMesh(null, false);
          livenessVerifiedRef.current = false;
          setLivenessVerified(false);
          isEyeClosedRef.current = false;
          consecutiveOpenFramesRef.current = 0;
        }
      } catch (_) {
      } finally {
        isDetecting = false;
      }
    }, 100); // Decreased interval to 100ms to catch fast blinks
  };

  const cleanup = () => {
    if (detectionIntervalRef.current) {
      clearInterval(detectionIntervalRef.current);
      detectionIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    captureFaceRef.current = handleCaptureFace;
  });

  useEffect(() => {
    verifyFaceRef.current = verifyLiveFace;
  });

  const handleCaptureFace = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    if (status === 'processing') return;

    setStatus('processing');
    setStatusMsg('Extracting face descriptor...');

    try {
      // Stop detection loop during capture
      if (detectionIntervalRef.current) {
        clearInterval(detectionIntervalRef.current);
        detectionIntervalRef.current = null;
      }

      // Draw current frame to hidden canvas
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      // Use TinyFaceDetector for capture as well
      const detection = await faceapi
        .detectSingleFace(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 }))
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection) {
        setStatus('scanning');
        setStatusMsg('No face detected clearly. Please align your face and try again.');
        setFaceDetected(false);
        startFaceDetectionLoop();
        return;
      }

      // descriptor is Float32Array(128) — convert to plain array for JSON serialization
      const descriptorArray = Array.from(detection.descriptor);
      setComputedDescriptor(descriptorArray);
      setCapturedPreview(canvas.toDataURL('image/jpeg', 0.85));
      setStatus('captured');
      setStatusMsg('Face captured successfully ✓');
    } catch (err) {
      console.error('Face capture error:', err);
      setStatus('scanning');
      setStatusMsg('Capture failed. Please try again.');
      startFaceDetectionLoop();
    }
  };

  const handleConfirm = () => {
    if (computedDescriptor && onCaptureSuccess) {
      cleanup();
      onCaptureSuccess(computedDescriptor);
    }
  };

  const handleRetake = () => {
    setCapturedPreview(null);
    setComputedDescriptor(null);
    setFaceDetected(false);
    setFaceVerified(false);
    faceVerifiedRef.current = false;
    livenessVerifiedRef.current = false;
    setLivenessVerified(false);
    isEyeClosedRef.current = false;
    setStatus('scanning');
    setStatusMsg('Align your face inside the frame');
    startFaceDetectionLoop();
  };

  const handleClose = () => {
    cleanup();
    onClose();
  };

  const isLoading = status === 'loading_models' || status === 'initializing' || status === 'processing';

  return (
    <Modal isOpen={isOpen} onClose={handleClose} maxWidth="max-w-[min(28rem,calc(100dvh_-_7rem))]" fitViewport hideCloseButton={true}>
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-cyan-500 text-white shadow-md shadow-blue-500/20">
              <Camera className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                Face Lock Verification
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold mt-0.5">
                {mode === 'register'
                  ? `Registering face for ${employeeName || 'employee'}`
                  : 'Scan your registered face to login / logout'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        {/* Hidden canvas for frame capture */}
        <canvas ref={canvasRef} className="hidden" />

        {/* Camera Viewport */}
        <div className="relative rounded-3xl overflow-hidden bg-slate-950 border-2 border-slate-800 shadow-2xl aspect-[4/3] flex items-center justify-center">
          {cameraError ? (
            <div className="p-6 text-center text-rose-400 space-y-3">
              <ShieldAlert className="w-12 h-12 mx-auto stroke-[1.8]" />
              <p className="text-xs font-semibold">{cameraError}</p>
              <button
                type="button"
                onClick={initModal}
                className="px-4 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 rounded-xl text-xs font-bold border border-rose-500/30"
              >
                Retry
              </button>
            </div>
          ) : capturedPreview ? (
            <div className="relative w-full h-full">
              <img src={capturedPreview} alt="Captured" className="w-full h-full object-cover transform -scale-x-100 scale-[1.5]" />
              <canvas ref={meshCanvasRef} className="absolute inset-0 h-full w-full object-cover transform -scale-x-100 scale-[1.5] pointer-events-none" />

              {/* Success overlay badge */}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-transparent flex items-end justify-center p-5">
                <div className={`flex items-center gap-2.5 text-sm font-black px-5 py-3 rounded-full border-2 shadow-2xl backdrop-blur-xl ${
                  faceVerified
                    ? 'bg-emerald-600/95 border-emerald-400/60 text-white shadow-emerald-500/50'
                    : 'bg-cyan-600/95 border-cyan-400/60 text-white shadow-cyan-500/50'
                }`}>
                  <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                  {verifyOnCapture
                    ? 'Verifying & Logging In...'
                    : liveVerification
                      ? 'Face Match Verified ✓'
                      : 'Face Captured Successfully ✓'}
                </div>
              </div>
            </div>
          ) : (
            <div className="relative w-full h-full">
              {/* Loading overlay */}
              {isLoading && (
                <div className="absolute inset-0 z-20 bg-slate-950/70 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
                  <p className="text-cyan-300 text-xs font-bold">{statusMsg}</p>
                </div>
              )}

              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover transform -scale-x-100 scale-[1.5]"
              />
              <canvas ref={meshCanvasRef} className="absolute inset-0 h-full w-full object-cover transform -scale-x-100 scale-[1.5] pointer-events-none" />

              {/* HUD overlay */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="relative w-56 h-64 sm:w-64 sm:h-72">
                  {/* Yellow corner brackets - always yellow, never green */}
                  <div className="absolute top-0 left-0 w-10 h-10 border-t-[3px] border-l-[3px] border-yellow-400" />
                  <div className="absolute top-0 right-0 w-10 h-10 border-t-[3px] border-r-[3px] border-yellow-400" />
                  <div className="absolute bottom-0 left-0 w-10 h-10 border-b-[3px] border-l-[3px] border-yellow-400" />
                  <div className="absolute bottom-0 right-0 w-10 h-10 border-b-[3px] border-r-[3px] border-yellow-400" />
                </div>

                {/* Perfect Distance badge - Green pill shape at top */}
                {faceDetected && faceDistance === 'perfect' && (
                  <div className="absolute top-7 left-1/2 -translate-x-1/2 px-6 py-2.5 rounded-full bg-emerald-500 text-white text-sm font-bold shadow-lg">
                    ✓ Perfect Distance
                  </div>
                )}

                {/* Distance warnings */}
                {faceDetected && faceDistance === 'too_close' && (
                  <div className="absolute top-7 left-1/2 -translate-x-1/2 px-6 py-2.5 rounded-full bg-orange-500 text-white text-sm font-bold shadow-lg animate-pulse">
                    Move Back
                  </div>
                )}

                {faceDetected && faceDistance === 'too_far' && (
                  <div className="absolute top-7 left-1/2 -translate-x-1/2 px-6 py-2.5 rounded-full bg-orange-500 text-white text-sm font-bold shadow-lg animate-pulse">
                    Come Closer
                  </div>
                )}

              </div>
            </div>
          )}
        </div>

        {/* Status Display - Light blue box with two bullet points like reference */}
        <div className="min-h-10 -mt-1 flex items-center justify-center gap-2 rounded-xl px-3 py-2 bg-cyan-50 dark:bg-cyan-900/20 border border-cyan-200 dark:border-cyan-800" role="status" aria-live="polite">

          {/* First line - Please BLINK to verify liveness */}
          <div className="flex items-center gap-2.5 text-sm font-bold text-cyan-700 dark:text-cyan-300">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-cyan-500"></span>
            <span>{statusMsg}</span>
          </div>

          {/* Second line - BLINK your eyes to continue */}
          {faceDetected && !livenessVerifiedRef.current && faceDistance === 'perfect' && (
            <div className="hidden">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-cyan-400 animate-pulse"></span>
              <span>BLINK your eyes to continue</span>
            </div>
          )}

          {/* Show different message when verified */}
          {faceVerified && (
            <div className="hidden">
              <CheckCircle2 className="w-5 h-5" />
              <span>Face verified successfully ✓</span>
            </div>
          )}
        </div>

        {/* Action Buttons - Simple Cancel button like reference */}
        <div className="flex items-center justify-start gap-3 pt-2">
          {capturedPreview ? (
            <>
              <button
                type="button"
                onClick={handleRetake}
                disabled={isSubmitting}
                className="px-5 py-3 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 font-bold text-sm transition-all"
              >
                Retake
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={isSubmitting}
                className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm shadow-lg transition-all disabled:opacity-50"
              >
                {isSubmitting ? 'Processing...' : 'Confirm'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="px-6 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-sm transition-all"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
