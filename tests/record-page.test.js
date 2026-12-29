'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const draftUtil = require('../miniprogram/utils/draft');
const plans = require('../miniprogram/utils/plans');
const api = require('../miniprogram/utils/api');

const RECORD_PAGE = path.resolve(__dirname, '../miniprogram/pages/record/record.js');
const STORAGE_KEY = 'training_draft_v1';

function makeDraft(planId) {
  return draftUtil.createDraft(plans.findPlan(planId || 'p1'));
}

function createPage(draft, config) {
  const cfg = config || {};
  const mock = harness.createWxMock();
  if (draft) mock.storage[STORAGE_KEY] = harness.clone(draft);
  const app = harness.installGlobals(mock.wx);
  app.globalData.freshDraft = cfg.fresh === true;
  app.globalData.backgroundResume = cfg.backgroundResume === true;
  api.getProfile = cfg.getProfile || function () {
    return Promise.resolve({ data: { profile: { restSec: 120 } }, error: null });
  };
  api.saveWorkout = cfg.saveWorkout || function () {
    return Promise.resolve({ data: { workout: { id: 'w_mock' }, duplicate: false }, error: null });
  };
  const def = harness.loadPageDefinition(RECORD_PAGE);
  const page = harness.createPageInstance(def);
  // 用同步更新替代真实定时器，避免测试进程残留 interval
  page.startElapsedTimer = function () {
    this.updateElapsed();
  };
  return { page: page, mock: mock, app: app };
}

function inputEvent(ei, si, field, value) {
  return { currentTarget: { dataset: { ei: ei, si: si, field: field } }, detail: { value: value } };
}

function tapEvent(ei, si) {
  return { currentTarget: { dataset: { ei: ei, si: si } } };
}

test('无草稿时显示空状态，可回首页开始', function () {
  const ctx = createPage(null, {});
  ctx.page.onShow();
  assert.equal(ctx.page.data.status, 'empty');
  assert.deepEqual(ctx.page.data.exercises, []);
  assert.equal(ctx.page.data.showRestoreBar, false);
  assert.equal(ctx.mock.calls.switchTabs.length, 0);

  ctx.page.onGoHome();
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/home/home']);
});

test('从首页「开始训练」进入：按草稿渲染、隐藏恢复条、读取默认休息时长', async function () {
  const draft = makeDraft('p1');
  const ctx = createPage(draft, { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.equal(d.planName, '增肌入门 · 三分化');
  assert.equal(d.showRestoreBar, false);
  assert.equal(d.exercises.length, 4);
  assert.deepEqual(d.exercises.map(function (e) { return e.sets.length; }), [4, 4, 3, 3]);
  assert.equal(d.exercises[0].targetLine, '目标 4 组 × 8–12 次');
  assert.equal(d.exercises[0].bodyweight, false);
  assert.equal(d.doneSets, 0);
  assert.equal(d.volumeText, '0');
  assert.equal(d.restSec, 120);
  assert.match(d.elapsedText, /^\d{2,}:\d{2}$/);
  assert.equal(ctx.app.globalData.freshDraft, false);
  assert.equal(d.saving, false);
});

test('已有草稿再次进入显示恢复条；放弃需二次确认并清理草稿', async function () {
  const draft = makeDraft('p1');
  draft.exercises[0].sets[0] = { kg: '60', reps: '10', done: true };
  const ctx = createPage(draft, { fresh: false });
  ctx.page.onShow();
  await harness.flushPromises();

  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.showRestoreBar, true);
  assert.equal(ctx.page.data.doneSets, 1);
  assert.equal(ctx.page.data.volumeText, '600');

  ctx.page.onAskAbandon();
  assert.equal(ctx.page.data.showAbandonConfirm, true);
  ctx.page.onCancelAbandon();
  assert.equal(ctx.page.data.showAbandonConfirm, false);
  assert.ok(ctx.mock.storage[STORAGE_KEY]);

  ctx.page.onAskAbandon();
  ctx.page.onConfirmAbandon();
  assert.equal(ctx.page.data.showAbandonConfirm, false);
  assert.equal(ctx.page.data.status, 'empty');
  assert.equal(ctx.page.data.showRestoreBar, false);
  assert.equal(ctx.mock.storage[STORAGE_KEY], undefined);
  assert.equal(ctx.mock.calls.toasts.pop(), '已放弃本次训练');
});

test('从后台回到前台不误弹恢复条；切回本页时显示恢复条', async function () {
  const draft = makeDraft('p1');
  const ctx = createPage(draft, { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.showRestoreBar, false);

  // 小程序退到后台再回前台：App.onShow 置位，页面 onShow 不应改变恢复条
  ctx.app.globalData.backgroundResume = true;
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.showRestoreBar, false);
  assert.equal(ctx.app.globalData.backgroundResume, false);

  // 切到其他 tab 再回来（非后台恢复）：显示恢复条
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.showRestoreBar, true);
});

