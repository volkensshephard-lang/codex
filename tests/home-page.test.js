'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const fixtures = require('./helpers/fixtures');
const api = require('../miniprogram/utils/api');
const config = require('../miniprogram/utils/config');

const HOME = path.resolve(__dirname, '../miniprogram/pages/home/home.js');

function createHome(options) {
  const opt = options || {};
  const mock = harness.createWxMock({}, { subscribeResult: opt.subscribeResult || 'accept' });
  harness.installGlobals(mock.wx);
  api.getProgress = opt.getProgress || function () {
    return Promise.resolve({ data: fixtures.makeView(), error: null });
  };
  api.joinChallenge = opt.joinChallenge || function () {
    return Promise.resolve({ data: fixtures.makeView(), error: null });
  };
  api.recordSubscribe = opt.recordSubscribe || function () {
    return Promise.resolve({ data: fixtures.makeView({ progress: fixtures.makeProgress({ remindQuota: 1, remindFallback: false }) }), error: null });
  };
  const def = harness.loadPageDefinition(HOME);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock };
}

test('首页：加载成功渲染挑战标题、slogan、双指标与 7 天点亮进度', async function () {
  const view = fixtures.makeView({
    progress: fixtures.makeProgress({
      todayChecked: true,
      todayCheckin: true,
      completedDays: 4,
      currentStreak: 2,
      bestStreak: 2,
      remindQuota: 2,
      remindFallback: false
    })
  });
  const ctx = createHome({ getProgress: function () { return Promise.resolve({ data: view, error: null }); } });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.loading, false);
  assert.equal(d.error, '');
  assert.equal(d.joined, true);
  assert.equal(d.challenge.title, '7天·动起来');
  assert.equal(d.challenge.slogan, '每天动一点，七天点亮运动新习惯');
  assert.equal(d.progress.completedDays, 4);
  assert.equal(d.progress.currentStreak, 2);
  assert.equal(d.dayDots.length, 7);
  assert.equal(d.dayDots[0].state, 'done');
  assert.equal(d.dayDots[1].state, 'missed');
  assert.equal(d.dayDots[2].state, 'makeup');
  assert.equal(d.dayDots[3].state, 'today');
  assert.equal(d.dayDots[4].state, 'upcoming');
  assert.equal(d.todayDay.dayIndex, 4);
  assert.equal(d.todayExerciseCount, fixtures.days()[3].exercises.length);
  assert.equal(d.weekRangeText, '12月28日 至 1月3日');
  assert.equal(d.remindText, '当前剩余提醒额度 2 次');
  assert.equal(d.remindFallback, false);
});

test('首页：未加入时展示规则与「立即加入挑战」主按钮', async function () {
  const ctx = createHome({ getProgress: function () { return Promise.resolve({ data: fixtures.makeNotJoined(), error: null }); } });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.joined, false);
  assert.equal(d.progress, null);
  assert.equal(d.primaryAction, 'join');
  assert.equal(d.primaryLabel, '立即加入挑战');
  assert.equal(d.challenge.title, '7天·动起来');
  assert.equal(d.days.length, 7);
  assert.equal(d.dayDots.length, 0);
});

