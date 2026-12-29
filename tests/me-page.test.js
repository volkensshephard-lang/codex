'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const api = require('../miniprogram/utils/api');
const config = require('../miniprogram/utils/config');

const ME_PAGE = path.resolve(__dirname, '../miniprogram/pages/me/me.js');

function defaultProfile() {
  return { goal: '增肌', gear: ['健身房', '哑铃'], restSec: 90, currentPlanId: 'p1', onboarded: true };
}

function createMe(cfg) {
  const mock = harness.createWxMock();
  harness.installGlobals(mock.wx);
  let profile = cfg && Object.prototype.hasOwnProperty.call(cfg, 'profile') ? cfg.profile : defaultProfile();
  const updateCalls = [];
  api.getProfile = (cfg && cfg.getProfile) || function () {
    return Promise.resolve({ data: { profile: profile ? harness.clone(profile) : null }, error: null });
  };
  api.updateProfile = (cfg && cfg.updateProfile) || function (patch) {
    updateCalls.push(harness.clone(patch));
    profile = Object.assign({}, profile, patch);
    return Promise.resolve({ data: { profile: harness.clone(profile) }, error: null });
  };
  api.deleteAllWorkouts = (cfg && cfg.deleteAllWorkouts) || function () {
    return Promise.resolve({ data: { removed: 3 }, error: null });
  };
  const def = harness.loadPageDefinition(ME_PAGE);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock, updateCalls: updateCalls };
}

test('个人中心：展示资料摘要、版本号与各设置项当前值', async function () {
  const ctx = createMe();
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.equal(d.goalText, '增肌');
  assert.equal(d.gearText, '健身房 / 哑铃');
  assert.equal(d.restText, '90 秒');
  assert.equal(d.planText, '增肌入门 · 三分化');
  assert.equal(d.version, config.appVersion);
});

