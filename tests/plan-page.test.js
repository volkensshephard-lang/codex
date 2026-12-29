'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const api = require('../miniprogram/utils/api');

const PLAN_PAGE = path.resolve(__dirname, '../miniprogram/pages/plan/plan.js');

function defaultProfile() {
  return { goal: '增肌', gear: ['健身房'], restSec: 90, currentPlanId: 'p1', onboarded: true };
}

function createPlan(config) {
  const cfg = config || {};
  const mock = harness.createWxMock();
  harness.installGlobals(mock.wx);
  api.getProfile = cfg.getProfile || function () {
    return Promise.resolve({ data: { profile: defaultProfile() }, error: null });
  };
  api.updateProfile = cfg.updateProfile || function (patch) {
    return Promise.resolve({
      data: { profile: Object.assign(defaultProfile(), patch) },
      error: null
    });
  };
  const def = harness.loadPageDefinition(PLAN_PAGE);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock };
}

test('计划页：未完成首次引导时跳转引导页', async function () {
  const ctx = createPlan({
    getProfile: function () {
      return Promise.resolve({ data: { profile: null }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.deepEqual(ctx.mock.calls.reLaunch, ['/pages/onboarding/onboarding']);
  assert.equal(ctx.page.data.status, 'loading');
});

test('计划页：按目标加载计划列表，当前计划带选中标记与动作预览', async function () {
  const ctx = createPlan();
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.equal(d.goal, '增肌');
  assert.equal(d.currentPlanId, 'p1');
  assert.deepEqual(d.planList.map(function (p) { return p.id; }), ['p1', 'p2']);

  const p1 = d.planList[0];
  assert.equal(p1.isCurrent, true);
  assert.equal(p1.name, '增肌入门 · 三分化');
  assert.equal(p1.days, '每周 3 天');
  assert.equal(p1.mins, '约 60 分钟');
  assert.equal(p1.countText, '共 4 个动作');
  assert.equal(p1.preview, '杠铃深蹲 · 平板卧推 · 高位下拉 · 哑铃弯举');
  assert.equal(p1.expanded, false);
  assert.equal(p1.exercises.length, 4);
  assert.equal(p1.exercises[0].name, '杠铃深蹲');
  assert.equal(p1.exercises[0].target, '4 组 × 8–12 次');

  const p2 = d.planList[1];
  assert.equal(p2.isCurrent, false);
  assert.equal(p2.countText, '共 3 个动作');
});

test('计划页：切换目标筛选、展开/收起动作与查看动作说明', async function () {
  const ctx = createPlan();
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onPickGoal({ currentTarget: { dataset: { goal: '减脂' } } });
  assert.equal(ctx.page.data.goal, '减脂');
  assert.deepEqual(ctx.page.data.planList.map(function (p) { return p.id; }), ['p3']);
  const p3 = ctx.page.data.planList[0];
  assert.equal(p3.isCurrent, false);
  assert.equal(p3.countText, '共 3 个动作');

  ctx.page.onToggleExpand({ currentTarget: { dataset: { id: 'p3' } } });
  assert.equal(ctx.page.data.planList[0].expanded, true);
  assert.equal(ctx.page.data.planList[0].exercises.length, 3);

  ctx.page.onShowTip({ currentTarget: { dataset: { plan: 'p3', idx: 1 } } });
  assert.equal(ctx.page.data.sheet.show, true);
  assert.equal(ctx.page.data.sheet.name, '俯卧撑');
  assert.match(ctx.page.data.sheet.tip, /身体保持一条直线/);
  ctx.page.onCloseSheet();
  assert.equal(ctx.page.data.sheet.show, false);

  // 无效索引不弹抽屉
  ctx.page.onShowTip({ currentTarget: { dataset: { plan: 'p3', idx: 9 } } });
  assert.equal(ctx.page.data.sheet.show, false);

  ctx.page.onToggleExpand({ currentTarget: { dataset: { id: 'p3' } } });
  assert.equal(ctx.page.data.planList[0].expanded, false);

  // 切换目标会收起已展开的计划
  ctx.page.onPickGoal({ currentTarget: { dataset: { goal: '基础体能' } } });
  assert.deepEqual(ctx.page.data.planList.map(function (p) { return p.id; }), ['p4']);
});

test('计划页：使用计划需二次确认，确认后只提交 currentPlanId 并刷新选中标记', async function () {
  const calls = [];
  const ctx = createPlan({
    updateProfile: function (patch) {
      calls.push(harness.clone(patch));
      return Promise.resolve({
        data: { profile: Object.assign(defaultProfile(), patch) },
        error: null
      });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onAskUse({ currentTarget: { dataset: { id: 'p2' } } });
  assert.equal(ctx.page.data.confirm.show, true);
  assert.equal(ctx.page.data.confirm.planId, 'p2');
  assert.match(ctx.page.data.confirm.title, /增肌进阶 · 推拉腿/);
  assert.match(ctx.page.data.confirm.body, /历史训练记录会保留/);
  assert.equal(calls.length, 0);

  ctx.page.onCancelUse();
  assert.equal(ctx.page.data.confirm.show, false);
  assert.equal(calls.length, 0);

  ctx.page.onAskUse({ currentTarget: { dataset: { id: 'p2' } } });
  ctx.page.onConfirmUse();
  assert.equal(ctx.page.data.switching, true);
  await harness.flushPromises();

  assert.deepEqual(calls, [{ currentPlanId: 'p2' }]);
  assert.equal(ctx.page.data.switching, false);
  assert.equal(ctx.page.data.confirm.show, false);
  assert.equal(ctx.page.data.currentPlanId, 'p2');
  const p2 = ctx.page.data.planList.find(function (p) { return p.id === 'p2'; });
  const p1 = ctx.page.data.planList.find(function (p) { return p.id === 'p1'; });
  assert.equal(p2.isCurrent, true);
  assert.equal(p1.isCurrent, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '已切换到「增肌进阶 · 推拉腿」');

  // 已选中的计划不再出现「使用此计划」入口（isCurrent 为 true）
  assert.equal(ctx.page.data.planList.find(function (p) { return p.id === 'p2'; }).isCurrent, true);
});

test('计划页：切换失败保留原计划并提示，且请求期间不重复提交', async function () {
  let resolveCall = null;
  let calls = 0;
  const ctx = createPlan({
    updateProfile: function () {
      calls += 1;
      return new Promise(function (resolve) { resolveCall = resolve; });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onAskUse({ currentTarget: { dataset: { id: 'p2' } } });
  ctx.page.onConfirmUse();
  ctx.page.onConfirmUse();
  assert.equal(calls, 1);
  assert.equal(ctx.page.data.switching, true);

  resolveCall({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
  await harness.flushPromises();

  assert.equal(ctx.page.data.switching, false);
  assert.equal(ctx.page.data.currentPlanId, 'p1');
  assert.equal(ctx.page.data.confirm.show, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '网络异常');
  assert.equal(ctx.page.data.planList.find(function (p) { return p.id === 'p1'; }).isCurrent, true);
  assert.equal(ctx.page.data.planList.find(function (p) { return p.id === 'p2'; }).isCurrent, false);
});

test('计划页：加载失败显示错误态，重试成功后恢复列表', async function () {
  let fail = true;
  const ctx = createPlan({
    getProfile: function () {
      if (fail) return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
      return Promise.resolve({ data: { profile: defaultProfile() }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'error');

  fail = false;
  ctx.page.onRetry();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.planList.length, 2);
});
