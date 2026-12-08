import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXERCISE_CONFIGS,
  MOVEMENT_STATES,
  calculateAngle,
  createTrackerState,
  processExerciseFrame,
} from '../src/utils/exerciseTracker.js';

function makeEmptyPose() {
  return Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.1,
  }));
}

/**
 * Construct realistic normalized body landmarks for a given knee angle (squat/lunge).
 * Uses hip-knee-ankle geometry with shoulder above hip and ankle below hip.
 */
function makeSquatPose({ kneeAngleDeg = 175, visibility = 0.95, wideStance = false } = {}) {
  const lm = makeEmptyPose();
  const rad = ((180 - kneeAngleDeg) * Math.PI) / 180;
  // Left & right shoulders
  lm[11] = { x: 0.44, y: 0.2, visibility };
  lm[12] = { x: 0.56, y: 0.2, visibility };
  // Elbows & wrists
  lm[13] = { x: 0.4, y: 0.35, visibility };
  lm[14] = { x: 0.6, y: 0.35, visibility };
  lm[15] = { x: 0.39, y: 0.48, visibility };
  lm[16] = { x: 0.61, y: 0.48, visibility };
  // Hips
  lm[23] = { x: 0.45, y: 0.5, visibility };
  lm[24] = { x: 0.55, y: 0.5, visibility };

  // Knee positioned relative to hip and ankle to yield requested angle
  const thighLen = 0.18;
  const shinLen = 0.18;
  const kneeXLeft = 0.45 - Math.sin(rad / 2) * thighLen;
  const kneeY = 0.5 + Math.cos(rad / 2) * thighLen;
  const ankleY = kneeY + Math.cos(rad / 2) * shinLen;
  const ankleOffset = wideStance ? 0.12 : 0.0;

  lm[25] = { x: kneeXLeft, y: kneeY, visibility };
  lm[26] = { x: kneeXLeft + 0.1, y: kneeY, visibility };
  lm[27] = { x: 0.45 - ankleOffset, y: Math.min(0.95, ankleY), visibility };
  lm[28] = { x: 0.55 + ankleOffset, y: Math.min(0.95, ankleY), visibility };
  return lm;
}

function feedFrames(tracker, frames, startMs = 1000, stepMs = 100) {
  let lastResult = null;
  frames.forEach((lm, idx) => {
    lastResult = processExerciseFrame(tracker, lm, startMs + idx * stepMs);
  });
  return lastResult;
}

test('finger movements in front of camera do NOT trigger squat reps', () => {
  const tracker = createTrackerState('squat');
  // Simulate finger/hand landmarks (17-22) waving wildly while body is out of frame (low vis)
  for (let i = 0; i < 25; i++) {
    const lm = makeEmptyPose();
    // Hand landmarks moving
    lm[17] = { x: 0.4 + (i % 5) * 0.08, y: 0.4, visibility: 0.99 };
    lm[19] = { x: 0.5 + (i % 4) * 0.08, y: 0.35, visibility: 0.99 };
    lm[21] = { x: 0.45, y: 0.45, visibility: 0.99 };
    // Low-visibility hallucinated lower body landmarks
    lm[23] = { x: 0.5, y: 0.5, visibility: 0.35 };
    lm[25] = { x: 0.35, y: 0.55, visibility: 0.3 };
    lm[27] = { x: 0.5, y: 0.6, visibility: 0.25 };

    const res = processExerciseFrame(tracker, lm, 1000 + i * 50);
    assert.equal(res.bodyVisible, false);
    assert.ok(res.warning.length > 0);
  }
  assert.equal(tracker.reps, 0);
});

