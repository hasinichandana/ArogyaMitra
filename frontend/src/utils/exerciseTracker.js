/**
 * Pure body-landmark exercise tracking state machine.
 * Uses MediaPipe Pose body landmarks ONLY (shoulders 11-12, elbows 13-14,
 * wrists 15-16, hips 23-24, knees 25-26, ankles 27-28).
 * Explicitly ignores hand/finger landmarks (17-22) and face landmarks (0-10).
 */

export const EXERCISE_CONFIGS = {
  squat: {
    id: 'squat',
    label: 'Bodyweight Squat',
    mode: 'reps',
    primaryMetricLabel: 'Knee Angle',
    secondaryMetricLabel: 'Avg Squat Depth',
    setupHint: 'Stand facing 45° or sideways so shoulders, hips, knees, and ankles are fully visible.',
    savesKneeAngle: true,
  },
  sumo_squat: {
    id: 'sumo_squat',
    label: 'Sumo Squat',
    mode: 'reps',
    primaryMetricLabel: 'Knee Angle',
    secondaryMetricLabel: 'Avg Squat Depth',
    setupHint: 'Take a wide stance with toes pointed out, keeping your full body in frame.',
    savesKneeAngle: true,
  },
  goblet_squat: {
    id: 'goblet_squat',
    label: 'Goblet Squat',
    mode: 'reps',
    primaryMetricLabel: 'Knee Angle',
    secondaryMetricLabel: 'Avg Squat Depth',
    setupHint: 'Keep your torso upright and full body visible from head to ankles.',
    savesKneeAngle: true,
  },
  pushups: {
    id: 'pushups',
    label: 'Push-ups',
    mode: 'reps',
    primaryMetricLabel: 'Elbow Angle',
    secondaryMetricLabel: 'Avg Bottom Angle',
    setupHint: 'Place camera to your side so shoulder, elbow, wrist, hip, and ankle are visible.',
    savesKneeAngle: false,
  },
  lunges: {
    id: 'lunges',
    label: 'Lunges',
    mode: 'reps',
    primaryMetricLabel: 'Front Knee Angle',
    secondaryMetricLabel: 'Avg Lunge Depth',
    setupHint: 'Stand sideways or 45° to the camera with full lower body visible.',
    savesKneeAngle: true,
  },
  bicep_curls: {
    id: 'bicep_curls',
    label: 'Bicep Curls',
    mode: 'reps',
    primaryMetricLabel: 'Elbow Angle',
    secondaryMetricLabel: 'Avg Peak Curl',
    setupHint: 'Stand upright facing the camera or 45° with shoulders, elbows, wrists, and hips visible.',
    savesKneeAngle: false,
  },
  shoulder_press: {
    id: 'shoulder_press',
    label: 'Shoulder Press',
    mode: 'reps',
    primaryMetricLabel: 'Elbow Angle',
    secondaryMetricLabel: 'Avg Lockout Angle',
    setupHint: 'Stand upright with space overhead so wrists remain inside the top of the frame.',
    savesKneeAngle: false,
  },
  plank: {
    id: 'plank',
    label: 'Plank',
    mode: 'duration',
    primaryMetricLabel: 'Body Alignment',
    secondaryMetricLabel: 'Hold Time',
    setupHint: 'Position camera sideways so shoulder, hip, and ankle form a visible straight line.',
    savesKneeAngle: false,
  },
  jumping_jacks: {
    id: 'jumping_jacks',
    label: 'Jumping Jacks',
    mode: 'reps',
    primaryMetricLabel: 'Arm Elevation',
    secondaryMetricLabel: 'Stance Spread',
    setupHint: 'Face the camera with full body and overhead arm space inside the frame.',
    savesKneeAngle: false,
  },
};

export const MOVEMENT_STATES = {
  STANDING: 'STANDING',
  DESCENDING: 'DESCENDING',
  BOTTOM: 'BOTTOM',
  ASCENDING: 'ASCENDING',
  HOLDING: 'HOLDING',
  PAUSED: 'PAUSED',
};

export function calculateAngle(a, b, c) {
  const radians =
    Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) {
    angle = 360.0 - angle;
  }
  return angle;
}

