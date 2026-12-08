import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVoiceCommand, stripMarkdownForSpeech } from '../src/utils/voiceUtils.js';

test('stripMarkdownForSpeech removes markdown syntax, tables, and code blocks cleanly', () => {
  const input = [
    '### Daily Protein Guide',
    'Focus on **whole foods** like *paneer* and `moong dal`.',
    '- Eat **2 eggs** for breakfast',
    '| Food | Protein |',
    '| --- | --- |',
    '| Eggs | 12g |',
    '```js\nconsole.log("hidden code");\n```',
    'Read more at [ArogyaMitra Guide](https://example.com).',
  ].join('\n');

  const spoken = stripMarkdownForSpeech(input);
  assert.ok(!spoken.includes('###'));
  assert.ok(!spoken.includes('**'));
  assert.ok(!spoken.includes('`'));
  assert.ok(!spoken.includes('console.log'));
  assert.ok(!spoken.includes('https://example.com'));
  assert.ok(spoken.includes('Daily Protein Guide'));
  assert.ok(spoken.includes('moong dal'));
  assert.ok(spoken.includes('ArogyaMitra Guide'));
});

test('parseVoiceCommand matches supported navigation & action commands and rejects unknown ones', () => {
  assert.equal(parseVoiceCommand('open dashboard').path, '/dashboard');
  assert.equal(parseVoiceCommand('Open workout tracker').path, '/workouts');
  assert.equal(parseVoiceCommand('Open nutrition tracker').path, '/nutrition');
  assert.equal(parseVoiceCommand('open meal planner').path, '/diet-plans');
  assert.equal(parseVoiceCommand('open ai mentor').path, '/chat');

  const waterCmd = parseVoiceCommand('log water');
  assert.equal(waterCmd.type, 'LOG_WATER');
  assert.equal(waterCmd.requiresConfirmation, true);

  const workoutCmd = parseVoiceCommand('start workout');
  assert.equal(workoutCmd.type, 'START_WORKOUT');
  assert.equal(workoutCmd.requiresConfirmation, true);

  const stopCmd = parseVoiceCommand('stop voice interaction');
  assert.equal(stopCmd.type, 'STOP_VOICE');
  assert.equal(stopCmd.requiresConfirmation, false);

  assert.equal(parseVoiceCommand('order pizza with extra cheese'), null);
});
