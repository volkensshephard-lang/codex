'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const draftUtil = require('../miniprogram/utils/draft');
const plans = require('../miniprogram/utils/plans');
const { createWxMock, installGlobals } = require('./helpers/page-harness');

const STORAGE_KEY = 'training_draft_v1';

function setup(initialStorage) {
  const mock = createWxMock(initialStorage);
  installGlobals(mock.wx);
  return mock;
}

test('parseTargetSets：解析「N 组」，越界或无法解析时默认 3 组', function () {
  assert.equal(draftUtil.parseTargetSets('4 组 × 8–12 次'), 4);
  assert.equal(draftUtil.parseTargetSets('3 组 × 15 次'), 3);
  assert.equal(draftUtil.parseTargetSets('10 组'), 10);
  assert.equal(draftUtil.parseTargetSets('1 组 × 5 次'), 1);
  assert.equal(draftUtil.parseTargetSets('5组'), 5);
  assert.equal(draftUtil.parseTargetSets('0 组'), 3);
  assert.equal(draftUtil.parseTargetSets('11 组'), 3);
  assert.equal(draftUtil.parseTargetSets('每组 4 组'), 3);
  assert.equal(draftUtil.parseTargetSets('力竭前 2 次'), 3);
  assert.equal(draftUtil.parseTargetSets(''), 3);
  assert.equal(draftUtil.parseTargetSets(null), 3);
  assert.equal(draftUtil.parseTargetSets(undefined), 3);
});

test('newClientId：满足服务端校验格式且基本不重复', function () {
  const seen = {};
  for (let i = 0; i < 200; i += 1) {
    const id = draftUtil.newClientId();
    assert.match(id, /^[A-Za-z0-9_-]{8,64}$/);
    assert.equal(id[0], 'c');
    assert.equal(seen[id], undefined, '出现重复 clientId: ' + id);
    seen[id] = true;
  }
});

test('createDraft：按计划动作与目标组数生成空白草稿', function () {
  setup();
  const plan = plans.findPlan('p1');
  const before = Date.now();
  const draft = draftUtil.createDraft(plan);
  const after = Date.now();

  assert.match(draft.clientId, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(draft.planId, 'p1');
  assert.equal(draft.planName, '增肌入门 · 三分化');
  assert.ok(draft.startedAt >= before && draft.startedAt <= after);
  assert.equal(draft.exercises.length, 4);
  assert.deepEqual(draft.exercises.map(function (e) { return e.sets.length; }), [4, 4, 3, 3]);
  draft.exercises.forEach(function (ex, i) {
    assert.equal(ex.name, plan.exercises[i].name);
    assert.equal(ex.target, plan.exercises[i].target);
    assert.equal(ex.tip, plans.findPlan('p1').exercises[i].tip);
    assert.equal(ex.bodyweight, false);
    ex.sets.forEach(function (s) {
      assert.deepEqual(s, { kg: '', reps: '', done: false });
    });
  });
});

test('createDraft：自重动作预填重量 0 并标记 bodyweight', function () {
  setup();
  const plan = plans.findPlan('p4');
  const draft = draftUtil.createDraft(plan);
  assert.equal(draft.exercises.length, 3);
  draft.exercises.forEach(function (ex) {
    assert.equal(ex.bodyweight, true);
    assert.equal(ex.sets.length, 3);
    ex.sets.forEach(function (s) {
      assert.deepEqual(s, { kg: '0', reps: '', done: false });
    });
  });
  // 非自重动作（壶铃摆动）不预填
  const p3 = draftUtil.createDraft(plans.findPlan('p3'));
  assert.deepEqual(p3.exercises.map(function (ex) { return ex.bodyweight; }), [false, true, false]);
  assert.equal(p3.exercises[0].sets[0].kg, '');
  assert.equal(p3.exercises[1].sets[0].kg, '0');
  assert.equal(p3.exercises[2].sets[0].kg, '');
});

test('getDraft / saveDraft / clearDraft：读写、清除与损坏数据兜底', function () {
  const mock = setup();
  assert.equal(draftUtil.getDraft(), null);

  const draft = draftUtil.createDraft(plans.findPlan('p1'));
  draft.exercises[0].sets[0] = { kg: '60', reps: '10', done: true };
  assert.equal(draftUtil.saveDraft(draft), true);
  assert.deepEqual(draftUtil.getDraft(), draft);
  assert.deepEqual(mock.storage[STORAGE_KEY], draft);

  // 多次读取得到独立副本（模拟重新打开小程序后从本地存储恢复）
  const restored = draftUtil.getDraft();
  restored.exercises[0].sets[0].done = false;
  assert.equal(draftUtil.getDraft().exercises[0].sets[0].done, true);

  assert.equal(draftUtil.clearDraft(), true);
  assert.equal(draftUtil.getDraft(), null);
  assert.equal(Object.prototype.hasOwnProperty.call(mock.storage, STORAGE_KEY), false);

  // 损坏或字段不全的草稿按无草稿处理
  mock.storage[STORAGE_KEY] = { planId: 'p1' };
  assert.equal(draftUtil.getDraft(), null);
  mock.storage[STORAGE_KEY] = { clientId: 'c_12345678' };
  assert.equal(draftUtil.getDraft(), null);
  mock.storage[STORAGE_KEY] = 'not-an-object';
  assert.equal(draftUtil.getDraft(), null);
  mock.storage[STORAGE_KEY] = null;
  assert.equal(draftUtil.getDraft(), null);

  // 存储异常时不抛出
  mock.wx.getStorageSync = function () { throw new Error('storage broken'); };
  mock.wx.setStorageSync = function () { throw new Error('quota exceeded'); };
  mock.wx.removeStorageSync = function () { throw new Error('storage broken'); };
  assert.equal(draftUtil.getDraft(), null);
  assert.equal(draftUtil.saveDraft(draft), false);
  assert.equal(draftUtil.clearDraft(), false);
});