export function isLandmarkReliable(lm, minVisibility = 0.65) {
  if (!lm) return false;
  const vis = lm.visibility ?? 0;
  return (
    vis >= minVisibility &&
    lm.x >= 0.02 &&
    lm.x <= 0.98 &&
    lm.y >= 0.02 &&
    lm.y <= 0.98
  );
}

function avgVisibility(points) {
  return points.reduce((sum, p) => sum + (p?.visibility ?? 0), 0) / points.length;
}

function selectBestSide(lm, leftIndices, rightIndices, minVisibility = 0.65) {
  const leftPts = leftIndices.map((i) => lm[i]);
  const rightPts = rightIndices.map((i) => lm[i]);
  const leftOk = leftPts.every((p) => isLandmarkReliable(p, minVisibility));
  const rightOk = rightPts.every((p) => isLandmarkReliable(p, minVisibility));

  if (!leftOk && !rightOk) return null;
  if (leftOk && !rightOk) return { side: 'left', points: leftPts };
  if (rightOk && !leftOk) return { side: 'right', points: rightPts };

  return avgVisibility(leftPts) >= avgVisibility(rightPts)
    ? { side: 'left', points: leftPts }
    : { side: 'right', points: rightPts };
}

export function createTrackerState(exerciseId = 'squat') {
  return {
    exerciseId,
    state: exerciseId === 'plank' ? MOVEMENT_STATES.PAUSED : MOVEMENT_STATES.STANDING,
    reps: 0,
    smoothedPrimary: null,
    smoothedSecondary: null,
    extremeAngle: null,
    peakSamples: [],
    holdMs: 0,
    lastValidTimestamp: null,
    pendingState: null,
    pendingFrames: 0,
    frameStableCount: 0,
  };
}

function smoothValue(prev, next, alpha = 0.42) {
  if (prev === null || prev === undefined) return next;
  return prev * (1 - alpha) + next * alpha;
}

function confirmTransition(tracker, nextState, requiredFrames = 2) {
  if (tracker.state === nextState) {
    tracker.pendingState = null;
    tracker.pendingFrames = 0;
    return false;
  }
  if (tracker.pendingState === nextState) {
    tracker.pendingFrames += 1;
  } else {
    tracker.pendingState = nextState;
    tracker.pendingFrames = 1;
  }
  if (tracker.pendingFrames >= requiredFrames) {
    tracker.state = nextState;
    tracker.pendingState = null;
    tracker.pendingFrames = 0;
    return true;
  }
  return false;
}

function runCycleStateMachine(tracker, angle, thresholds, cues) {
  const {
    startHigh = true,
    enterDescending,
    reachBottom,
    enterAscending,
    completeReturn,
  } = thresholds;

  if (tracker.state === MOVEMENT_STATES.STANDING) {
    const movedIntoDescend = startHigh
      ? angle < enterDescending
      : angle > enterDescending;
    if (movedIntoDescend) {
      if (confirmTransition(tracker, MOVEMENT_STATES.DESCENDING, 2)) {
        tracker.extremeAngle = angle;
      }
      return cues.descending;
    }
    tracker.pendingState = null;
    return cues.standing;
  }

  if (tracker.state === MOVEMENT_STATES.DESCENDING) {
    tracker.extremeAngle =
      tracker.extremeAngle === null
        ? angle
        : startHigh
          ? Math.min(tracker.extremeAngle, angle)
          : Math.max(tracker.extremeAngle, angle);

    const hitBottom = startHigh ? angle <= reachBottom : angle >= reachBottom;
    if (hitBottom) {
      if (confirmTransition(tracker, MOVEMENT_STATES.BOTTOM, 2)) {
        return cues.bottom;
      }
      return cues.descending;
    }

    const abortedToStand = startHigh
      ? angle >= completeReturn
      : angle <= completeReturn;
    if (abortedToStand) {
      if (confirmTransition(tracker, MOVEMENT_STATES.STANDING, 2)) {
        tracker.extremeAngle = null;
        return cues.shallow;
      }
    }
    return cues.descending;
  }

  if (tracker.state === MOVEMENT_STATES.BOTTOM) {
    tracker.extremeAngle =
      tracker.extremeAngle === null
        ? angle
        : startHigh
          ? Math.min(tracker.extremeAngle, angle)
          : Math.max(tracker.extremeAngle, angle);

    const startedAscending = startHigh
      ? angle > enterAscending
      : angle < enterAscending;
    if (startedAscending) {
      confirmTransition(tracker, MOVEMENT_STATES.ASCENDING, 2);
      return cues.ascending;
    }
    return cues.bottom;
  }

  if (tracker.state === MOVEMENT_STATES.ASCENDING) {
    const finished = startHigh
      ? angle >= completeReturn
      : angle <= completeReturn;
    if (finished) {
      if (confirmTransition(tracker, MOVEMENT_STATES.STANDING, 2)) {
        tracker.reps += 1;
        if (tracker.extremeAngle !== null) {
          tracker.peakSamples.push(Math.round(tracker.extremeAngle * 10) / 10);
        }
        tracker.extremeAngle = null;
        return `${cues.completedPrefix} (${tracker.reps})`;
      }
      return cues.ascending;
    }

    // Prevent false duplicate count if user dips back down mid-ascent
    const dippedBack = startHigh ? angle <= reachBottom : angle >= reachBottom;
    if (dippedBack) {
      confirmTransition(tracker, MOVEMENT_STATES.BOTTOM, 2);
      return cues.bottom;
    }
    return cues.ascending;
  }

  return cues.standing;
}

