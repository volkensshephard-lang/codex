'use strict';

// 针对 Muse 第二阶段走查（docs/review.md）中 P1/P2 的界面层回归断言：防止类名写了样式却没定义

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('P1-1：当前计划卡 plan-card-sel 在 WXML 中使用且 WXSS 定义了荧光绿描边', function () {
  const wxml = read('miniprogram/pages/plan/plan.wxml');
  const wxss = read('miniprogram/pages/plan/plan.wxss');
  assert.match(wxml, /plan-card-sel/);
  assert.match(wxss, /\.plan-card-sel\s*\{[^}]*#9BE816/);
});

test('P2-1：记录页输入框具备聚焦/失焦绑定与 2rpx 荧光绿描边样式', function () {
  const wxml = read('miniprogram/pages/record/record.wxml');
  const wxss = read('miniprogram/pages/record/record.wxss');
  assert.match(wxml, /set-input-focus/);
  assert.match(wxml, /bindfocus="onSetFocus"/);
  assert.match(wxml, /bindblur="onSetBlur"/);
  assert.match(wxml, /set\.kgKey/);
  assert.match(wxml, /set\.repsKey/);
  assert.match(wxss, /\.set-input-focus\s*\{[^}]*border:\s*2rpx solid #9BE816/);
});

test('P2-1：历史详情编辑输入框同样具备聚焦描边', function () {
  const wxml = read('miniprogram/pages/history-detail/history-detail.wxml');
  const wxss = read('miniprogram/pages/history-detail/history-detail.wxss');
  assert.match(wxml, /edit-input-focus/);
  assert.match(wxml, /bindfocus="onEditFocus"/);
  assert.match(wxml, /bindblur="onEditBlur"/);
  assert.match(wxss, /\.edit-input-focus\s*\{[^}]*border:\s*2rpx solid #9BE816/);
});

test('P2-2：平板支撑目标文案标明次数一列填秒数，且组数解析仍为 3 组', function () {
  const plans = require('../miniprogram/utils/plans');
  const draftUtil = require('../miniprogram/utils/draft');
  const plan = plans.findPlan('p4');
  const plank = plan.exercises.find(function (e) { return e.name === '平板支撑'; });
  assert.ok(plank);
  assert.match(plank.target, /次数填秒数/);
  assert.match(plank.tip, /秒数/);
  assert.equal(draftUtil.parseTargetSets(plank.target), 3);
});

test('P2-3：统计页返回 200 条记录上限时展示提示文案', function () {
  const wxml = read('miniprogram/pages/stats/stats.wxml');
  const js = read('miniprogram/pages/stats/stats.js');
  assert.match(wxml, /historyLimited/);
  assert.match(wxml, /仅显示最近 200 条/);
  assert.match(js, /history\.length >= 200/);
});
