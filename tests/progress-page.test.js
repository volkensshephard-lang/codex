'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const fixtures = require('./helpers/fixtures');
const api = require('../miniprogram/utils/api');

const PROGRESS = path.resolve(__dirname, '../miniprogram/pages/progress/progress.js');

function createProgress(view, options) {
  const opt = options || {};
  const mock = harness.createWxMock({});
  harness.installGlobals(mock.wx);
  api.getProgress = opt.getProgress || function () { return Promise.resolve({ data: view, error: null }); };
  const def = harness.loadPageDefinition(PROGRESS);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock };
}

// 一致的基础视图：打卡 D1，补卡 D3，累计 2，今日未打卡
function consistentView() {
  const statuses = [
    { dayIndex: 1, date: '2026-12-28', state: 'done', isToday: false },
    { dayIndex: 2, date: '2026-12-29', state: 'missed', isToday: false },
    { dayIndex: 3, date: '2026-12-30', state: 'makeup', isToday: false },
    { dayIndex: 4, date: '2026-12-31', state: 'today', isToday: true },
    { dayIndex: 5, date: '2027-01-01', state: 'upcoming', isToday: false },
    { dayIndex: 6, date: '2027-01-02', state: 'upcoming', isToday: false },
    { dayIndex: 7, date: '2027-01-03', state: 'upcoming', isToday: false }
  ];
  const logs = [
    { dayIndex: 1, date: '2026-12-28', isMakeup: false, completedAt: Date.parse('2026-12-28T10:30:00Z') },
    { dayIndex: 3, date: '2026-12-30', isMakeup: true, completedAt: Date.parse('2026-12-30T10:30:00Z') }
  ];
  return fixtures.makeView({
    progress: fixtures.makeProgress({
      dayStatuses: statuses,
      checkinDates: ['2026-12-28'],
      makeupDates: ['2026-12-30'],
      completedDays: 2,
      currentStreak: 0,
      bestStreak: 1,
      makeupUsed: 1,
      makeupLeft: 2,
      todayChecked: false,
      todayCheckin: false,
      todayMakeup: false
    }),
    logs: logs
  });
}

test('进度页：渲染双指标、7 天完成情况与打卡记录，统计与记录条数一致', async function () {
  const ctx = createProgress(consistentView());
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.loading, false);
  assert.equal(d.error, '');
  assert.equal(d.joined, true);
  assert.equal(d.statusText, '挑战进行中');
  assert.equal(d.progress.completedDays, 2);
  assert.equal(d.progress.currentStreak, 0);
  assert.equal(d.progress.bestStreak, 1);
  assert.equal(d.progress.makeupUsed, 1);
  assert.equal(d.progress.makeupLimit, 3);
  assert.equal(d.weekRangeText, '12月28日 至 1月3日');
  assert.equal(d.primaryAction, 'home');
  assert.equal(d.primaryLabel, '返回挑战首页');

  assert.equal(d.dayRows.length, 7);
  assert.equal(d.dayRows[0].stateLabel, '已打卡');
  assert.equal(d.dayRows[0].title, '唤醒身体');
  assert.equal(d.dayRows[0].canMakeup, false);
  assert.equal(d.dayRows[1].state, 'missed');
  assert.equal(d.dayRows[1].stateLabel, '未完成');
  assert.equal(d.dayRows[1].canMakeup, true); // 进行中且漏签 → 可补卡提示
  assert.equal(d.dayRows[2].stateLabel, '已补卡');
  assert.equal(d.dayRows[2].canMakeup, false);
  assert.equal(d.dayRows[3].stateLabel, '今天');
  assert.equal(d.dayRows[4].stateLabel, '未开始');
  assert.equal(d.dayRows[6].dateText, '1月3日');

  assert.equal(d.logCount, 2);
  assert.equal(d.logs.length, 2);
  assert.equal(d.logs[0].typeLabel, '打卡');
  assert.equal(d.logs[0].isMakeup, false);
  assert.equal(d.logs[0].completedAtText, '2026-12-28 18:30');
  assert.equal(d.logs[0].dateText, '12月28日');
  assert.equal(d.logs[1].typeLabel, '补卡');
  assert.equal(d.logs[1].isMakeup, true);
  assert.equal(d.logs[1].completedAtText, '2026-12-30 18:30');
  assert.equal(d.logCount, d.progress.completedDays); // 统计与记录一致
});

test('进度页：漏签日可补卡标记仅在挑战进行中出现；已完成/已结束切换到结果页入口', async function () {
  for (const status of ['completed', 'expired']) {
    const view = consistentView();
    view.progress.status = status;
    view.progress.dayStatuses[1].state = 'missed';
    const ctx = createProgress(view);
    ctx.page.onShow();
    await harness.flushPromises();
    assert.equal(ctx.page.data.dayRows[1].canMakeup, false);
    assert.equal(ctx.page.data.primaryAction, 'result');
    assert.equal(ctx.page.data.primaryLabel, '查看挑战结果');
    assert.equal(ctx.page.data.statusText, status === 'completed' ? '挑战达成' : '挑战未完成');
  }
});

test('进度页：点击某天跳转每日训练页（带 dayIndex）', async function () {
  const ctx = createProgress(consistentView());
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onDayTap({ currentTarget: { dataset: { dayindex: 4 } } });
  assert.deepEqual(ctx.mock.calls.navigateTo, ['/pages/training/training?dayIndex=4']);
  // 非法 dayIndex 不跳转
  ctx.page.onDayTap({ currentTarget: { dataset: {} } });
  assert.equal(ctx.mock.calls.navigateTo.length, 1);
});

test('进度页：主按钮与返回首页跳转', async function () {
  const active = createProgress(consistentView());
  active.page.onShow();
  await harness.flushPromises();
  active.page.onPrimary();
  assert.deepEqual(active.mock.calls.reLaunch, ['/pages/home/home']);

  const doneView = consistentView();
  doneView.progress.status = 'completed';
  const done = createProgress(doneView);
  done.page.onShow();
  await harness.flushPromises();
  done.page.onPrimary();
  assert.deepEqual(done.mock.calls.navigateTo, ['/pages/complete/complete']);
  done.page.onBack();
  assert.deepEqual(done.mock.calls.reLaunch, ['/pages/home/home']);
});

test('进度页：未加入状态与返回首页', async function () {
  const ctx = createProgress(fixtures.makeNotJoined());
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.joined, false);
  assert.equal(ctx.page.data.dayRows.length, 0);
  assert.equal(ctx.page.data.logCount, 0);
  ctx.page.onBack();
  assert.deepEqual(ctx.mock.calls.reLaunch, ['/pages/home/home']);
});

test('进度页：加载失败展示错误并可重试', async function () {
  let calls = 0;
  const ctx = createProgress(consistentView(), {
    getProgress: function () {
      calls += 1;
      if (calls === 1) return Promise.resolve({ data: null, error: { message: '网络异常' } });
      return Promise.resolve({ data: consistentView(), error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.error, '网络异常');
  ctx.page.onRetry();
  await harness.flushPromises();
  assert.equal(ctx.page.data.error, '');
  assert.equal(ctx.page.data.joined, true);
  assert.equal(ctx.page.data.logCount, 2);
});