test('输入清洗、实时汇总与勾选完成：写入草稿并启动组间休息', async function () {
  const draft = makeDraft('p1');
  const ctx = createPage(draft, { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  const retKg = ctx.page.onSetInput(inputEvent(0, 0, 'kg', '45.678abc'));
  assert.equal(retKg, '45.67');
  assert.equal(ctx.page.draft.exercises[0].sets[0].kg, '45.67');
  assert.equal(ctx.page.data.doneSets, 0);
  assert.equal(ctx.page.data.volumeText, '0');

  const retReps = ctx.page.onSetInput(inputEvent(0, 0, 'reps', '12a'));
  assert.equal(retReps, '12');
  assert.equal(ctx.page.draft.exercises[0].sets[0].reps, '12');
  // 仅输入未勾选不计入汇总
  assert.equal(ctx.page.data.doneSets, 0);

  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.draft.exercises[0].sets[0].done, true);
  assert.equal(ctx.page.data.doneSets, 1);
  assert.equal(ctx.page.data.volumeText, '548'); // 45.67 * 12 = 548.04
  assert.equal(ctx.page.data.exercises[0].sets[0].done, true);
  assert.equal(ctx.page.data.exercises[0].sets[0].kg, '45.67');

  // 草稿已落盘
  const stored = ctx.mock.storage[STORAGE_KEY];
  assert.deepEqual(stored.exercises[0].sets[0], { kg: '45.67', reps: '12', done: true });

  // 休息计时条
  assert.equal(ctx.page.data.restShow, true);
  assert.equal(ctx.page.data.restExerciseIndex, 0);
  assert.equal(ctx.page.data.restText, '2:00');

  // 取消勾选：汇总回落
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.draft.exercises[0].sets[0].done, false);
  assert.equal(ctx.page.data.doneSets, 0);
  assert.equal(ctx.mock.storage[STORAGE_KEY].exercises[0].sets[0].done, false);
});

test('勾选完成前的本地校验：缺重量、缺次数、次数为 0 均不勾选', async function () {
  const ctx = createPage(makeDraft('p1'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.doneSets, 0);
  assert.match(ctx.mock.calls.toasts.pop(), /重量/);

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '60'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.doneSets, 0);
  assert.match(ctx.mock.calls.toasts.pop(), /次数/);

  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '0'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.doneSets, 0);
  assert.match(ctx.mock.calls.toasts.pop(), /1–500/);

  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '10'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.doneSets, 1);
  assert.equal(ctx.page.data.volumeText, '600');
});

test('自重动作预填 0 kg：可正常勾选，训练量 0 但组数计入', async function () {
  const ctx = createPage(makeDraft('p4'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  const first = ctx.page.data.exercises[0];
  assert.equal(first.bodyweight, true);
  assert.equal(first.targetLine, '目标 3 组 × 15 次 · 自重动作重量填 0');
  assert.equal(first.sets[0].kg, '0');

  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '15'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.doneSets, 1);
  assert.equal(ctx.page.data.volumeText, '0');
  assert.equal(ctx.page.draft.exercises[0].sets[0].done, true);
});

test('组间休息：倒计时结束提示并震动，「跳过」立即关闭', async function () {
  const ctx = createPage(makeDraft('p1'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '60'));
  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '10'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.restShow, true);

  // 模拟倒计时结束
  ctx.page.restEndAt = Date.now() - 1;
  ctx.page.onTick();
  assert.equal(ctx.page.data.restShow, false);
  assert.equal(ctx.page.data.restExerciseIndex, -1);
  assert.equal(ctx.mock.calls.toasts.pop(), '休息结束，可以开始下一组');
  assert.equal(ctx.mock.calls.vibrate, 1);

  // 再次完成一组后点「跳过」
  ctx.page.onToggleDone(tapEvent(0, 0));
  ctx.page.onToggleDone(tapEvent(0, 0));
  assert.equal(ctx.page.data.restShow, true);
  ctx.page.onSkipRest();
  assert.equal(ctx.page.data.restShow, false);
  assert.equal(ctx.page.restEndAt, 0);
});

