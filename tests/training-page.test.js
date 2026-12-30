'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const fixtures = require('./helpers/fixtures');
const api = require('../miniprogram/utils/api');
const config = require('../miniprogram/utils/config');

const TRAINING = path.resolve(__dirname, '../miniprogram/pages/training/training.js');

function createTraining(view, options) {
  const opt = options || {};
  const mock = harness.createWxMock({}, {
    modalConfirm: opt.modalConfirm !== false,
    subscribeResult: opt.subscribeResult || 'accept'
  });
  harness.installGlobals(mock.wx);
  api.getProgress = opt.getProgress || function () { return Promise.resolve({ data: view, error: null }); };
  api.checkin = opt.checkin || function () { return Promise.resolve({ data: view, error: null }); };
  api.makeup = opt.makeup || function () { return Promise.resolve({ data: view, error: null }); };
  api.recordSubscribe = opt.recordSubscribe || function () { return Promise.resolve({ data: null, error: null }); };
  const def = harness.loadPageDefinition(TRAINING);
  const page = harness.createPageInstance(def);
  page.onLoad(opt.dayIndex ? { dayIndex: String(opt.dayIndex) } : {});
  return { page: page, mock: mock };
}

function checkedView() {
  const statuses = fixtures.baseStatuses().map(function (s) {
    if (s.dayIndex === 4) return { dayIndex: 4, date: '2026-12-31', state: 'done', isToday: true };
    return s;
  });
  return fixtures.makeView({
    progress: fixtures.makeProgress({
      dayStatuses: statuses,
      todayChecked: true,
      todayCheckin: true,
      completedDays: 4,
      currentStreak: 2,
      bestStreak: 2
    })
  });
}

function madeUpView() {
  const statuses = fixtures.baseStatuses().map(function (s) {
    if (s.dayIndex === 2) return { dayIndex: 2, date: '2026-12-29', state: 'makeup', isToday: false };
    return s;
  });
  return fixtures.makeView({
    progress: fixtures.makeProgress({
      dayStatuses: statuses,
      makeupUsed: 2,
      makeupLeft: 1,
      completedDays: 4
    })
  });
}

test('每日训练页：默认加载今天的训练，展示动作清单与「完成今日打卡」', async function () {
  const ctx = createTraining(fixtures.makeView());
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.loading, false);
  assert.equal(d.error, '');
  assert.equal(d.joined, true);
  assert.equal(d.dayIndex, 4);
  assert.equal(d.mode, 'checkin');
  assert.equal(d.statusText, '今日未打卡');
  assert.equal(d.primaryAction, 'checkin');
  assert.equal(d.primaryLabel, '完成今日打卡');
  assert.equal(d.dateText, '12月31日');
  assert.equal(d.day.title, '轻量恢复');
  assert.equal(d.day.focus, '拉伸放松');
  assert.equal(d.day.durationMin, 8);
  assert.equal(d.day.exercises.length, 4);
  assert.equal(d.day.exercises[0].name, '猫牛式');
  assert.equal(d.day.exercises[0].targetText, '2 组 × 8 次');
  assert.equal(d.makeupLeft, 2);
  assert.equal(d.makeupUsed, 1);
  assert.equal(d.makeupLimit, 3);
});

test('每日训练页：指定 dayIndex 查看过去漏签日 → 补卡模式与说明', async function () {
  const ctx = createTraining(fixtures.makeView(), { dayIndex: 2 });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.dayIndex, 2);
  assert.equal(d.day.title, '下肢启动');
  assert.equal(d.dateText, '12月29日');
  assert.equal(d.mode, 'makeup');
  assert.equal(d.statusText, '已错过·可补卡');
  assert.equal(d.primaryAction, 'makeup');
  assert.equal(d.primaryLabel, '确认提交补卡');
  assert.equal(d.makeupLeft, 2);

  // 补卡次数用完后：按钮文案变化且不可提交
  const noQuota = fixtures.makeView({
    progress: fixtures.makeProgress({ makeupUsed: 3, makeupLeft: 0, canMakeup: false })
  });
  const ctx2 = createTraining(noQuota, { dayIndex: 2 });
  ctx2.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx2.page.data.mode, 'makeup');
  assert.equal(ctx2.page.data.primaryAction, 'none');
  assert.equal(ctx2.page.data.primaryLabel, '补卡次数已用完');
});