test('squat counts exactly one rep per valid STANDING->DESCENDING->BOTTOM->ASCENDING->STANDING cycle', () => {
  const tracker = createTrackerState('squat');

  const sequence = [
    ...Array(4).fill(makeSquatPose({ kneeAngleDeg: 174 })),
    ...Array(4).fill(makeSquatPose({ kneeAngleDeg: 135 })),
    ...Array(4).fill(makeSquatPose({ kneeAngleDeg: 92 })),
    ...Array(4).fill(makeSquatPose({ kneeAngleDeg: 138 })),
    ...Array(5).fill(makeSquatPose({ kneeAngleDeg: 174 })),
  ];

  const finalRes = feedFrames(tracker, sequence);
  assert.equal(finalRes.reps, 1);
  assert.equal(finalRes.state, MOVEMENT_STATES.STANDING);
  assert.ok(finalRes.averageKneeAngle !== null && finalRes.averageKneeAngle <= 105);

  // Shallow squat (130°) must NOT count
  const shallowSeq = [
    ...Array(4).fill(makeSquatPose({ kneeAngleDeg: 130 })),
    ...Array(5).fill(makeSquatPose({ kneeAngleDeg: 174 })),
  ];
  const afterShallow = feedFrames(tracker, shallowSeq);
  assert.equal(afterShallow.reps, 1);
});

test('plank tracks valid hold duration and pauses when body leaves frame or hips sag', () => {
  const tracker = createTrackerState('plank');

  const makePlankPose = (hipY = 0.5, vis = 0.92) => {
    const lm = makeEmptyPose();
    lm[11] = { x: 0.2, y: 0.5, visibility: vis };
    lm[23] = { x: 0.5, y: hipY, visibility: vis };
    lm[27] = { x: 0.8, y: 0.5, visibility: vis };
    return lm;
  };

  // Hold straight plank for 2 seconds (11 frames * 200ms = 2000ms valid elapsed)
  const validHold = Array.from({ length: 11 }, () => makePlankPose(0.5, 0.92));
  const resValid = feedFrames(tracker, validHold, 1000, 200);
  assert.equal(resValid.state, MOVEMENT_STATES.HOLDING);
  assert.equal(resValid.holdSeconds, 2);
  assert.equal(resValid.reps, 0);

  // Sagging hips (hipY drops sharply) pauses plank timer
  const sagRes = processExerciseFrame(tracker, makePlankPose(0.75, 0.92), 3400);
  assert.equal(sagRes.state, MOVEMENT_STATES.PAUSED);
  assert.ok(sagRes.warning.length > 0);
});

test('all 9 exercises are configured and pushups track elbow angle independently', () => {
  assert.equal(Object.keys(EXERCISE_CONFIGS).length, 9);
  const tracker = createTrackerState('pushups');

  const makePushupPose = (elbowAngleDeg) => {
    const lm = makeEmptyPose();
    const vis = 0.92;
    lm[11] = { x: 0.25, y: 0.5, visibility: vis };
    lm[23] = { x: 0.55, y: 0.52, visibility: vis };
    lm[27] = { x: 0.85, y: 0.54, visibility: vis };
    const rad = ((180 - elbowAngleDeg) * Math.PI) / 180;
    const dx = Math.sin(rad / 2) * 0.12;
    const dy = Math.cos(rad / 2) * 0.12;
    lm[13] = { x: 0.25 + dx, y: 0.5 + dy, visibility: vis };
    lm[15] = { x: 0.25, y: 0.5 + 2 * dy, visibility: vis };
    return lm;
  };

  const seq = [
    ...Array(4).fill(makePushupPose(170)),
    ...Array(4).fill(makePushupPose(125)),
    ...Array(4).fill(makePushupPose(85)),
    ...Array(4).fill(makePushupPose(130)),
    ...Array(5).fill(makePushupPose(170)),
  ];
  const res = feedFrames(tracker, seq);
  assert.equal(res.reps, 1);
  assert.equal(res.averageKneeAngle, null);
});