function getAveragePeak(tracker) {
  if (!tracker.peakSamples.length) return null;
  const total = tracker.peakSamples.reduce((a, b) => a + b, 0);
  return Math.round((total / tracker.peakSamples.length) * 10) / 10;
}

/**
 * Process a single MediaPipe Pose landmark frame (array of 33 landmarks) for the active exercise.
 * Returns structured metrics + bodyVisible flag + warning/feedback message.
 */
export function processExerciseFrame(tracker, landmarks, nowMs = Date.now()) {
  if (!landmarks || landmarks.length < 29) {
    tracker.lastValidTimestamp = null;
    if (tracker.exerciseId === 'plank') tracker.state = MOVEMENT_STATES.PAUSED;
    return {
      bodyVisible: false,
      warning: 'Full body is outside the camera frame. Step back so your body is clearly visible.',
      feedback: 'Waiting for reliable body pose...',
      primaryMetric: null,
      secondaryMetric: getAveragePeak(tracker),
      reps: tracker.reps,
      holdSeconds: Math.floor(tracker.holdMs / 1000),
      state: tracker.state,
    };
  }

  const id = tracker.exerciseId;

  // 1. SQUAT VARIANTS (Bodyweight, Sumo, Goblet)
  if (id === 'squat' || id === 'sumo_squat' || id === 'goblet_squat') {
    const side = selectBestSide(landmarks, [11, 23, 25, 27], [12, 24, 26, 28], 0.65);
    if (!side) {
      return {
        bodyVisible: false,
        warning: 'Hips, knees, ankles, and shoulders must be clearly visible inside the frame.',
        feedback: 'Pose landmarks unreliable — adjust distance or lighting.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const [shoulder, hip, knee, ankle] = side.points;
    // Anatomical sanity check: rejects close-up finger/hand movements spoofing lower body
    const bodySpan = ankle.y - shoulder.y;
    if (!(shoulder.y < hip.y && hip.y < ankle.y && bodySpan >= 0.25)) {
      return {
        bodyVisible: false,
        warning: 'Full standing body not detected. Keep shoulders, hips, knees, and ankles in frame.',
        feedback: 'Step back so your full body is visible from shoulders to ankles.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const rawKneeAngle = calculateAngle(hip, knee, ankle);
    tracker.smoothedPrimary = smoothValue(tracker.smoothedPrimary, rawKneeAngle);
    const kneeAngle = Math.round(tracker.smoothedPrimary);

    let extraCue = '';
    if (
      id === 'sumo_squat' &&
      isLandmarkReliable(landmarks[23], 0.6) &&
      isLandmarkReliable(landmarks[24], 0.6) &&
      isLandmarkReliable(landmarks[27], 0.6) &&
      isLandmarkReliable(landmarks[28], 0.6)
    ) {
      const hipWidth = Math.abs(landmarks[23].x - landmarks[24].x);
      const ankleWidth = Math.abs(landmarks[27].x - landmarks[28].x);
      if (hipWidth > 0.03 && ankleWidth < hipWidth * 1.15) {
        extraCue = ' Widen your stance for Sumo Squat.';
      }
    }

    const feedback = runCycleStateMachine(
      tracker,
      kneeAngle,
      {
        startHigh: true,
        enterDescending: 152,
        reachBottom: 105,
        enterAscending: 118,
        completeReturn: 160,
      },
      {
        standing: 'Standing tall — descend smoothly when ready.',
        descending: 'Lowering hips — keep knees tracking over toes.',
        bottom: 'Good squat depth! Drive up through your heels.',
        ascending: 'Pressing up — keep chest proud.',
        shallow: 'Go slightly deeper (~100° knee angle) to count a full rep.',
        completedPrefix: 'Valid squat rep counted',
      }
    );

    return {
      bodyVisible: true,
      warning: '',
      feedback: `${feedback}${extraCue}`,
      primaryMetric: `${kneeAngle}°`,
      secondaryMetric:
        getAveragePeak(tracker) !== null ? `${getAveragePeak(tracker)}°` : '—',
      rawPrimaryValue: kneeAngle,
      averageKneeAngle: getAveragePeak(tracker),
      reps: tracker.reps,
      holdSeconds: 0,
      state: tracker.state,
    };
  }

  // 2. LUNGES
  if (id === 'lunges') {
    const leftLegOk = [11, 23, 25, 27].every((i) => isLandmarkReliable(landmarks[i], 0.62));
    const rightLegOk = [12, 24, 26, 28].every((i) => isLandmarkReliable(landmarks[i], 0.62));
    if (!leftLegOk && !rightLegOk) {
      return {
        bodyVisible: false,
        warning: 'Full body outside camera frame. Keep hips, knees, and ankles visible.',
        feedback: 'Adjust camera angle to show full lunge stance.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const candidates = [];
    if (leftLegOk) {
      const span = landmarks[27].y - landmarks[11].y;
      if (landmarks[11].y < landmarks[23].y && landmarks[23].y < landmarks[27].y && span >= 0.25) {
        candidates.push(calculateAngle(landmarks[23], landmarks[25], landmarks[27]));
      }
    }
    if (rightLegOk) {
      const span = landmarks[28].y - landmarks[12].y;
      if (landmarks[12].y < landmarks[24].y && landmarks[24].y < landmarks[28].y && span >= 0.25) {
        candidates.push(calculateAngle(landmarks[24], landmarks[26], landmarks[28]));
      }
    }

    if (!candidates.length) {
      return {
        bodyVisible: false,
        warning: 'Stand fully visible from shoulders to ankles to track lunges.',
        feedback: 'Full body pose not confirmed.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const activeAngle = Math.min(...candidates);
    tracker.smoothedPrimary = smoothValue(tracker.smoothedPrimary, activeAngle);
    const kneeAngle = Math.round(tracker.smoothedPrimary);

    const feedback = runCycleStateMachine(
      tracker,
      kneeAngle,
      {
        startHigh: true,
        enterDescending: 150,
        reachBottom: 105,
        enterAscending: 118,
        completeReturn: 158,
      },
      {
        standing: 'Split stance ready — drop back knee gently toward the floor.',
        descending: 'Lowering into lunge — keep front shin steady.',
        bottom: 'Good lunge depth! Push back up through your front heel.',
        ascending: 'Rising smoothly to standing.',
        shallow: 'Lower front thigh closer to parallel for a full lunge rep.',
        completedPrefix: 'Valid lunge rep counted',
      }
    );

    return {
      bodyVisible: true,
      warning: '',
      feedback,
      primaryMetric: `${kneeAngle}°`,
      secondaryMetric:
        getAveragePeak(tracker) !== null ? `${getAveragePeak(tracker)}°` : '—',
      rawPrimaryValue: kneeAngle,
      averageKneeAngle: getAveragePeak(tracker),
      reps: tracker.reps,
      holdSeconds: 0,
      state: tracker.state,
    };
  }

  // 3. PUSH-UPS
  if (id === 'pushups') {
    const side = selectBestSide(landmarks, [11, 13, 15, 23, 27], [12, 14, 16, 24, 28], 0.6);
    if (!side) {
      return {
        bodyVisible: false,
        warning: 'Position camera sideways so shoulder, elbow, wrist, hip, and ankle are visible.',
        feedback: 'Push-up pose landmarks unreliable.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const [shoulder, elbow, wrist, hip, ankle] = side.points;
    const horizontalSpan = Math.abs(ankle.x - shoulder.x);
    const bodyLineAngle = calculateAngle(shoulder, hip, ankle);
    if (horizontalSpan < 0.2 || bodyLineAngle < 135) {
      return {
        bodyVisible: false,
        warning: 'Assume a horizontal push-up plank with straight torso and legs visible.',
        feedback: 'Keep hips aligned in push-up plank position.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const rawElbowAngle = calculateAngle(shoulder, elbow, wrist);
    tracker.smoothedPrimary = smoothValue(tracker.smoothedPrimary, rawElbowAngle);
    const elbowAngle = Math.round(tracker.smoothedPrimary);

    const feedback = runCycleStateMachine(
      tracker,
      elbowAngle,
      {
        startHigh: true,
        enterDescending: 148,
        reachBottom: 98,
        enterAscending: 112,
        completeReturn: 158,
      },
      {
        standing: 'Top plank position — brace core and lower chest.',
        descending: 'Lowering chest — keep elbows tucked ~45°.',
        bottom: 'Good push-up depth! Press strongly back up.',
        ascending: 'Pushing up to full lockout.',
        shallow: 'Lower chest closer to 90° elbow bend.',
        completedPrefix: 'Valid push-up rep counted',
      }
    );

    return {
      bodyVisible: true,
      warning: '',
      feedback,
      primaryMetric: `${elbowAngle}°`,
      secondaryMetric:
        getAveragePeak(tracker) !== null ? `${getAveragePeak(tracker)}°` : '—',
      rawPrimaryValue: elbowAngle,
      averageKneeAngle: null,
      reps: tracker.reps,
      holdSeconds: 0,
      state: tracker.state,
    };
  }

  // 4. BICEP CURLS
  if (id === 'bicep_curls') {
    const side = selectBestSide(landmarks, [11, 13, 15, 23], [12, 14, 16, 24], 0.65);
    if (!side) {
      return {
        bodyVisible: false,
        warning: 'Upper body not clearly visible. Keep shoulders, elbows, wrists, and hips in frame.',
        feedback: 'Upper-body landmarks unreliable.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const [shoulder, elbow, wrist, hip] = side.points;
    if (hip.y - shoulder.y < 0.14) {
      return {
        bodyVisible: false,
        warning: 'Step back slightly so both your shoulders and hips are visible.',
        feedback: 'Full torso not detected.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const rawElbowAngle = calculateAngle(shoulder, elbow, wrist);
    tracker.smoothedPrimary = smoothValue(tracker.smoothedPrimary, rawElbowAngle);
    const elbowAngle = Math.round(tracker.smoothedPrimary);

    const feedback = runCycleStateMachine(
      tracker,
      elbowAngle,
      {
        startHigh: true,
        enterDescending: 138,
        reachBottom: 55,
        enterAscending: 75,
        completeReturn: 150,
      },
      {
        standing: 'Arms extended — curl smoothly keeping elbows pinned to sides.',
        descending: 'Curling upward with control.',
        bottom: 'Peak contraction! Lower slowly without swinging.',
        ascending: 'Lowering back to full extension.',
        shallow: 'Curl higher toward shoulders before lowering.',
        completedPrefix: 'Valid bicep curl counted',
      }
    );

    return {
      bodyVisible: true,
      warning: '',
      feedback,
      primaryMetric: `${elbowAngle}°`,
      secondaryMetric:
        getAveragePeak(tracker) !== null ? `${getAveragePeak(tracker)}°` : '—',
      rawPrimaryValue: elbowAngle,
      averageKneeAngle: null,
      reps: tracker.reps,
      holdSeconds: 0,
      state: tracker.state,
    };
  }

  // 5. SHOULDER PRESS
  if (id === 'shoulder_press') {
    const side = selectBestSide(landmarks, [11, 13, 15, 23], [12, 14, 16, 24], 0.65);
    if (!side) {
      return {
        bodyVisible: false,
        warning: 'Keep shoulders, elbows, wrists, and hips inside the camera frame.',
        feedback: 'Upper-body landmarks unreliable.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const [shoulder, elbow, wrist, hip] = side.points;
    if (hip.y - shoulder.y < 0.14) {
      return {
        bodyVisible: false,
        warning: 'Step back so shoulders and hips are both inside frame.',
        feedback: 'Full torso not detected.',
        primaryMetric: null,
        secondaryMetric: getAveragePeak(tracker),
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const rawElbowAngle = calculateAngle(shoulder, elbow, wrist);
    tracker.smoothedPrimary = smoothValue(tracker.smoothedPrimary, rawElbowAngle);
    const elbowAngle = Math.round(tracker.smoothedPrimary);

    // Shoulder press starts low (~90°) and presses overhead (>=158° with wrist above shoulder)
    const pressedAngle = wrist.y < shoulder.y ? elbowAngle : Math.min(elbowAngle, 120);
    const feedback = runCycleStateMachine(
      tracker,
      pressedAngle,
      {
        startHigh: false,
        enterDescending: 112,
        reachBottom: 158,
        enterAscending: 142,
        completeReturn: 98,
      },
      {
        standing: 'Start at shoulder height (~90° elbow) — press overhead.',
        descending: 'Pressing overhead — keep core braced.',
        bottom: 'Full overhead lockout! Lower under control.',
        ascending: 'Lowering weights back to shoulder level.',
        shallow: 'Press fully overhead until arms reach ~160°+.',
        completedPrefix: 'Valid shoulder press counted',
      }
    );

    return {
      bodyVisible: true,
      warning: '',
      feedback,
      primaryMetric: `${elbowAngle}°`,
      secondaryMetric:
        getAveragePeak(tracker) !== null ? `${getAveragePeak(tracker)}°` : '—',
      rawPrimaryValue: elbowAngle,
      averageKneeAngle: null,
      reps: tracker.reps,
      holdSeconds: 0,
      state: tracker.state,
    };
  }

  // 6. PLANK (Duration tracking)
  if (id === 'plank') {
    const side = selectBestSide(landmarks, [11, 23, 27], [12, 24, 28], 0.62);
    if (!side) {
      tracker.lastValidTimestamp = null;
      tracker.state = MOVEMENT_STATES.PAUSED;
      return {
        bodyVisible: false,
        warning: 'Side profile not detected. Keep shoulder, hip, and ankle in frame.',
        feedback: 'Plank timer paused — adjust camera so full side body is visible.',
        primaryMetric: null,
        secondaryMetric: `${Math.floor(tracker.holdMs / 1000)}s`,
        reps: 0,
        holdSeconds: Math.floor(tracker.holdMs / 1000),
        state: MOVEMENT_STATES.PAUSED,
      };
    }

    const [shoulder, hip, ankle] = side.points;
    const horizontalSpan = Math.abs(ankle.x - shoulder.x);
    const verticalDiff = Math.abs(ankle.y - shoulder.y);
    const alignAngle = Math.round(
      smoothValue(tracker.smoothedPrimary, calculateAngle(shoulder, hip, ankle))
    );
    tracker.smoothedPrimary = alignAngle;

    const isHorizontal = horizontalSpan >= 0.22 && verticalDiff <= 0.35;
    const isStraight = alignAngle >= 150 && alignAngle <= 180;

    if (isHorizontal && isStraight) {
      if (tracker.lastValidTimestamp !== null) {
        const delta = Math.max(0, Math.min(500, nowMs - tracker.lastValidTimestamp));
        tracker.holdMs += delta;
      }
      tracker.lastValidTimestamp = nowMs;
      tracker.state = MOVEMENT_STATES.HOLDING;
      return {
        bodyVisible: true,
        warning: '',
        feedback: 'Solid plank alignment! Keep core braced and neck neutral.',
        primaryMetric: `${alignAngle}°`,
        secondaryMetric: `${Math.floor(tracker.holdMs / 1000)}s`,
        rawPrimaryValue: alignAngle,
        averageKneeAngle: null,
        reps: 0,
        holdSeconds: Math.floor(tracker.holdMs / 1000),
        state: MOVEMENT_STATES.HOLDING,
      };
    }

    tracker.lastValidTimestamp = null;
    tracker.state = MOVEMENT_STATES.PAUSED;
    return {
      bodyVisible: true,
      warning: isHorizontal ? 'Adjust hips to keep a straight shoulder-hip-ankle line.' : 'Get into horizontal plank posture.',
      feedback: isHorizontal ? 'Hips sagging or piking — straighten torso to resume timer.' : 'Plank timer paused until horizontal plank is held.',
      primaryMetric: `${alignAngle}°`,
      secondaryMetric: `${Math.floor(tracker.holdMs / 1000)}s`,
      averageKneeAngle: null,
      reps: 0,
      holdSeconds: Math.floor(tracker.holdMs / 1000),
      state: MOVEMENT_STATES.PAUSED,
    };
  }

  // 7. JUMPING JACKS
  if (id === 'jumping_jacks') {
    const required = [11, 12, 15, 16, 23, 24, 27, 28];
    if (!required.every((i) => isLandmarkReliable(landmarks[i], 0.62))) {
      return {
        bodyVisible: false,
        warning: 'Full body outside camera frame. Stand back so hands and feet stay visible.',
        feedback: 'Full body landmarks unreliable.',
        primaryMetric: null,
        secondaryMetric: '—',
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const shoulderMidY = (landmarks[11].y + landmarks[12].y) / 2;
    const hipMidY = (landmarks[23].y + landmarks[24].y) / 2;
    const ankleMidY = (landmarks[27].y + landmarks[28].y) / 2;
    if (!(shoulderMidY < hipMidY && hipMidY < ankleMidY && ankleMidY - shoulderMidY >= 0.25)) {
      return {
        bodyVisible: false,
        warning: 'Stand upright with full body from head to ankles inside frame.',
        feedback: 'Step back to capture full body.',
        primaryMetric: null,
        secondaryMetric: '—',
        reps: tracker.reps,
        holdSeconds: 0,
        state: tracker.state,
      };
    }

    const leftArmAngle = calculateAngle(landmarks[23], landmarks[11], landmarks[15]);
    const rightArmAngle = calculateAngle(landmarks[24], landmarks[12], landmarks[16]);
    const avgArmElev = (leftArmAngle + rightArmAngle) / 2;
    tracker.smoothedPrimary = smoothValue(tracker.smoothedPrimary, avgArmElev);
    const armDeg = Math.round(tracker.smoothedPrimary);

    const hipWidth = Math.max(0.04, Math.abs(landmarks[23].x - landmarks[24].x));
    const ankleWidth = Math.abs(landmarks[27].x - landmarks[28].x);
    const spreadRatio = Math.round((ankleWidth / hipWidth) * 10) / 10;
    tracker.smoothedSecondary = smoothValue(tracker.smoothedSecondary, spreadRatio);

    // Combine arm raise + foot spread so arm-waving alone never counts
    const isFeetWide = spreadRatio >= 1.35;
    const effectiveProgress = isFeetWide ? armDeg : Math.min(armDeg, 75);

    const feedback = runCycleStateMachine(
      tracker,
      effectiveProgress,
      {
        startHigh: false,
        enterDescending: 65,
        reachBottom: 130,
        enterAscending: 105,
        completeReturn: 48,
      },
      {
        standing: 'Feet together, arms down — jump out and raise arms.',
        descending: 'Opening arms and legs.',
        bottom: 'Full open star position! Return to start.',
        ascending: 'Closing back to starting stance.',
        shallow: 'Raise arms overhead while jumping feet wider than hips.',
        completedPrefix: 'Valid jumping jack counted',
      }
    );

    return {
      bodyVisible: true,
      warning: '',
      feedback,
      primaryMetric: `${armDeg}°`,
      secondaryMetric: `${(tracker.smoothedSecondary ?? spreadRatio).toFixed(1)}×`,
      rawPrimaryValue: armDeg,
      averageKneeAngle: null,
      reps: tracker.reps,
      holdSeconds: 0,
      state: tracker.state,
    };
  }

  return {
    bodyVisible: false,
    warning: 'Unsupported exercise selected.',
    feedback: 'Select a supported exercise.',
    primaryMetric: null,
    secondaryMetric: null,
    reps: 0,
    holdSeconds: 0,
    state: MOVEMENT_STATES.STANDING,
  };
}