test('每日训练页：已打卡 / 已补卡 / 未开始 / 挑战结束各状态', async function () {
  const done = createTraining(fixtures.makeView(), { dayIndex: 1 });
  done.page.onShow();
  await harness.flushPromises();
  assert.equal(done.page.data.mode, 'done');
  assert.equal(done.page.data.statusText, '已打卡');
  assert.equal(done.page.data.primaryAction, 'none');

  const makeupDone = createTraining(fixtures.makeView(), { dayIndex: 3 });
  makeupDone.page.onShow();
  await harness.flushPromises();
  assert.equal(makeupDone.page.data.mode, 'done');
  assert.equal(makeupDone.page.data.statusText, '已补卡');
  assert.equal(makeupDone.page.data.primaryAction, 'none');

  const upcoming = createTraining(fixtures.makeView(), { dayIndex: 5 });
  upcoming.page.onShow();
  await harness.flushPromises();
  assert.equal(upcoming.page.data.mode, 'upcoming');
  assert.equal(upcoming.page.data.statusText, '未开始');
  assert.equal(upcoming.page.data.primaryAction, 'none');

  const expiredView = fixtures.makeView({
    progress: fixtures.makeProgress({ status: 'expired' })
  });
  const ended = createTraining(expiredView, { dayIndex: 2 });
  ended.page.onShow();
  await harness.flushPromises();
  assert.equal(ended.page.data.mode, 'ended');
  assert.equal(ended.page.data.statusText, '未完成');
  assert.equal(ended.page.data.primaryAction, 'none');
});

test('每日训练页：完成今日打卡 → 提交 dayIndex、同步续订提醒、toast 并刷新为已打卡', async function () {
  const prevTemplate = config.subscribeTemplateId;
  config.subscribeTemplateId = 'TPL_TEST';
  try {
    let checkinArgs = null;
    let recordCount = 0;
    const ctx = createTraining(fixtures.makeView(), {
      checkin: function (payload) {
        checkinArgs = payload;
        return Promise.resolve({ data: Object.assign({ duplicate: false }, checkedView()), error: null });
      },
      recordSubscribe: function (count) {
        recordCount = count;
        return Promise.resolve({ data: null, error: null });
      }
    });
    ctx.page.onShow();
    await harness.flushPromises();

    ctx.page.onCheckin();
    await harness.flushPromises();

    assert.deepEqual(checkinArgs, { dayIndex: 4 });
    assert.equal(ctx.mock.calls.subscribeCalls.length, 1);
    assert.deepEqual(ctx.mock.calls.subscribeCalls[0], ['TPL_TEST']);
    assert.equal(recordCount, 1);
    assert.ok(ctx.mock.calls.toasts.indexOf('打卡成功，明天继续') >= 0);
    assert.equal(ctx.page.data.mode, 'done');
    assert.equal(ctx.page.data.statusText, '已打卡');
    assert.equal(ctx.page.data.primaryAction, 'none');
    assert.equal(ctx.page.data.submitting, false);
  } finally {
    config.subscribeTemplateId = prevTemplate;
  }
});

