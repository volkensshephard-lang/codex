'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { dateStr, parseDate, addDays, diffDays, hourOf } = require('../cloudfunctions/challengeService/lib/date');
const format = require('../miniprogram/utils/format');

test('dateStr：UTC+8 零点切分（15:59:59Z 属于当天，16:00:00Z 进入次日）', function () {
  assert.equal(dateStr(Date.parse('2026-12-29T15:59:59Z')), '2026-12-29');
  assert.equal(dateStr(Date.parse('2026-12-29T16:00:00Z')), '2026-12-30');
  assert.equal(dateStr(Date.parse('2026-12-30T15:59:59Z')), '2026-12-30');
  assert.equal(dateStr(Date.parse('2026-12-30T16:00:00Z')), '2026-12-31');
  assert.equal(dateStr(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
});

test('addDays / diffDays：跨月、跨年与非法输入', function () {
  assert.equal(addDays('2026-12-30', 6), '2027-01-05');
  assert.equal(addDays('2026-12-30', -1), '2026-12-29');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('bad', 1), '');
  assert.equal(diffDays('2026-12-30', '2027-01-05'), 6);
  assert.equal(diffDays('2027-01-05', '2026-12-30'), -6);
  assert.equal(diffDays('2026-12-30', '2026-12-30'), 0);
  assert.ok(Number.isNaN(diffDays('', '2026-12-30')));
  assert.equal(parseDate('2026-12-30'), Date.UTC(2026, 11, 30));
  assert.ok(Number.isNaN(parseDate('2026/12/30')));
});

test('hourOf：按 UTC+8 取小时（18:00 / 21:00 判断基础）', function () {
  assert.equal(hourOf(Date.parse('2026-12-30T10:00:00Z')), 18);
  assert.equal(hourOf(Date.parse('2026-12-30T13:00:00Z')), 21);
  assert.equal(hourOf(Date.parse('2026-12-30T15:59:59Z')), 23);
  assert.equal(hourOf(Date.parse('2026-12-30T16:00:00Z')), 0);
});

test('format：日期与时间显示（UTC+8）', function () {
  assert.equal(format.formatDateTime(Date.parse('2026-12-30T10:05:00Z')), '2026-12-30 18:05');
  assert.equal(format.formatDateTime(Date.parse('2026-12-30T16:05:00Z')), '2026-12-31 00:05');
  assert.equal(format.formatDateTime(''), '');
  assert.equal(format.formatDateCN('2026-12-30'), '12月30日');
  assert.equal(format.formatDateCN('2027-01-05'), '1月5日');
  assert.equal(format.formatDateCN('bad'), '');
  assert.equal(format.dayStateLabel('done'), '已打卡');
  assert.equal(format.dayStateLabel('makeup'), '已补卡');
  assert.equal(format.dayStateLabel('today'), '今天');
  assert.equal(format.dayStateLabel('missed'), '未完成');
  assert.equal(format.dayStateLabel('upcoming'), '未开始');
  assert.equal(format.resultTitle('completed'), '挑战达成');
  assert.equal(format.resultTitle('expired'), '挑战未完成');
  assert.equal(format.resultTitle('active'), '挑战进行中');
});
