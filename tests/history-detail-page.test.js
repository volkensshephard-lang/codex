'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const api = require('../miniprogram/utils/api');

const DETAIL_PAGE = path.resolve(__dirname, '../miniprogram/pages/history-detail/history-detail.js');

function sampleWorkout() {
  return {
    id: 'w_openidA_client_1',
    clientId: 'client_1',
    planId: 'p1',
    planName: '增肌入门 · 三分化',
    startedAt: new Date(2026, 0, 14, 9, 30, 0).getTime(),
    endedAt: new Date(2026, 0, 14, 10, 15, 0).getTime(),
    durationMin: 45,
    doneSets: 2,
    setCount: 3,
    volume: 1080,
    exercises: [
      {
        name: '杠铃深蹲',
        target: '4 组 × 8–12 次',
        tip: '双脚与肩同宽',
        sets: [
          { kg: 60, reps: 10, done: true },
          { kg: 60, reps: 8, done: true },
          { kg: 80, reps: 5, done: false }
        ]
      }
    ]
  };
}

function createDetail(config) {
  const cfg = config || {};
  const mock = harness.createWxMock();
  harness.installGlobals(mock.wx);
  global.getCurrentPages = function () {
    return cfg.pages || [{}, {}];
  };
  api.getWorkout = cfg.getWorkout || function () {
    return Promise.resolve({ data: { workout: sampleWorkout() }, error: null });
  };
  api.updateWorkout = cfg.updateWorkout || function () {
    return Promise.resolve({ data: { workout: sampleWorkout() }, error: null });
  };
  api.deleteWorkout = cfg.deleteWorkout || function () {
    return Promise.resolve({ data: { id: 'w_openidA_client_1' }, error: null });
  };
  const def = harness.loadPageDefinition(DETAIL_PAGE);
  const page = harness.createPageInstance(def);
  page.onLoad({ id: cfg.id === undefined ? 'w_openidA_client_1' : cfg.id });
  return { page: page, mock: mock };
}

test('历史详情：加载成功展示只读动作组与训练量', async function () {
  const ctx = createDetail();
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.equal(d.workout.planName, '增肌入门 · 三分化');
  assert.equal(d.workout.dateText, '2026年1月14日 09:30');
  assert.equal(d.workout.metaText, '2 组 · 45 分钟');
  assert.equal(d.workout.volumeText, '1,080 kg');
  assert.equal(d.workout.exercises.length, 1);
  assert.equal(d.workout.exercises[0].sets[0].line, '60 kg × 10 次');
  assert.equal(d.workout.exercises[0].sets[2].line, '80 kg × 5 次');
  assert.match(d.deleteBody, /2026年1月14日 09:30/);
  assert.match(d.deleteBody, /1,080 kg/);
  assert.match(d.deleteBody, /不可恢复/);
});

test('历史详情：缺少 id 显示缺失态；NOT_FOUND 显示缺失态；网络错误可重试', async function () {
  const noId = createDetail({ id: '' });
  noId.page.onShow();
  await harness.flushPromises();
  assert.equal(noId.page.data.status, 'missing');

  const missing = createDetail({
    getWorkout: function () {
      return Promise.resolve({ data: null, error: { code: 'NOT_FOUND', message: '训练记录不存在或已删除' } });
    }
  });
  missing.page.onShow();
  await harness.flushPromises();
  assert.equal(missing.page.data.status, 'missing');

  let fail = true;
  const flaky = createDetail({
    getWorkout: function () {
      if (fail) return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
      return Promise.resolve({ data: { workout: sampleWorkout() }, error: null });
    }
  });
  flaky.page.onShow();
  await harness.flushPromises();
  assert.equal(flaky.page.data.status, 'error');
  fail = false;
  flaky.page.onRetry();
  await harness.flushPromises();
  assert.equal(flaky.page.data.status, 'ready');
});