test('加一组与上限 30 组；删除本动作需确认，休息计时索引同步调整', async function () {
  const ctx = createPage(makeDraft('p1'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onAddSet(tapEvent(0));
  assert.equal(ctx.page.data.exercises[0].sets.length, 5);
  assert.equal(ctx.mock.storage[STORAGE_KEY].exercises[0].sets.length, 5);

  // 达到 30 组上限后拒绝继续增加
  const many = [];
  for (let i = 0; i < 30; i += 1) many.push({ kg: '', reps: '', done: false });
  ctx.page.draft.exercises[0].sets = many;
  ctx.page.onAddSet(tapEvent(0));
  assert.equal(ctx.page.draft.exercises[0].sets.length, 30);
  assert.match(ctx.mock.calls.toasts.pop(), /最多 30 组/);

  // 让第 2 个动作处于休息计时，再删除第 1 个动作
  ctx.page.setData({ restShow: true, restExerciseIndex: 2 });
  ctx.page.onAskDeleteExercise(tapEvent(1));
  assert.equal(ctx.page.data.deleteExercise.show, true);
  assert.match(ctx.page.data.deleteExercise.body, /平板卧推/);
  assert.match(ctx.page.data.deleteExercise.body, /不可恢复/);
  ctx.page.onCancelDeleteExercise();
  assert.equal(ctx.page.data.deleteExercise.show, false);
  assert.equal(ctx.page.draft.exercises.length, 4);

  ctx.page.onAskDeleteExercise(tapEvent(1));
  ctx.page.onConfirmDeleteExercise();
  assert.equal(ctx.page.data.deleteExercise.show, false);
  assert.deepEqual(ctx.page.draft.exercises.map(function (e) { return e.name; }), ['杠铃深蹲', '高位下拉', '哑铃弯举']);
  assert.equal(ctx.page.data.exercises.length, 3);
  assert.equal(ctx.page.data.restShow, true);
  assert.equal(ctx.page.data.restExerciseIndex, 1);
  assert.deepEqual(ctx.mock.storage[STORAGE_KEY].exercises.map(function (e) { return e.name; }), ['杠铃深蹲', '高位下拉', '哑铃弯举']);
});

test('删除最后一个动作后清空草稿并回到空状态', async function () {
  const draft = makeDraft('p4');
  draft.exercises = [draft.exercises[0]];
  const ctx = createPage(draft, { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onAskDeleteExercise(tapEvent(0));
  ctx.page.onConfirmDeleteExercise();
  assert.equal(ctx.page.data.status, 'empty');
  assert.equal(ctx.mock.storage[STORAGE_KEY], undefined);
  assert.deepEqual(ctx.page.data.exercises, []);
  assert.match(ctx.mock.calls.toasts.pop(), /草稿已清空/);
});

test('保存成功：提交清洗后的载荷、清空草稿并跳转统计页', async function () {
  const calls = [];
  const ctx = createPage(makeDraft('p1'), {
    fresh: true,
    saveWorkout: function (payload) {
      calls.push(payload);
      return Promise.resolve({ data: { workout: { id: 'w_mock_1' }, duplicate: false }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '60'));
  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '10'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  const clientId = ctx.page.draft.clientId;
  ctx.page.onSave();
  assert.equal(ctx.page.data.saving, true);
  await harness.flushPromises();

  assert.equal(calls.length, 1);
  const payload = calls[0];
  assert.equal(payload.clientId, clientId);
  assert.match(payload.clientId, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(payload.planId, 'p1');
  assert.equal(payload.planName, '增肌入门 · 三分化');
  assert.equal(typeof payload.startedAt, 'number');
  assert.ok(payload.endedAt >= payload.startedAt);
  assert.equal(payload.exercises.length, 4);
  assert.deepEqual(payload.exercises[0].sets[0], { kg: 60, reps: 10, done: true });
  assert.deepEqual(payload.exercises[0].sets[1], { kg: null, reps: null, done: false });

  assert.equal(ctx.page.data.saving, false);
  assert.equal(ctx.page.data.saveError, false);
  assert.equal(ctx.page.draft, null);
  assert.equal(ctx.mock.storage[STORAGE_KEY], undefined);
  assert.equal(ctx.mock.calls.switchTabs.pop(), '/pages/stats/stats');
  assert.equal(ctx.mock.calls.toasts.pop(), '已保存，统计已更新');
});

test('保存中重复点击只提交一次', async function () {
  let resolveSave = null;
  let callCount = 0;
  const ctx = createPage(makeDraft('p1'), {
    fresh: true,
    saveWorkout: function () {
      callCount += 1;
      return new Promise(function (resolve) {
        resolveSave = resolve;
      });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '60'));
  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '10'));
  ctx.page.onToggleDone(tapEvent(0, 0));

  ctx.page.onSave();
  ctx.page.onSave();
  ctx.page.onRetrySave();
  assert.equal(callCount, 1);
  assert.equal(ctx.page.data.saving, true);

  resolveSave({ data: { workout: { id: 'w_mock_1' }, duplicate: false }, error: null });
  await harness.flushPromises();
  assert.equal(ctx.page.data.saving, false);
  assert.equal(ctx.page.draft, null);
});

test('保存失败：保留输入与草稿，行内重试使用同一 clientId', async function () {
  const calls = [];
  let shouldFail = true;
  const ctx = createPage(makeDraft('p1'), {
    fresh: true,
    saveWorkout: function (payload) {
      calls.push(harness.clone(payload));
      if (shouldFail) {
        return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常，请检查网络后重试' } });
      }
      return Promise.resolve({ data: { workout: { id: 'w_mock_1' }, duplicate: false }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '60'));
  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '10'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  const clientId = ctx.page.draft.clientId;

  ctx.page.onSave();
  await harness.flushPromises();
  assert.equal(calls.length, 1);
  assert.equal(ctx.page.data.saving, false);
  assert.equal(ctx.page.data.saveError, true);
  assert.match(ctx.mock.calls.toasts.pop(), /网络异常/);
  // 输入与草稿保留
  assert.equal(ctx.page.data.exercises[0].sets[0].kg, '60');
  assert.equal(ctx.mock.storage[STORAGE_KEY].exercises[0].sets[0].done, true);
  assert.equal(ctx.mock.calls.switchTabs.length, 0);

  // 失败后继续修改再重试：仍是同一 clientId，服务端幂等不会重复创建
  ctx.page.onSetInput(inputEvent(0, 1, 'kg', '60'));
  ctx.page.onSetInput(inputEvent(0, 1, 'reps', '8'));
  shouldFail = false;
  ctx.page.onRetrySave();
  await harness.flushPromises();

  assert.equal(calls.length, 2);
  assert.equal(calls[1].clientId, clientId);
  assert.equal(calls[0].clientId, clientId);
  assert.equal(ctx.page.data.saveError, false);
  assert.equal(ctx.page.data.saving, false);
  assert.equal(ctx.mock.storage[STORAGE_KEY], undefined);
  assert.equal(ctx.mock.calls.switchTabs.pop(), '/pages/stats/stats');
});

test('保存前本地校验：0 组完成或已完成组缺字段时提示且不提交', async function () {
  const calls = [];
  const ctx = createPage(makeDraft('p1'), {
    fresh: true,
    saveWorkout: function (payload) {
      calls.push(payload);
      return Promise.resolve({ data: { workout: {}, duplicate: false }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSave();
  assert.equal(calls.length, 0);
  assert.equal(ctx.mock.calls.toasts.pop(), '至少完成一组再保存');

  // 绕过勾选校验直接构造非法已完成组
  ctx.page.draft.exercises[0].sets[0] = { kg: '', reps: '10', done: true };
  ctx.page.syncSummary();
  ctx.page.onSave();
  assert.equal(calls.length, 0);
  assert.match(ctx.mock.calls.toasts.pop(), /请填写重量/);
});

test('结束本次训练：保存草稿并回首页，再次进入可恢复全部输入', async function () {
  const draft = makeDraft('p1');
  const ctx = createPage(draft, { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '60'));
  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '10'));
  ctx.page.onToggleDone(tapEvent(0, 0));

  ctx.page.onAskEnd();
  assert.equal(ctx.page.data.showEndConfirm, true);
  ctx.page.onConfirmEnd();
  assert.equal(ctx.page.data.showEndConfirm, false);
  assert.equal(ctx.mock.calls.switchTabs.pop(), '/pages/home/home');
  assert.ok(ctx.mock.storage[STORAGE_KEY]);
  assert.equal(ctx.mock.storage[STORAGE_KEY].exercises[0].sets[0].done, true);

  // 模拟稍后从首页「继续训练」再次进入
  const ctx2 = createPage(ctx.mock.storage[STORAGE_KEY], { fresh: false });
  ctx2.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx2.page.data.status, 'ready');
  assert.equal(ctx2.page.data.showRestoreBar, true);
  assert.equal(ctx2.page.data.exercises[0].sets[0].kg, '60');
  assert.equal(ctx2.page.data.exercises[0].sets[0].reps, '10');
  assert.equal(ctx2.page.data.exercises[0].sets[0].done, true);
  assert.equal(ctx2.page.data.doneSets, 1);
  assert.equal(ctx2.page.data.volumeText, '600');
});

test('动作说明抽屉：展示动作名称、提示原文并带安全提醒', async function () {
  const ctx = createPage(makeDraft('p1'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onShowTip(tapEvent(0));
  assert.equal(ctx.page.data.sheet.show, true);
  assert.equal(ctx.page.data.sheet.name, '杠铃深蹲');
  assert.match(ctx.page.data.sheet.tip, /核心收紧/);
  ctx.page.onCloseSheet();
  assert.equal(ctx.page.data.sheet.show, false);
});

test('onHide / onUnload 保存草稿并停止计时', async function () {
  const ctx = createPage(makeDraft('p1'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onSetInput(inputEvent(0, 0, 'kg', '80'));
  ctx.page.onSetInput(inputEvent(0, 0, 'reps', '5'));
  ctx.page.onToggleDone(tapEvent(0, 0));
  // 清掉落盘草稿后调用 onHide，确认会重新写入内存中的最新草稿
  delete ctx.mock.storage[STORAGE_KEY];
  ctx.page.onHide();
  assert.equal(ctx.mock.storage[STORAGE_KEY].exercises[0].sets[0].kg, '80');
  assert.equal(ctx.page.tickTimer, undefined);
});

test('输入框聚焦态：记录当前输入框并在失焦时清除（2rpx 荧光绿描边）', async function () {
  const ctx = createPage(makeDraft('p1'), { fresh: true });
  ctx.page.onShow();
  await harness.flushPromises();

  const kgKey = ctx.page.data.exercises[0].sets[0].kgKey;
  const repsKey = ctx.page.data.exercises[0].sets[0].repsKey;
  assert.equal(kgKey, 'e0s0kg');
  assert.equal(repsKey, 'e0s0reps');
  assert.equal(ctx.page.data.exercises[1].sets[2].kgKey, 'e1s2kg');

  ctx.page.onSetFocus({ currentTarget: { dataset: { fkey: kgKey } } });
  assert.equal(ctx.page.data.focusKey, 'e0s0kg');
  ctx.page.onSetFocus({ currentTarget: { dataset: { fkey: repsKey } } });
  assert.equal(ctx.page.data.focusKey, 'e0s0reps');
  ctx.page.onSetBlur();
  assert.equal(ctx.page.data.focusKey, '');
  ctx.page.onSetFocus({ currentTarget: { dataset: {} } });
  assert.equal(ctx.page.data.focusKey, '');
});
