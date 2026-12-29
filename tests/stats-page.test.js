'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const api = require('../miniprogram/utils/api');
const statsUtil = require('../miniprogram/utils/stats');
const format = require('../miniprogram/utils/format');

const STATS_PAGE = path.resolve(__dirname, '../miniprogram/pages/stats/stats.js');

function createStats(config) {
  const cfg = config || {};
  const mock = harness.createWxMock();
  harness.installGlobals(mock.wx);
  api.listWorkouts = cfg.listWorkouts || function () {
    return Promise.resolve({ data: { workouts: [] }, error: null });
  };
  const def = harness.loadPageDefinition(STATS_PAGE);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock };
}

function sampleWorkouts() {
  const now = Date.now();
  return [
    { id: 'w_new', planId: 'p1', planName: '增肌入门 · 三分化', startedAt: now - 1000, durationMin: 45, doneSets: 4, volume: 1600, exercises: [] },
    { id: 'w_old', planId: 'p4', planName: '基础体能 · 自重入门', startedAt: now - 2 * 3600 * 1000, durationMin: 30, doneSets: 3, volume: 800, exercises: [] }
  ];
}

function manyWorkouts(n) {
  const now = Date.now();
  const list = [];
  for (let i = 0; i < n; i += 1) {
    list.push({ id: 'w_' + i, planName: '训练', startedAt: now - i * 1000, durationMin: 20, doneSets: 1, volume: 10, exercises: [] });
  }
  return list;
}

function deferred() {
  let resolve;
  const promise = new Promise(function (res) { resolve = res; });
  return { promise: promise, resolve: resolve };
}