test('lunges, bicep curls, shoulder press, and jumping jacks count reps cleanly', () => {
  // Lunges
  const lungeTracker = createTrackerState('lunges');
  const lungeRes = feedFrames(lungeTracker, [
    ...Array(4).fill(makeSquatPose({ kneeAngleDeg: 172 })),
    ...Array(5).fill(makeSquatPose({ kneeAngleDeg: 132 })),
    ...Array(5).fill(makeSquatPose({ kneeAngleDeg: 95 })),
    ...Array(5).fill(makeSquatPose({ kneeAngleDeg: 132 })),
    ...Array(6).fill(makeSquatPose({ kneeAngleDeg: 172 })),
  ]);
  assert.equal(lungeRes.reps, 1);

  // Bicep Curls
  const makeArmPose = (elbowAngleDeg, wristAboveShoulder = false) => {
    const lm = makeEmptyPose();
    const vis = 0.92;
    lm[11] = { x: 0.45, y: 0.25, visibility: vis };
    lm[23] = { x: 0.45, y: 0.55, visibility: vis };
    lm[13] = { x: 0.45, y: 0.38, visibility: vis };
    const rad = (elbowAngleDeg * Math.PI) / 180;
    if (wristAboveShoulder) {
      lm[13] = { x: 0.52, y: 0.25, visibility: vis };
      lm[15] = {
        x: 0.52 - Math.cos(rad) * 0.12,
        y: 0.25 - Math.sin(rad) * 0.12,
        visibility: vis,
      };
    } else {
      lm[15] = {
        x: 0.45 + Math.sin(rad) * 0.12,
        y: 0.38 - Math.cos(rad) * 0.12,
        visibility: vis,
      };
    }
    return lm;
  };

  const curlTracker = createTrackerState('bicep_curls');
  const curlRes = feedFrames(curlTracker, [
    ...Array(4).fill(makeArmPose(168)),
    ...Array(5).fill(makeArmPose(100)),
    ...Array(6).fill(makeArmPose(40)),
    ...Array(5).fill(makeArmPose(105)),
    ...Array(6).fill(makeArmPose(168)),
  ]);
  assert.equal(curlRes.reps, 1);

  // Shoulder Press
  const pressTracker = createTrackerState('shoulder_press');
  const pressRes = feedFrames(pressTracker, [
    ...Array(4).fill(makeArmPose(85, true)),
    ...Array(5).fill(makeArmPose(130, true)),
    ...Array(6).fill(makeArmPose(170, true)),
    ...Array(5).fill(makeArmPose(125, true)),
    ...Array(6).fill(makeArmPose(85, true)),
  ]);
  assert.equal(pressRes.reps, 1);

  // Jumping Jacks
  const makeJackPose = (open) => {
    const lm = makeEmptyPose();
    const vis = 0.92;
    lm[11] = { x: 0.45, y: 0.25, visibility: vis };
    lm[12] = { x: 0.55, y: 0.25, visibility: vis };
    lm[23] = { x: 0.46, y: 0.52, visibility: vis };
    lm[24] = { x: 0.54, y: 0.52, visibility: vis };
    lm[15] = open
      ? { x: 0.42, y: 0.08, visibility: vis }
      : { x: 0.43, y: 0.48, visibility: vis };
    lm[16] = open
      ? { x: 0.58, y: 0.08, visibility: vis }
      : { x: 0.57, y: 0.48, visibility: vis };
    lm[27] = open
      ? { x: 0.34, y: 0.85, visibility: vis }
      : { x: 0.47, y: 0.85, visibility: vis };
    lm[28] = open
      ? { x: 0.66, y: 0.85, visibility: vis }
      : { x: 0.53, y: 0.85, visibility: vis };
    return lm;
  };

  const jackTracker = createTrackerState('jumping_jacks');
  const jackRes = feedFrames(jackTracker, [
    ...Array(4).fill(makeJackPose(false)),
    ...Array(5).fill(makeJackPose(true)),
    ...Array(5).fill(makeJackPose(false)),
  ]);
  assert.equal(jackRes.reps, 1);
});

test('calculateAngle returns expected 90 degree right angle', () => {
  const angle = calculateAngle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 });
  assert.equal(Math.round(angle), 90);
});