test('首页：进行中未打卡显示「开始今日训练」，已打卡显示「查看今日训练」', async function () {
  const unchecked = createHome({
    getProgress: function () {
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  unchecked.page.onShow();
  await harness.flushPromises();
  assert.equal(unchecked.page.data.primaryAction, 'start');
  assert.equal(unchecked.page.data.primaryLabel, '开始今日训练');
  assert.equal(unchecked.page.data.todayStatusText, '今日未打卡');
  assert.equal(unchecked.page.data.remindFallback, true);
  assert.match(unchecked.page.data.remindText, /提醒额度为 0/);

  const checked = createHome({
    getProgress: function () {
      return Promise.resolve({
        data: fixtures.makeView({
          progress: fixtures.makeProgress({ todayChecked: true, todayCheckin: true, remindQuota: 1, remindFallback: false })
        }),
        error: null
      });
    }
  });
  checked.page.onShow();
  await harness.flushPromises();
  assert.equal(checked.page.data.primaryAction, 'viewToday');
  assert.equal(checked.page.data.primaryLabel, '查看今日训练');
  assert.equal(checked.page.data.todayStatusText, '今日已打卡');
});

test('首页：已完成 / 已结束显示「查看挑战结果」', async function () {
  for (const status of ['completed', 'expired']) {
    const view = fixtures.makeView({
      progress: fixtures.makeProgress({ status: status, todayChecked: status === 'completed' })
    });
    const ctx = createHome({ getProgress: function () { return Promise.resolve({ data: view, error: null }); } });
    ctx.page.onShow();
    await harness.flushPromises();
    assert.equal(ctx.page.data.primaryAction, 'result');
    assert.equal(ctx.page.data.primaryLabel, '查看挑战结果');
    assert.equal(ctx.page.data.todayStatusText, status === 'completed' ? '挑战已完成' : '挑战已结束');
  }
});

test('首页：加载失败展示错误态，点击重试恢复', async function () {
  let calls = 0;
  const ctx = createHome({
    getProgress: function () {
      calls += 1;
      if (calls === 1) return Promise.resolve({ data: null, error: { message: '云端服务不可用' } });
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.loading, false);
  assert.equal(ctx.page.data.error, '云端服务不可用');

  ctx.page.onRetry();
  await harness.flushPromises();
  assert.equal(ctx.page.data.error, '');
  assert.equal(ctx.page.data.joined, true);
  assert.equal(ctx.page.data.loading, false);
});

test('首页：点击「立即加入挑战」调用 joinChallenge，成功后更新视图并 toast；防重复点击', async function () {
  let joinCalls = 0;
  const ctx = createHome({
    getProgress: function () { return Promise.resolve({ data: fixtures.makeNotJoined(), error: null }); },
    joinChallenge: function () {
      joinCalls += 1;
      return Promise.resolve({ data: fixtures.makeView(), error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.primaryAction, 'join');

  ctx.page.onPrimary();
  await harness.flushPromises();
  assert.equal(joinCalls, 1);
  assert.equal(ctx.page.data.joined, true);
  assert.equal(ctx.page.data.primaryAction, 'start');
  assert.ok(ctx.mock.calls.toasts.indexOf('加入成功，今天开赛') >= 0);

  // 进行中状态的 submitting 守卫：重复点击不再发请求
  ctx.page.data.submitting = true;
  ctx.page.onJoin();
  await harness.flushPromises();
  assert.equal(joinCalls, 1);
});

test('首页：加入失败提示错误且不改变界面', async function () {
  const ctx = createHome({
    getProgress: function () { return Promise.resolve({ data: fixtures.makeNotJoined(), error: null }); },
    joinChallenge: function () { return Promise.resolve({ data: null, error: { message: '服务繁忙' } }); }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onPrimary();
  await harness.flushPromises();
  assert.equal(ctx.page.data.joined, false);
  assert.equal(ctx.page.data.submitting, false);
  assert.ok(ctx.mock.calls.toasts.indexOf('服务繁忙') >= 0);
});

test('首页：主按钮与「查看挑战进度」的页面跳转', async function () {
  const ctx = createHome();
  ctx.page.onShow();
  await harness.flushPromises();

  // 今日未打卡 → 每日训练页（带 todayIndex）
  ctx.page.onPrimary();
  assert.equal(ctx.mock.calls.navigateTo[ctx.mock.calls.navigateTo.length - 1], '/pages/training/training?dayIndex=4');

  // 已完成 → 完成页
  ctx.page.applyView(fixtures.makeView({ progress: fixtures.makeProgress({ status: 'completed', todayChecked: true }) }));
  ctx.page.onPrimary();
  assert.equal(ctx.mock.calls.navigateTo[ctx.mock.calls.navigateTo.length - 1], '/pages/complete/complete');

  ctx.page.onProgress();
  assert.equal(ctx.mock.calls.navigateTo[ctx.mock.calls.navigateTo.length - 1], '/pages/progress/progress');
});

test('首页：点击「开启每日提醒」在同步栈请求订阅；授权成功记录额度并刷新，拒绝则提示', async function () {
  const prevTemplate = config.subscribeTemplateId;
  config.subscribeTemplateId = 'TPL_TEST';
  try {
    let subscribeCount = 0;
    const ctx = createHome({
      subscribeResult: 'accept',
      getProgress: function () { return Promise.resolve({ data: fixtures.makeView(), error: null }); },
      recordSubscribe: function (count) {
        subscribeCount = count;
        return Promise.resolve({
          data: fixtures.makeView({ progress: fixtures.makeProgress({ remindQuota: 1, remindFallback: false }) }),
          error: null
        });
      }
    });
    ctx.page.onShow();
    await harness.flushPromises();

    ctx.page.onRemind();
    await harness.flushPromises();
    assert.equal(ctx.mock.calls.subscribeCalls.length, 1);
    assert.deepEqual(ctx.mock.calls.subscribeCalls[0], ['TPL_TEST']);
    assert.equal(subscribeCount, 1);
    assert.equal(ctx.page.data.submitting, false);
    assert.equal(ctx.page.data.subscribing, false);
    assert.equal(ctx.page.data.remindText, '当前剩余提醒额度 1 次');
    assert.ok(ctx.mock.calls.toasts.indexOf('提醒额度已增加') >= 0);

    // 拒绝授权：不调用 recordSubscribe，提示未开启
    let rejectRecordCalls = 0;
    const ctx2 = createHome({
      subscribeResult: 'reject',
      getProgress: function () { return Promise.resolve({ data: fixtures.makeView(), error: null }); },
      recordSubscribe: function () {
        rejectRecordCalls += 1;
        return Promise.resolve({ data: null, error: null });
      }
    });
    ctx2.page.onShow();
    await harness.flushPromises();
    ctx2.page.onRemind();
    await harness.flushPromises();
    assert.equal(ctx2.mock.calls.subscribeCalls.length, 1);
    assert.equal(rejectRecordCalls, 0);
    assert.ok(ctx2.mock.calls.toasts.indexOf('未开启提醒，可稍后续订') >= 0);
  } finally {
    config.subscribeTemplateId = prevTemplate;
  }
});

test('首页：未配置订阅模板时不发起订阅请求', async function () {
  const prevTemplate = config.subscribeTemplateId;
  config.subscribeTemplateId = '';
  try {
    let recordCalls = 0;
    const ctx = createHome({
      getProgress: function () { return Promise.resolve({ data: fixtures.makeView(), error: null }); },
      recordSubscribe: function () {
        recordCalls += 1;
        return Promise.resolve({ data: null, error: null });
      }
    });
    ctx.page.onShow();
    await harness.flushPromises();
    ctx.page.onRemind();
    await harness.flushPromises();
    assert.equal(ctx.mock.calls.subscribeCalls.length, 0);
    assert.equal(recordCalls, 0);
    assert.ok(ctx.mock.calls.toasts.indexOf('未开启提醒，可稍后续订') >= 0);
  } finally {
    config.subscribeTemplateId = prevTemplate;
  }
});
