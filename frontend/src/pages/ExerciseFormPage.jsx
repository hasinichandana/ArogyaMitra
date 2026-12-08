import { useCallback, useEffect, useRef, useState } from 'react';
import { DrawingUtils, FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Info,
  RotateCcw,
  Save,
} from 'lucide-react';
import { workoutService } from '../services/workoutService';
import {
  EXERCISE_CONFIGS,
  MOVEMENT_STATES,
  createTrackerState,
  processExerciseFrame,
} from '../utils/exerciseTracker';
import { formatDate } from '../utils/formatters';
import { Alert, Badge, Button, Card } from '../components/common/UI';

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

// Draw body-only pose skeleton (shoulders, torso, arms, legs) — excludes hand/finger lines (17-22)
const BODY_ONLY_CONNECTIONS = [
  { start: 11, end: 12 },
  { start: 11, end: 13 },
  { start: 13, end: 15 },
  { start: 12, end: 14 },
  { start: 14, end: 16 },
  { start: 11, end: 23 },
  { start: 12, end: 24 },
  { start: 23, end: 24 },
  { start: 23, end: 25 },
  { start: 25, end: 27 },
  { start: 24, end: 26 },
  { start: 26, end: 28 },
];

const STATE_COLORS = {
  [MOVEMENT_STATES.STANDING]: 'slate',
  [MOVEMENT_STATES.DESCENDING]: 'sky',
  [MOVEMENT_STATES.BOTTOM]: 'emerald',
  [MOVEMENT_STATES.ASCENDING]: 'amber',
  [MOVEMENT_STATES.HOLDING]: 'emerald',
  [MOVEMENT_STATES.PAUSED]: 'amber',
};

