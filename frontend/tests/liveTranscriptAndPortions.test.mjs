import assert from 'node:assert/strict';
import test from 'node:test';
import { combineLiveTranscript } from '../src/hooks/useVoiceRecorder.js';
import {
  DEFAULT_EXERCISE_IMAGE,
  DEFAULT_FOOD_IMAGE,
  getExerciseImageUrl,
  getFoodImageUrl,
  scaleFoodPortion,
} from '../src/utils/imageMapper.js';

test('combineLiveTranscript progressively accumulates interim and final phrases without duplicating overlap', () => {
  assert.equal(combineLiveTranscript('', 'I ate'), 'I ate');
  assert.equal(combineLiveTranscript('', 'I ate two apples'), 'I ate two apples');
  assert.equal(
    combineLiveTranscript('I ate two apples', 'two apples and one banana'),
    'I ate two apples and one banana'
  );
  assert.equal(
    combineLiveTranscript('I ate two apples and one banana', 'for breakfast'),
    'I ate two apples and one banana for breakfast'
  );
  assert.equal(combineLiveTranscript('I ate two apples', ''), 'I ate two apples');
});

test('scaleFoodPortion computes human-readable portions without float multiplier drift', () => {
  const apple = {
    name: 'Apple',
    calories: 95,
    protein: 0.5,
    carbohydrates: 25,
    fats: 0.3,
    fiber: 4.4,
    serving_grams: 182,
    base_serving_amount: 1,
    base_unit: 'piece',
    serving_options: [
      { unit: 'piece', label: 'piece (~182g)', grams: 182 },
      { unit: 'g', label: 'g (grams)', grams: 1 },
    ],
  };

  const oneApple = scaleFoodPortion(apple, 1, 'piece');
  assert.equal(oneApple.quantity, 1);
  assert.equal(oneApple.unit, 'piece');
  assert.equal(oneApple.estimatedGrams, 182);
  assert.equal(oneApple.calories, 95);

  const twoApples = scaleFoodPortion(apple, 2, 'piece');
  assert.equal(twoApples.quantity, 2);
  assert.equal(twoApples.estimatedGrams, 364);
  assert.equal(twoApples.calories, 190);

  const halfApple = scaleFoodPortion(apple, 0.5, 'piece');
  assert.equal(halfApple.quantity, 0.5);
  assert.equal(halfApple.estimatedGrams, 91);
  assert.equal(halfApple.calories, 47.5);

  const grams150 = scaleFoodPortion(apple, 150, 'g');
  assert.equal(grams150.quantity, 150);
  assert.equal(grams150.unit, 'g');
  assert.equal(grams150.estimatedGrams, 150);
  assert.ok(grams150.calories > 75 && grams150.calories < 82);

  const milk = {
    name: 'Toned Milk',
    calories: 120,
    protein: 6,
    carbohydrates: 10,
    fats: 6,
    fiber: 0,
    serving_grams: 200,
    base_serving_amount: 200,
    base_unit: 'ml',
    serving_options: [
      { unit: 'ml', label: 'ml (milliliters)', grams: 1 },
      { unit: 'cup', label: 'cup (200ml)', grams: 200 },
    ],
  };
  const milk200 = scaleFoodPortion(milk, 200, 'ml');
  assert.equal(milk200.quantity, 200);
  assert.equal(milk200.unit, 'ml');
  assert.equal(milk200.calories, 120);
  assert.equal(milk200.protein, 6);
});

test('getFoodImageUrl and getExerciseImageUrl resolve verified WebP photos and null for unmapped items', () => {
  assert.equal(getFoodImageUrl('Apple (Medium)', 'Fruits'), '/images/foods/apple.webp');
  assert.equal(getFoodImageUrl('Steamed Idli', 'South Indian'), '/images/foods/idli.webp');
  assert.equal(getFoodImageUrl('Masala Dosa with Sambar', 'South Indian'), '/images/foods/dosa.webp');
  assert.equal(getFoodImageUrl('Unrecognized Mystery Dish', ''), DEFAULT_FOOD_IMAGE);
  assert.equal(getFoodImageUrl('Custom', '', '/images/foods/paneer.webp'), '/images/foods/paneer.webp');

  assert.equal(getExerciseImageUrl('Bodyweight Squat', 'Legs'), '/images/exercises/squat.webp');
  assert.equal(getExerciseImageUrl('Standard Push-Up', 'Chest'), '/images/exercises/pushup.webp');
  assert.equal(getExerciseImageUrl('Dumbbell Bicep Curl', 'Biceps'), '/images/exercises/bicep_curl.webp');
  assert.equal(getExerciseImageUrl('Surya Namaskar (Sun Salutation)', 'Yoga'), '/images/exercises/surya_namaskar.webp');
  assert.equal(getExerciseImageUrl('Sumo Squat', 'Glutes'), '/images/exercises/sumo_squat.webp');
  assert.equal(getExerciseImageUrl('Seated Russian Twist', 'Abs'), '/images/exercises/russian_twist.webp');
  assert.equal(getExerciseImageUrl('Mystery Exercise', ''), DEFAULT_EXERCISE_IMAGE);
});
