'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { sanitizeInput } = require('../miniprogram/utils/input');

test('sanitizeInput：重量只保留数字与一个小数点，最多 4 位整数、2 位小数', function () {
  assert.equal(sanitizeInput('kg', '60'), '60');
  assert.equal(sanitizeInput('kg', ' 60.5 '), '60.5');
  assert.equal(sanitizeInput('kg', '60.567'), '60.56');
  assert.equal(sanitizeInput('kg', '60..5'), '60.5');
  assert.equal(sanitizeInput('kg', '60.5.6'), '60.56');
  assert.equal(sanitizeInput('kg', '60kg'), '60');
  assert.equal(sanitizeInput('kg', '12345'), '1234');
  assert.equal(sanitizeInput('kg', 'abc'), '');
  assert.equal(sanitizeInput('kg', '7a0..555'), '70.55');
  assert.equal(sanitizeInput('kg', null), '');
  assert.equal(sanitizeInput('kg', undefined), '');
});

test('sanitizeInput：次数只保留数字并限制 3 位；未知字段返回空串', function () {
  assert.equal(sanitizeInput('reps', '10'), '10');
  assert.equal(sanitizeInput('reps', '1a0'), '10');
  assert.equal(sanitizeInput('reps', '1x2y345'), '123');
  assert.equal(sanitizeInput('reps', '-5'), '5');
  assert.equal(sanitizeInput('reps', 'abc'), '');
  assert.equal(sanitizeInput('reps', null), '');
  assert.equal(sanitizeInput('other', '9'), '');
  assert.equal(sanitizeInput('', '9'), '');
});