test('每日训练页：重复打卡返回 duplicate 时提示且不产生新状态；失败保留页面并可重试', async function () {
  const ctx = createTraining(fixtures.makeView(), {
    checkin: function () {
      return Promise.resolve({ data: Object.assign({ duplicate: true }, checkedView()), error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onCheckin();
  await harness.flushPromises();
  assert.ok(ctx.mock.calls.toasts.indexOf('今天已经打过卡') >= 0);
  assert.equal(ctx.page.data.mode, 'done');

  const failing = createTraining(fixtures.makeView(), {
    checkin: function () { return Promise.resolve({ data: null, error: { message: '服务异常' } }); }
  });
  failing.page.onShow();
  await harness.flushPromises();
  failing.page.onCheckin();
  await harness.flushPromises();
  assert.ok(failing.mock.calls.toasts.indexOf('服务异常') >= 0);
  assert.equal(failing.page.data.submitting, false);
  assert.equal(failing.page.data.mode, 'checkin');

  // submitting 守卫：提交中重复点击只发一次请求
  let calls = 0;
  const guarded = createTraining(fixtures.makeView(), {
    checkin: function () {
      calls += 1;
      return Promise.resolve({ data: Object.assign({ duplicate: false }, checkedView()), error: null });
    }
  });
  guarded.page.onShow();
  await harness.flushPromises();
  guarded.page.data.submitting = true;
  guarded.page.onCheckin();
  await harness.flushPromises();
  assert.equal(calls, 0);
});

test('每日训练页：补卡需二次确认，取消不提交；确认后调用 makeup 并更新为已补卡', async function () {
  const cancel = createTraining(fixtures.makeView(), { dayIndex: 2, modalConfirm: false });
  cancel.page.onShow();
  await harness.flushPromises();
  cancel.page.onMakeup();
  await harness.flushPromises();
  assert.equal(cancel.mock.calls.modals.length, 1);
  assert.equal(cancel.mock.calls.modals[0].title, '确认提交补卡');
  assert.match(cancel.mock.calls.modals[0].content, /补卡计入累计完成天数，不计入连续天数/);
  assert.match(cancel.mock.calls.modals[0].content, /剩余 2 次/);
  assert.equal(cancel.page.data.mode, 'makeup');

  let makeupDay = null;
  const confirm = createTraining(fixtures.makeView(), {
    dayIndex: 2,
    modalConfirm: true,
    makeup: function (dayIndex) {
      makeupDay = dayIndex;
      return Promise.resolve({ data: Object.assign({ duplicate: false }, madeUpView()), error: null });
    }
  });
  confirm.page.onShow();
  await harness.flushPromises();
  confirm.page.onMakeup();
  await harness.flushPromises();
  assert.equal(makeupDay, 2);
  assert.equal(confirm.mock.calls.modals.length, 1);
  assert.ok(confirm.mock.calls.toasts.indexOf('补卡成功，继续加油') >= 0);
  assert.equal(confirm.page.data.mode, 'done');
  assert.equal(confirm.page.data.statusText, '已补卡');
  assert.equal(confirm.page.data.makeupLeft, 1);
  assert.equal(confirm.page.data.submitting, false);
});

test('每日训练页：补卡重复提交与失败场景', async function () {
  const dup = createTraining(fixtures.makeView(), {
    dayIndex: 2,
    makeup: function () {
      return Promise.resolve({ data: Object.assign({ duplicate: true }, madeUpView()), error: null });
    }
  });
  dup.page.onShow();
  await harness.flushPromises();
  dup.page.onMakeup();
  await harness.flushPromises();
  assert.ok(dup.mock.calls.toasts.indexOf('该天已完成，无需补卡') >= 0);

  const failing = createTraining(fixtures.makeView(), {
    dayIndex: 2,
    makeup: function () { return Promise.resolve({ data: null, error: { message: '补卡次数已用完' } }); }
  });
  failing.page.onShow();
  await harness.flushPromises();
  failing.page.onMakeup();
  await harness.flushPromises();
  assert.ok(failing.mock.calls.toasts.indexOf('补卡次数已用完') >= 0);
  assert.equal(failing.page.data.submitting, false);
  assert.equal(failing.page.data.mode, 'makeup');
});

test('每日训练页：未加入 / 加载失败可重试 / 返回首页', async function () {
  const notJoined = createTraining(fixtures.makeNotJoined());
  notJoined.page.onShow();
  await harness.flushPromises();
  assert.equal(notJoined.page.data.joined, false);
  assert.equal(notJoined.page.data.day, null);
  notJoined.page.onBack();
  assert.deepEqual(notJoined.mock.calls.reLaunch, ['/pages/home/home']);

  let calls = 0;
  const failing = createTraining(fixtures.makeView(), {
    getProgress: function () {
      calls += 1;
      if (calls === 1) return Promise.resolve({ data: null, error: { message: '加载超时' } });
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  failing.page.onShow();
  await harness.flushPromises();
  assert.equal(failing.page.data.error, '加载超时');
  failing.page.onRetry();
  await harness.flushPromises();
  assert.equal(failing.page.data.error, '');
  assert.equal(failing.page.data.mode, 'checkin');
});
