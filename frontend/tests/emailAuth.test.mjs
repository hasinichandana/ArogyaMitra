import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateEmailFormat,
  validatePasswordPolicy,
} from '../src/utils/authValidation.js';

test('validateEmailFormat validates required and well-formed email addresses', () => {
  assert.notEqual(validateEmailFormat(''), '');
  assert.notEqual(validateEmailFormat('invalid-email'), '');
  assert.equal(validateEmailFormat('athlete@arogyamitra.in'), '');
});

test('validatePasswordPolicy enforces minimum length and letter+number complexity', () => {
  assert.notEqual(validatePasswordPolicy('short1'), '');
  assert.notEqual(validatePasswordPolicy('onlyletters'), '');
  assert.notEqual(validatePasswordPolicy('12345678'), '');
  assert.equal(validatePasswordPolicy('StrongPass123'), '');
});