export default function ExerciseFormPage() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const rafRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const sessionStartRef = useRef(null);
  const trackerRef = useRef(createTrackerState('squat'));

  const [exerciseType, setExerciseType] = useState('squat');
  const [cameraActive, setCameraActive] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);

  const [primaryMetric, setPrimaryMetric] = useState(null);
  const [secondaryMetric, setSecondaryMetric] = useState('—');
  const [avgKneeAngle, setAvgKneeAngle] = useState(null);
  const [movementState, setMovementState] = useState(MOVEMENT_STATES.STANDING);
  const [reps, setReps] = useState(0);
  const [holdSeconds, setHoldSeconds] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [poseWarning, setPoseWarning] = useState('');
  const [feedback, setFeedback] = useState(EXERCISE_CONFIGS.squat.setupHint);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [sessions, setSessions] = useState([]);

  const activeConfig = EXERCISE_CONFIGS[exerciseType] || EXERCISE_CONFIGS.squat;

  const loadSessions = useCallback(async () => {
    try {
      const res = await workoutService.getExerciseSessions();
      setSessions(res.data || []);
    } catch {
      // Non-blocking history fetch
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const resetTrackingMetrics = useCallback(
    (nextExerciseId = exerciseType) => {
      trackerRef.current = createTrackerState(nextExerciseId);
      sessionStartRef.current = cameraActive ? Date.now() : null;
      const cfg = EXERCISE_CONFIGS[nextExerciseId] || EXERCISE_CONFIGS.squat;
      setReps(0);
      setHoldSeconds(0);
      setElapsedSeconds(0);
      setPrimaryMetric(null);
      setSecondaryMetric(cfg.mode === 'duration' ? '0s' : '—');
      setAvgKneeAngle(null);
      setPoseWarning('');
      setMovementState(trackerRef.current.state);
      setFeedback(cfg.setupHint);
    },
    [cameraActive, exerciseType]
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    lastVideoTimeRef.current = -1;
    // Safely reset pending movement transitions while keeping logged summary visible until Reset/Restart
    trackerRef.current.pendingState = null;
    trackerRef.current.pendingFrames = 0;
    trackerRef.current.lastValidTimestamp = null;
    trackerRef.current.state =
      trackerRef.current.exerciseId === 'plank'
        ? MOVEMENT_STATES.PAUSED
        : MOVEMENT_STATES.STANDING;
    setMovementState(trackerRef.current.state);
    setPoseWarning('');
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!cameraActive) return undefined;
    const timer = setInterval(() => {
      if (sessionStartRef.current) {
        setElapsedSeconds(
          Math.max(1, Math.floor((Date.now() - sessionStartRef.current) / 1000))
        );
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [cameraActive]);

  const handleExerciseChange = (nextId) => {
    setExerciseType(nextId);
    setSuccess('');
    resetTrackingMetrics(nextId);
  };

  const ensureLandmarker = async () => {
    if (landmarkerRef.current) return landmarkerRef.current;
    setModelLoading(true);
    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_CDN);
      const landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: POSE_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.6,
        minPosePresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });
      landmarkerRef.current = landmarker;
      return landmarker;
    } finally {
      setModelLoading(false);
    }
  };

  const processPoseFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const landmarker = landmarkerRef.current;

    if (!video || !canvas || !landmarker || !streamRef.current) return;

    if (video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) {
      lastVideoTimeRef.current = video.currentTime;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;

      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const results = landmarker.detectForVideo(video, performance.now());
      const landmarks = results.landmarks?.[0] || null;

      if (landmarks) {
        const drawingUtils = new DrawingUtils(ctx);
        drawingUtils.drawConnectors(landmarks, BODY_ONLY_CONNECTIONS, {
          color: '#10b981',
          lineWidth: 3,
        });
        const bodyJoints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
          .map((idx) => landmarks[idx])
          .filter(Boolean);
        drawingUtils.drawLandmarks(bodyJoints, {
          color: '#0f172a',
          fillColor: '#34d399',
          radius: 4,
        });
      }

      const outcome = processExerciseFrame(
        trackerRef.current,
        landmarks,
        Date.now()
      );
      setPoseWarning(outcome.warning || '');
      setFeedback(outcome.feedback);
      setPrimaryMetric(outcome.primaryMetric);
      setSecondaryMetric(outcome.secondaryMetric ?? '—');
      setReps(outcome.reps);
      setHoldSeconds(outcome.holdSeconds);
      setMovementState(outcome.state);
      if (outcome.averageKneeAngle !== undefined) {
        setAvgKneeAngle(outcome.averageKneeAngle);
      }
    }

    rafRef.current = requestAnimationFrame(processPoseFrame);
  }, []);

  const startCamera = async () => {
    setError('');
    setSuccess('');

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not supported in this browser.');
      return;
    }

    try {
      await ensureLandmarker();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      trackerRef.current = createTrackerState(exerciseType);
      sessionStartRef.current = Date.now();
      setReps(0);
      setHoldSeconds(0);
      setElapsedSeconds(0);
      setPrimaryMetric(null);
      setSecondaryMetric(activeConfig.mode === 'duration' ? '0s' : '—');
      setAvgKneeAngle(null);
      setMovementState(trackerRef.current.state);
      setCameraActive(true);
      setFeedback(activeConfig.setupHint);
      rafRef.current = requestAnimationFrame(processPoseFrame);
    } catch (err) {
      stopCamera();
      setError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission was denied. Please allow camera access in your browser settings.'
          : err?.message || 'Unable to initialize camera or MediaPipe Pose model.'
      );
    }
  };

  const handleSaveSession = async () => {
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const durationToSave =
        activeConfig.mode === 'duration'
          ? Math.max(1, holdSeconds || elapsedSeconds)
          : Math.max(1, elapsedSeconds);

      const payload = {
        exercise_type: exerciseType,
        reps: activeConfig.mode === 'duration' ? 0 : reps,
        duration_seconds: durationToSave,
        average_knee_angle: activeConfig.savesKneeAngle ? avgKneeAngle : null,
      };
      const res = await workoutService.logExerciseSession(payload);
      setSessions((prev) => [res.data, ...prev]);
      setSuccess('Exercise session saved to your fitness log!');
    } catch (err) {
      setError(err?.message || 'Failed to save exercise session.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Exercise Form Check (Body Pose AI)
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Local MediaPipe body-landmark tracking with strict visibility
            checks and per-exercise state machines. No video is uploaded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={exerciseType}
            onChange={(e) => handleExerciseChange(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium"
            aria-label="Select exercise"
          >
            {Object.values(EXERCISE_CONFIGS).map((cfg) => (
              <option key={cfg.id} value={cfg.id}>
                {cfg.label}
              </option>
            ))}
          </select>

          {cameraActive ? (
            <Button variant="danger" onClick={stopCamera}>
              <CameraOff className="h-4 w-4" />
              Stop Camera
            </Button>
          ) : (
            <Button onClick={startCamera} loading={modelLoading}>
              <Camera className="h-4 w-4" />
              {modelLoading ? 'Loading Pose Model...' : 'Start Camera'}
            </Button>
          )}
        </div>
      </div>

      {/* Non-medical Assistance Disclaimer */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <p>
          <strong>Basic Exercise Assistance Only:</strong> Pose tracking runs
          locally in your browser using body landmarks only. It is not a
          medical assessment or medically accurate biomechanical diagnosis. Stop
          immediately if you experience pain or discomfort.
        </p>
      </div>

      <Alert type="error" message={error} onDismiss={() => setError('')} />
      <Alert type="success" message={success} onDismiss={() => setSuccess('')} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Camera + Body Landmark Overlay */}
        <Card className="lg:col-span-8" padding="p-4">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full -scale-x-100 object-cover"
            />
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover"
            />
            {cameraActive && poseWarning && (
              <div className="absolute left-3 right-3 top-3 flex items-center gap-2 rounded-xl bg-amber-500/95 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{poseWarning}</span>
              </div>
            )}
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white">
                <Camera className="mb-3 h-10 w-10 text-emerald-400" />
                <p className="text-base font-semibold">
                  {activeConfig.label} — Camera paused
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-300">
                  {activeConfig.setupHint}
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Activity className="h-4 w-4 text-emerald-600" />
              <span className="text-sm font-medium text-slate-800">
                {feedback}
              </span>
            </div>
            <Badge
              tone={STATE_COLORS[movementState] || 'slate'}
              className="uppercase"
            >
              State: {movementState}
            </Badge>
          </div>
        </Card>

        {/* Exercise-Specific Live Metrics & Saved History */}
        <div className="space-y-4 lg:col-span-4">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {activeConfig.label} Metrics
              </h2>
              <Badge tone="emerald">
                {activeConfig.mode === 'duration' ? 'Hold Timer' : 'Rep Counter'}
              </Badge>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              {activeConfig.mode === 'duration' ? (
                <div className="rounded-xl bg-emerald-50 p-3.5">
                  <p className="text-xs font-semibold text-emerald-700">
                    Valid Hold Time
                  </p>
                  <p className="mt-1 text-3xl font-extrabold text-emerald-900">
                    {holdSeconds}s
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-emerald-50 p-3.5">
                  <p className="text-xs font-semibold text-emerald-700">Reps</p>
                  <p className="mt-1 text-3xl font-extrabold text-emerald-900">
                    {reps}
                  </p>
                </div>
              )}

              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="text-xs font-semibold text-slate-500">
                  {activeConfig.primaryMetricLabel}
                </p>
                <p className="mt-1 text-3xl font-extrabold text-slate-900">
                  {primaryMetric ?? '—'}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="text-xs font-semibold text-slate-500">
                  {activeConfig.secondaryMetricLabel}
                </p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {secondaryMetric}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="text-xs font-semibold text-slate-500">
                  Session Time
                </p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {elapsedSeconds}s
                </p>
              </div>
            </div>

            <div className="mt-4 flex gap-2.5">
              <Button
                variant="secondary"
                onClick={() => resetTrackingMetrics(exerciseType)}
                className="flex-1"
              >
                <RotateCcw className="h-4 w-4" />
                Reset
              </Button>
              <Button
                onClick={handleSaveSession}
                loading={saving}
                disabled={elapsedSeconds === 0 && reps === 0 && holdSeconds === 0}
                className="flex-1"
              >
                <Save className="h-4 w-4" />
                Save Session
              </Button>
            </div>
          </Card>

          <Card>
            <h2 className="text-base font-bold text-slate-900">
              Recent Saved Sessions
            </h2>
            {sessions.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                No pose sessions saved yet. Complete a few reps or a plank hold
                and click Save Session.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {sessions.slice(0, 5).map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold capitalize text-slate-900">
                        {EXERCISE_CONFIGS[s.exercise_type]?.label ||
                          s.exercise_type.replace(/_/g, ' ')}
                      </p>
                      <p className="text-slate-500">
                        {formatDate(s.created_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="inline-flex items-center gap-1 font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {s.exercise_type === 'plank'
                          ? `${s.duration_seconds}s hold`
                          : `${s.reps} reps`}
                      </p>
                      <p className="text-slate-500">
                        {s.duration_seconds}s
                        {s.average_knee_angle
                          ? ` • ${s.average_knee_angle}°`
                          : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
