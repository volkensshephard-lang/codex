'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const fixtures = require('./helpers/fixtures');
const api = require('../miniprogram/utils/api');

const COMPLETE = path.resolve(__dirname, '../miniprogram/pages/complete/complete.js');

function createComplete(view, options) {
  const opt = options || {};
  const mock = harness.createWxMock({}, { modalConfirm: opt.modalConfirm !== false });
  harness.installGlobals(mock.wx);
  api.getProgress = opt.getProgress || function () { return Promise.resolve({ data: view, error: null }); };
  api.restartChallenge = opt.restartChallenge || function () { return Promise.resolve({ data: fixtures.makeView(), error: null }); };
  const def = harness.loadPageDefinition(COMPLETE);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock };
}

function finishedView(status) {
  const allDone = fixtures.baseStatuses().map(function (s) {
    return { dayIndex: s.dayIndex, date: s.date, state: 'done', isToday: false };
  });
  return fixtures.makeView({
    progress: fixtures.makeProgress({
      status: status,
      startDate: '2026-12-30',
      endDate: '2027-01-05',
      dayStatuses: allDone,
      completedDays: status === 'completed' ? 7 : 5,
      currentStreak: status === 'completed' ? 7 : 0,
      bestStreak: 5,
      makeupUsed: 1,
      makeupLimit: 3,
      makeupLeft: 2,
      todayChecked: status === 'completed'
    })
  });
}

test('完成页：挑战达成展示结算数据、7 天点亮结果与「重新开始挑战」', async function () {
  const ctx = createComplete(finishedView('completed'));
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.loading, false);
  assert.equal(d.joined, true);
  assert.equal(d.status, 'completed');
  assert.equal(d.statusTitle, '挑战达成');
  assert.match(d.statusDesc, /7 天全部点亮/);
  assert.equal(d.completedDays, 7);
  assert.equal(d.currentStreak, 7);
  assert.equal(d.bestStreak, 5);
  assert.equal(d.makeupUsed, 1);
  assert.equal(d.makeupLimit, 3);
  assert.equal(d.startDateText, '12月30日');
  assert.equal(d.endDateText, '1月5日');
  assert.equal(d.dayDots.length, 7);
  assert.equal(d.dayDots[0].stateLabel, '已打卡');
  assert.equal(d.slogan, '每天动一点，七天点亮运动新习惯');
  assert.equal(d.canRestart, true);
});

test('完成页：进行中显示进行中状态且不允许重新开始；过期显示未完成', async function () {
  const active = createComplete(fixtures.makeView());
  active.page.onShow();
  await harness.flushPromises();
  assert.equal(active.page.data.statusTitle, '挑战进行中');
  assert.match(active.page.data.statusDesc, /挑战还在进行中/);
  assert.equal(active.page.data.canRestart, false);

  const expired = createComplete(finishedView('expired'));
  expired.page.onShow();
  await harness.flushPromises();
  assert.equal(expired.page.data.statusTitle, '挑战未完成');
  assert.match(expired.page.data.statusDesc, /累计完成 5 天/);
  assert.equal(expired.page.data.canRestart, true);
});

test('完成页：未加入时展示引导文案', async function () {
  const ctx = createComplete(fixtures.makeNotJoined());
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.joined, false);
  assert.equal(ctx.page.data.statusTitle, '尚未加入挑战');
  assert.equal(ctx.page.data.canRestart, false);
});

test('完成页：重新开始挑战需二次确认，确认后调用云函数并回首页', async function () {
  const cancel = createComplete(finishedView('completed'), { modalConfirm: false });
  cancel.page.onShow();
  await harness.flushPromises();
  cancel.page.onRestart();
  await harness.flushPromises();
  assert.equal(cancel.mock.calls.modals.length, 1);
  assert.equal(cancel.mock.calls.modals[0].title, '重新开始挑战');
  assert.match(cancel.mock.calls.modals[0].content, /清空当前进度与全部打卡记录/);

  let restartCalls = 0;
  const confirm = createComplete(finishedView('completed'), {
    modalConfirm: true,
    restartChallenge: function () {
      restartCalls += 1;
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  confirm.page.onShow();
  await harness.flushPromises();
  confirm.page.onRestart();
  await harness.flushPromises();
  assert.equal(restartCalls, 1);
  assert.equal(confirm.page.data.restarting, false);
  assert.ok(confirm.mock.calls.toasts.indexOf('已重新开始挑战') >= 0);
  assert.deepEqual(confirm.mock.calls.reLaunch, ['/pages/home/home']);
  assert.equal(confirm.mock.calls.modals.length, 1);
});

test('完成页：重新开始失败提示错误；进行中调用不生效；重复点击有守卫', async function () {
  const failing = createComplete(finishedView('completed'), {
    modalConfirm: true,
    restartChallenge: function () { return Promise.resolve({ data: null, error: { message: '服务繁忙' } }); }
  });
  failing.page.onShow();
  await harness.flushPromises();
  failing.page.onRestart();
  await harness.flushPromises();
  assert.ok(failing.mock.calls.toasts.indexOf('服务繁忙') >= 0);
  assert.equal(failing.page.data.restarting, false);

  // 进行中：不触发确认与请求
  let calls = 0;
  const active = createComplete(fixtures.makeView(), {
    restartChallenge: function () {
      calls += 1;
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  active.page.onShow();
  await harness.flushPromises();
  active.page.onRestart();
  await harness.flushPromises();
  assert.equal(calls, 0);
  assert.equal(active.mock.calls.modals.length, 0);

  // restarting 守卫
  const guarded = createComplete(finishedView('completed'), {
    restartChallenge: function () {
      calls += 1;
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  guarded.page.onShow();
  await harness.flushPromises();
  guarded.page.data.restarting = true;
  guarded.page.onRestart();
  await harness.flushPromises();
  assert.equal(calls, 0);
  assert.equal(guarded.mock.calls.modals.length, 0);
});

test('完成页：返回首页 / 加载失败重试', async function () {
  const ctx = createComplete(fixtures.makeView());
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onHome();
  assert.deepEqual(ctx.mock.calls.reLaunch, ['/pages/home/home']);

  let calls = 0;
  const failing = createComplete(fixtures.makeView(), {
    getProgress: function () {
      calls += 1;
      if (calls === 1) return Promise.resolve({ data: null, error: { message: '加载超时' } });
      return Promise.resolve({ data: finishedView('completed'), error: null });
    }
  });
  failing.page.onShow();
  await harness.flushPromises();
  assert.equal(failing.page.data.error, '加载超时');
  failing.page.onRetry();
  await harness.flushPromises();
  assert.equal(failing.page.data.error, '');
  assert.equal(failing.page.data.statusTitle, '挑战达成');
});