test('历史详情：编辑保存提交数值载荷并刷新展示', async function () {
  const calls = [];
  const updatedWorkout = sampleWorkout();
  updatedWorkout.exercises[0].sets[0] = { kg: 70, reps: 8, done: true };
  updatedWorkout.exercises[0].sets[1] = { kg: 70, reps: 6, done: true };
  updatedWorkout.doneSets = 2;
  updatedWorkout.setCount = 2;
  updatedWorkout.volume = 980;

  const ctx = createDetail({
    updateWorkout: function (id, exercises) {
      calls.push({ id: id, exercises: harness.clone(exercises) });
      return Promise.resolve({ data: { workout: updatedWorkout }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onStartEdit();
  assert.equal(ctx.page.data.editing, true);
  assert.equal(ctx.page.data.editExercises[0].sets[0].kg, '60');

  const editEvent = function (ei, si, field, value) {
    return { currentTarget: { dataset: { ei: ei, si: si, field: field } }, detail: { value: value } };
  };
  ctx.page.onEditInput(editEvent(0, 0, 'kg', '70'));
  ctx.page.onEditInput(editEvent(0, 0, 'reps', '8'));
  ctx.page.onEditInput(editEvent(0, 1, 'kg', '70'));
  ctx.page.onEditInput(editEvent(0, 1, 'reps', '6'));

  // 取消编辑不提交
  ctx.page.onCancelEdit();
  assert.equal(ctx.page.data.editing, false);
  assert.equal(calls.length, 0);

  // 重新进入编辑并保存
  ctx.page.onStartEdit();
  ctx.page.onEditInput(editEvent(0, 0, 'kg', '70'));
  ctx.page.onEditInput(editEvent(0, 0, 'reps', '8'));
  ctx.page.onSaveEdit();
  await harness.flushPromises();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, 'w_openidA_client_1');
  const firstSet = calls[0].exercises[0].sets[0];
  assert.deepEqual(firstSet, { kg: 70, reps: 8, done: true });
  assert.deepEqual(calls[0].exercises[0].sets[1], { kg: 60, reps: 8, done: true });
  assert.equal(ctx.mock.calls.toasts.pop(), '已修改，统计已更新');
  assert.equal(ctx.page.data.editing, false);
  assert.equal(ctx.page.data.workout.volumeText, '980 kg');
  assert.equal(ctx.page.data.workout.exercises[0].sets[0].line, '70 kg × 8 次');
});

test('历史详情：编辑保存失败保留编辑态并提示', async function () {
  const ctx = createDetail({
    updateWorkout: function () {
      return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常，请检查网络后重试' } });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onStartEdit();
  ctx.page.onSaveEdit();
  await harness.flushPromises();

  assert.equal(ctx.page.data.editing, true);
  assert.equal(ctx.page.data.saving, false);
  assert.match(ctx.mock.calls.toasts.pop(), /网络异常/);
});

test('历史详情：删除需确认，确认后删除并返回上一页', async function () {
  const deleted = [];
  const ctx = createDetail({
    deleteWorkout: function (id) {
      deleted.push(id);
      return Promise.resolve({ data: { id: id }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onAskDelete();
  assert.equal(ctx.page.data.showDelete, true);
  ctx.page.onCancelDelete();
  assert.equal(ctx.page.data.showDelete, false);
  assert.equal(deleted.length, 0);

  ctx.page.onAskDelete();
  ctx.page.onConfirmDelete();
  await harness.flushPromises();
  assert.equal(ctx.page.data.showDelete, false);
  assert.deepEqual(deleted, ['w_openidA_client_1']);
  assert.equal(ctx.mock.calls.toasts.pop(), '已删除，统计已更新');

  await new Promise(function (resolve) { setTimeout(resolve, 450); });
  assert.equal(ctx.mock.calls.navigateBack, 1);
});

test('历史详情：作为首个页面打开时删除后回到统计页', async function () {
  const ctx = createDetail({
    pages: [{}],
    deleteWorkout: function () {
      return Promise.resolve({ data: { id: 'w_openidA_client_1' }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onAskDelete();
  ctx.page.onConfirmDelete();
  await harness.flushPromises();
  await new Promise(function (resolve) { setTimeout(resolve, 450); });
  assert.equal(ctx.mock.calls.navigateBack, 0);
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/stats/stats']);
});

test('历史详情编辑：输入即时清洗（与记录页同一规则）并维护聚焦态', async function () {
  const ctx = createDetail();
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onStartEdit();

  const editEvent = function (ei, si, field, value) {
    return { currentTarget: { dataset: { ei: ei, si: si, field: field } }, detail: { value: value } };
  };
  // 非法字符即时剔除、小数点与位数受限
  assert.equal(ctx.page.onEditInput(editEvent(0, 0, 'kg', '7a0..555')), '70.55');
  assert.equal(ctx.page.onEditInput(editEvent(0, 0, 'reps', '1x2y345')), '123');
  assert.equal(ctx.page.onEditInput(editEvent(0, 0, 'reps', '8')), '8');
  assert.equal(ctx.page.onEditInput(editEvent(0, 0, 'other', '9')), '');
  assert.equal(ctx.page.data.editExercises[0].sets[0].kg, '70.55');
  assert.equal(ctx.page.data.editExercises[0].sets[0].reps, '8');

  // 保存时按数值提交
  const calls = [];
  api.updateWorkout = function (id, exercises) {
    calls.push({ id: id, exercises: harness.clone(exercises) });
    return Promise.resolve({ data: { workout: sampleWorkout() }, error: null });
  };
  ctx.page.onSaveEdit();
  await harness.flushPromises();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].exercises[0].sets[0], { kg: 70.55, reps: 8, done: true });

  // 聚焦态：editExercises 带唯一键，focus/blur 切换焦点键
  ctx.page.onStartEdit();
  assert.equal(ctx.page.data.editExercises[0].sets[0].kgKey, 'e0s0kg');
  assert.equal(ctx.page.data.editExercises[0].sets[0].repsKey, 'e0s0reps');
  ctx.page.onEditFocus({ currentTarget: { dataset: { fkey: 'e0s0kg' } } });
  assert.equal(ctx.page.data.focusKey, 'e0s0kg');
  ctx.page.onEditFocus({ currentTarget: { dataset: { fkey: 'e0s1reps' } } });
  assert.equal(ctx.page.data.focusKey, 'e0s1reps');
  ctx.page.onEditBlur();
  assert.equal(ctx.page.data.focusKey, '');
  ctx.page.onEditFocus({ currentTarget: { dataset: {} } });
  assert.equal(ctx.page.data.focusKey, '');
  ctx.page.onCancelEdit();
  assert.equal(ctx.page.data.focusKey, '');
});