test('个人中心：无器械或未选计划时显示占位文案；未引导用户跳引导页', async function () {
  const ctx = createMe({
    profile: { goal: '基础体能', gear: [], restSec: 60, currentPlanId: null, onboarded: true }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.gearText, '未设置');
  assert.equal(ctx.page.data.restText, '60 秒');
  assert.equal(ctx.page.data.planText, '未选择');

  const guide = createMe({
    getProfile: function () {
      return Promise.resolve({ data: { profile: { onboarded: false } }, error: null });
    }
  });
  guide.page.onShow();
  await harness.flushPromises();
  assert.deepEqual(guide.mock.calls.reLaunch, ['/pages/onboarding/onboarding']);
});

test('个人中心：目标单选、器械多选、休息时长单选均持久化并刷新界面', async function () {
  const ctx = createMe();
  ctx.page.onShow();
  await harness.flushPromises();

  // 训练目标：单选
  ctx.page.onOpenGoal();
  assert.equal(ctx.page.data.sheet.show, true);
  assert.equal(ctx.page.data.sheet.kind, 'goal');
  assert.equal(ctx.page.data.sheet.multi, false);
  assert.deepEqual(ctx.page.data.sheet.options.map(function (o) { return o.value; }), ['增肌', '减脂', '基础体能']);
  assert.equal(ctx.page.data.sheet.options[0].checked, true);
  assert.equal(ctx.page.data.sheet.options[1].checked, false);
  ctx.page.onCloseSheet();
  assert.equal(ctx.page.data.sheet.show, false);

  ctx.page.onOpenGoal();
  ctx.page.onSheetConfirm({ detail: { values: [] } });
  assert.equal(ctx.updateCalls.length, 0);
  ctx.page.onSheetConfirm({ detail: { values: ['减脂'] } });
  await harness.flushPromises();
  assert.deepEqual(ctx.updateCalls, [{ goal: '减脂' }]);
  assert.equal(ctx.page.data.goalText, '减脂');
  assert.equal(ctx.page.data.sheet.show, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '已保存');

  // 器械条件：多选，空选拒绝
  ctx.page.onOpenGear();
  assert.equal(ctx.page.data.sheet.kind, 'gear');
  assert.equal(ctx.page.data.sheet.multi, true);
  assert.equal(ctx.page.data.sheet.options.find(function (o) { return o.value === '健身房'; }).checked, true);
  assert.equal(ctx.page.data.sheet.options.find(function (o) { return o.value === '自重'; }).checked, false);
  ctx.page.onSheetConfirm({ detail: { values: [] } });
  assert.equal(ctx.updateCalls.length, 1);
  assert.equal(ctx.mock.calls.toasts.pop(), '至少选择一项器械条件');
  assert.equal(ctx.page.data.sheet.show, true);

  ctx.page.onSheetConfirm({ detail: { values: ['自重', '哑铃'] } });
  await harness.flushPromises();
  assert.deepEqual(ctx.updateCalls[1], { gear: ['自重', '哑铃'] });
  assert.equal(ctx.page.data.gearText, '自重 / 哑铃');
  assert.equal(ctx.page.data.sheet.show, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '已保存');

  // 默认休息时长：单选
  ctx.page.onOpenRest();
  assert.equal(ctx.page.data.sheet.kind, 'rest');
  assert.deepEqual(ctx.page.data.sheet.options.map(function (o) { return o.value; }), [60, 90, 120]);
  assert.equal(ctx.page.data.sheet.options.find(function (o) { return o.value === 90; }).checked, true);
  ctx.page.onSheetConfirm({ detail: { values: [120] } });
  await harness.flushPromises();
  assert.deepEqual(ctx.updateCalls[2], { restSec: 120 });
  assert.equal(ctx.page.data.restText, '120 秒');
  assert.equal(ctx.page.data.planText, '增肌入门 · 三分化');
});

test('个人中心：设置保存失败时提示错误、保留原值且抽屉不关闭', async function () {
  const ctx = createMe({
    updateProfile: function () {
      return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onOpenRest();
  ctx.page.onSheetConfirm({ detail: { values: [60] } });
  await harness.flushPromises();
  assert.equal(ctx.page.data.restText, '90 秒');
  assert.equal(ctx.page.data.sheet.show, true);
  assert.equal(ctx.mock.calls.toasts.pop(), '网络异常');
});

test('个人中心：删除全部记录需两步确认（第二步输入「删除」），成功后提示', async function () {
  let removeCalls = 0;
  const ctx = createMe({
    deleteAllWorkouts: function () {
      removeCalls += 1;
      return Promise.resolve({ data: { removed: 5 }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.showWipe1, false);
  assert.equal(ctx.page.data.showWipe2, false);

  ctx.page.onAskWipe1();
  assert.equal(ctx.page.data.showWipe1, true);
  ctx.page.onCancelWipe1();
  assert.equal(ctx.page.data.showWipe1, false);
  assert.equal(ctx.page.data.showWipe2, false);

  ctx.page.onAskWipe1();
  ctx.page.onConfirmWipe1();
  assert.equal(ctx.page.data.showWipe1, false);
  assert.equal(ctx.page.data.showWipe2, true);
  assert.equal(removeCalls, 0);
  ctx.page.onCancelWipe2();
  assert.equal(ctx.page.data.showWipe2, false);
  assert.equal(removeCalls, 0);

  ctx.page.onAskWipe1();
  ctx.page.onConfirmWipe1();
  ctx.page.onConfirmWipe2();
  assert.equal(ctx.page.data.wiping, true);
  ctx.page.onConfirmWipe2();
  await harness.flushPromises();
  assert.equal(removeCalls, 1);
  assert.equal(ctx.page.data.wiping, false);
  assert.equal(ctx.page.data.showWipe2, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '全部记录已删除');
});

test('个人中心：删除全部失败时提示错误并关闭确认框，复位 wiping', async function () {
  const ctx = createMe({
    deleteAllWorkouts: function () {
      return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '删除失败，请稍后重试' } });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  ctx.page.onAskWipe1();
  ctx.page.onConfirmWipe1();
  ctx.page.onConfirmWipe2();
  await harness.flushPromises();
  assert.equal(ctx.page.data.wiping, false);
  assert.equal(ctx.page.data.showWipe2, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '删除失败，请稍后重试');
});

test('个人中心：数据用途说明、去计划页、加载失败重试', async function () {
  let attempts = 0;
  const base = { goal: '增肌', gear: ['自重'], restSec: 60, currentPlanId: null, onboarded: true };
  const ctx = createMe({
    getProfile: function () {
      attempts += 1;
      if (attempts === 1) return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
      return Promise.resolve({ data: { profile: harness.clone(base) }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'error');

  ctx.page.onRetry();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.gearText, '自重');
  assert.equal(ctx.page.data.restText, '60 秒');
  assert.equal(ctx.page.data.planText, '未选择');

  ctx.page.onGoPlan();
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/plan/plan']);

  ctx.page.onOpenInfo();
  assert.equal(ctx.page.data.info.show, true);
  assert.equal(ctx.page.data.info.title, '数据用途说明');
  assert.match(ctx.page.data.info.body, /微信登录身份隔离/);
  ctx.page.onCloseInfo();
  assert.equal(ctx.page.data.info.show, false);
});
