'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const api = require('../miniprogram/utils/api');

const ONBOARDING_PAGE = path.resolve(__dirname, '../miniprogram/pages/onboarding/onboarding.js');

function createOnboarding(config) {
  const cfg = config || {};
  const mock = harness.createWxMock();
  harness.installGlobals(mock.wx);
  api.getProfile = cfg.getProfile || function () {
    return Promise.resolve({ data: { profile: null }, error: null });
  };
  api.updateProfile = cfg.updateProfile || function (patch) {
    return Promise.resolve({
      data: { profile: Object.assign({ goal: '增肌', onboarded: true }, patch) },
      error: null
    });
  };
  const def = harness.loadPageDefinition(ONBOARDING_PAGE);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock };
}

test('首次引导：已引导用户直接回首页，停留在第一步', async function () {
  const ctx = createOnboarding({
    getProfile: function () {
      return Promise.resolve({ data: { profile: { goal: '增肌', onboarded: true } }, error: null });
    }
  });
  ctx.page.onLoad();
  assert.equal(ctx.page.data.step, 1);
  await harness.flushPromises();
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/home/home']);
  assert.equal(ctx.page.data.step, 1);
});

test('首次引导：第一步进入第二步，预选已有目标，提交后写 onboarded 并进入计划页', async function () {
  const calls = [];
  const ctx = createOnboarding({
    getProfile: function () {
      return Promise.resolve({ data: { profile: { goal: '减脂', onboarded: false } }, error: null });
    },
    updateProfile: function (patch) {
      calls.push(harness.clone(patch));
      return Promise.resolve({ data: { profile: { goal: patch.goal, onboarded: true } }, error: null });
    }
  });
  ctx.page.onLoad();
  await harness.flushPromises();
  assert.equal(ctx.page.data.step, 1);
  assert.equal(ctx.page.data.selectedGoal, '减脂');
  assert.deepEqual(ctx.page.data.goals, ['增肌', '减脂', '基础体能']);

  ctx.page.onStart();
  assert.equal(ctx.page.data.step, 2);

  ctx.page.onPickGoal({ currentTarget: { dataset: { goal: '基础体能' } } });
  assert.equal(ctx.page.data.selectedGoal, '基础体能');

  ctx.page.onSubmit();
  assert.equal(ctx.page.data.submitting, true);
  await harness.flushPromises();

  assert.deepEqual(calls, [{ goal: '基础体能', onboarded: true }]);
  assert.equal(ctx.page.data.submitting, false);
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/plan/plan']);
});

test('首次引导：未选目标提交时提示且不调用云函数', async function () {
  let updateCalls = 0;
  const ctx = createOnboarding({
    updateProfile: function () {
      updateCalls += 1;
      return Promise.resolve({ data: { profile: {} }, error: null });
    }
  });
  ctx.page.onLoad();
  await harness.flushPromises();
  ctx.page.onStart();
  ctx.page.onSubmit();
  assert.equal(updateCalls, 0);
  assert.equal(ctx.page.data.step, 2);
  assert.equal(ctx.page.data.submitting, false);
  assert.equal(ctx.mock.calls.toasts.pop(), '先选择一个训练目标');
  assert.deepEqual(ctx.mock.calls.switchTabs, []);
});

test('首次引导：提交期间防重复点击，保存失败提示并留在第二步', async function () {
  let resolveCall = null;
  let updateCalls = 0;
  const ctx = createOnboarding({
    updateProfile: function () {
      updateCalls += 1;
      return new Promise(function (resolve) { resolveCall = resolve; });
    }
  });
  ctx.page.onLoad();
  await harness.flushPromises();
  ctx.page.onStart();
  ctx.page.onPickGoal({ currentTarget: { dataset: { goal: '增肌' } } });

  ctx.page.onSubmit();
  ctx.page.onSubmit();
  assert.equal(updateCalls, 1);
  assert.equal(ctx.page.data.submitting, true);

  resolveCall({ data: null, error: { code: 'NETWORK', message: '保存失败，请重试' } });
  await harness.flushPromises();
  assert.equal(ctx.page.data.submitting, false);
  assert.equal(ctx.page.data.step, 2);
  assert.equal(ctx.mock.calls.toasts.pop(), '保存失败，请重试');
  assert.deepEqual(ctx.mock.calls.switchTabs, []);
});

test('首次引导：读取资料失败不影响引导流程', async function () {
  const ctx = createOnboarding({
    getProfile: function () {
      return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
    }
  });
  ctx.page.onLoad();
  await harness.flushPromises();
  assert.equal(ctx.page.data.step, 1);
  assert.equal(ctx.page.data.selectedGoal, '');
  assert.deepEqual(ctx.mock.calls.switchTabs, []);
  assert.deepEqual(ctx.mock.calls.reLaunch, []);
});