test('统计页：加载记录后渲染概览、近 7 天趋势与历史列表', async function () {
  const now = Date.now();
  const workouts = sampleWorkouts();
  const ctx = createStats({
    listWorkouts: function () {
      return Promise.resolve({ data: { workouts: harness.clone(workouts) }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  const expectedOverview = statsUtil.buildOverview(workouts, now);
  assert.equal(d.status, 'ready');
  assert.equal(d.range, '7d');
  assert.equal(d.overview.weekCount, expectedOverview.weekCount);
  assert.equal(d.overview.weekVolumeText, format.formatNumber(expectedOverview.weekVolume));
  assert.equal(d.overview.streakWeeks, expectedOverview.streakWeeks);
  assert.equal(d.bars.length, 7);
  assert.equal(d.trendEmpty, false);
  assert.equal(d.summaryText, '近 7 天训练 2 次，总训练量 2,400 kg');
  assert.equal(d.history.length, 2);
  assert.equal(d.historyLimited, false);
  assert.equal(d.history[0].id, 'w_new');
  assert.equal(d.history[0].dateText, '今天');
  assert.equal(d.history[0].planName, '增肌入门 · 三分化');
  assert.equal(d.history[0].metaText, '4 组 · 45 分钟');
  assert.equal(d.history[0].volumeText, '1,600 kg');
  assert.equal(d.history[1].id, 'w_old');
  assert.equal(d.history[1].volumeText, '800 kg');

  // 切换近 30 天：6 个 5 天聚合柱
  ctx.page.onPickRange({ currentTarget: { dataset: { range: '30d' } } });
  assert.equal(ctx.page.data.range, '30d');
  assert.equal(ctx.page.data.bars.length, 6);
  assert.equal(ctx.page.data.summaryText, '近 30 天训练 2 次，总训练量 2,400 kg');
  assert.equal(ctx.page.data.history.length, 2);

  // 重复点击同一范围不改变结果
  ctx.page.onPickRange({ currentTarget: { dataset: { range: '30d' } } });
  assert.equal(ctx.page.data.range, '30d');
  assert.equal(ctx.page.data.bars.length, 6);

  ctx.page.onTapHistory({ currentTarget: { dataset: { id: 'w_new' } } });
  assert.deepEqual(ctx.mock.calls.navigateTo, ['/pages/history-detail/history-detail?id=w_new']);
});

test('统计页：无记录时显示整页空状态并引导去计划页', async function () {
  const ctx = createStats();
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.deepEqual(d.history, []);
  assert.deepEqual(d.bars, []);
  assert.equal(d.historyLimited, false);
  assert.equal(d.trendEmpty, false);

  ctx.page.onGoPlan();
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/plan/plan']);
});

test('统计页：所选范围无记录时显示局部空状态，概览与历史保留', async function () {
  const old = Date.now() - 40 * 24 * 3600 * 1000;
  const workouts = [
    { id: 'w_ancient', planName: '增肌入门 · 三分化', startedAt: old, durationMin: 40, doneSets: 4, volume: 900, exercises: [] }
  ];
  const ctx = createStats({
    listWorkouts: function () {
      return Promise.resolve({ data: { workouts: harness.clone(workouts) }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.equal(d.trendEmpty, true);
  assert.equal(d.summaryText, '近 7 天训练 0 次，总训练量 0 kg');
  assert.equal(d.bars.length, 7);
  assert.equal(d.history.length, 1);
  assert.equal(d.history[0].id, 'w_ancient');
  assert.equal(d.historyLimited, false);

  ctx.page.onPickRange({ currentTarget: { dataset: { range: '30d' } } });
  assert.equal(ctx.page.data.trendEmpty, true);
  assert.equal(ctx.page.data.summaryText, '近 30 天训练 0 次，总训练量 0 kg');
});

test('统计页：每次 onShow 重新拉取，历史修改/删除后统计同步', async function () {
  let list = sampleWorkouts();
  const ctx = createStats({
    listWorkouts: function () {
      return Promise.resolve({ data: { workouts: harness.clone(list) }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.history.length, 2);
  assert.equal(ctx.page.data.summaryText, '近 7 天训练 2 次，总训练量 2,400 kg');

  // 模拟在历史详情删除一条后返回
  list = [list[0]];
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.history.length, 1);
  assert.equal(ctx.page.data.summaryText, '近 7 天训练 1 次，总训练量 1,600 kg');

  // 模拟修改记录训练量后返回
  list = [Object.assign({}, list[0], { volume: 2000 })];
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.history[0].volumeText, '2,000 kg');
  assert.equal(ctx.page.data.summaryText, '近 7 天训练 1 次，总训练量 2,000 kg');
});

test('统计页：加载失败显示错误态并可重试', async function () {
  let fail = true;
  const workouts = sampleWorkouts();
  const ctx = createStats({
    listWorkouts: function () {
      if (fail) return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
      return Promise.resolve({ data: { workouts: workouts }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'error');

  fail = false;
  ctx.page.onRetry();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.history.length, 2);
});

test('统计页：返回 200 条记录时展示上限提示，不足 200 条不提示', async function () {
  const full = manyWorkouts(200);
  const ctxFull = createStats({
    listWorkouts: function () {
      return Promise.resolve({ data: { workouts: full }, error: null });
    }
  });
  ctxFull.page.onShow();
  await harness.flushPromises();
  assert.equal(ctxFull.page.data.history.length, 200);
  assert.equal(ctxFull.page.data.historyLimited, true);

  const less = manyWorkouts(199);
  const ctxLess = createStats({
    listWorkouts: function () {
      return Promise.resolve({ data: { workouts: less }, error: null });
    }
  });
  ctxLess.page.onShow();
  await harness.flushPromises();
  assert.equal(ctxLess.page.data.history.length, 199);
  assert.equal(ctxLess.page.data.historyLimited, false);
});

test('统计页：连续 onShow 时只采纳最后一次请求，较早响应晚到不覆盖新结果', async function () {
  const first = deferred();
  const second = deferred();
  let call = 0;
  const ctx = createStats({
    listWorkouts: function () {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    }
  });
  ctx.page.onShow();
  ctx.page.onShow();
  assert.equal(call, 2);

  const newer = [
    { id: 'w_second', planName: '增肌入门 · 三分化', startedAt: Date.now() - 1000, durationMin: 30, doneSets: 2, volume: 500, exercises: [] }
  ];
  second.resolve({ data: { workouts: newer }, error: null });
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.history.length, 1);
  assert.equal(ctx.page.data.history[0].id, 'w_second');

  // 较早请求晚到：必须被丢弃，不能覆盖较新的结果
  first.resolve({ data: { workouts: sampleWorkouts() }, error: null });
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.history.length, 1);
  assert.equal(ctx.page.data.history[0].id, 'w_second');
});
