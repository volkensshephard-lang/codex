'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const harness = require('./helpers/page-harness');
const draftUtil = require('../miniprogram/utils/draft');
const plans = require('../miniprogram/utils/plans');
const api = require('../miniprogram/utils/api');

const HOME_PAGE = path.resolve(__dirname, '../miniprogram/pages/home/home.js');
const STORAGE_KEY = 'training_draft_v1';

function createHome(config) {
  const cfg = config || {};
  const mock = harness.createWxMock(cfg.storage || {});
  const app = harness.installGlobals(mock.wx);
  api.getProfile = cfg.getProfile || function () {
    return Promise.resolve({ data: { profile: { goal: '增肌', currentPlanId: 'p1', onboarded: true, restSec: 90 } }, error: null });
  };
  api.listWorkouts = cfg.listWorkouts || function () {
    return Promise.resolve({ data: { workouts: [] }, error: null });
  };
  const def = harness.loadPageDefinition(HOME_PAGE);
  const page = harness.createPageInstance(def);
  return { page: page, mock: mock, app: app };
}

test('首页：无计划时进入空状态，本周打卡条仍可用', async function () {
  const ctx = createHome({
    getProfile: function () {
      return Promise.resolve({ data: { profile: { goal: '减脂', currentPlanId: null, onboarded: true } }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.todayPlan, null);
  assert.equal(ctx.page.data.hasDraft, false);
  assert.equal(ctx.page.data.weekCount, 0);
  assert.equal(ctx.page.data.weekDays.length, 7);
  assert.deepEqual(ctx.page.data.recent, []);
  assert.match(ctx.page.data.dateText, /月.*日 星期/);
  assert.ok(ctx.page.data.greetingText.length > 0);
});

test('首页：有当前计划、近期记录与草稿时正确汇总', async function () {
  const draft = draftUtil.createDraft(plans.findPlan('p1'));
  draft.exercises[0].sets[0] = { kg: '60', reps: '10', done: true };
  const now = Date.now();
  const ctx = createHome({
    storage: { [STORAGE_KEY]: draft },
    listWorkouts: function () {
      return Promise.resolve({
        data: {
          workouts: [
            { id: 'w_2', planName: '增肌入门 · 三分化', startedAt: now - 1000, durationMin: 40, doneSets: 5, volume: 1800, exercises: [] },
            { id: 'w_1', planName: '增肌入门 · 三分化', startedAt: now - 86400000, durationMin: 35, doneSets: 4, volume: 1200, exercises: [] }
          ]
        },
        error: null
      });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();

  const d = ctx.page.data;
  assert.equal(d.status, 'ready');
  assert.equal(d.todayPlan.id, 'p1');
  assert.equal(d.todayPlan.name, '增肌入门 · 三分化');
  assert.match(d.todayPlan.summary, /杠铃深蹲/);
  assert.equal(d.hasDraft, true);
  assert.equal(d.draftPlanName, '增肌入门 · 三分化');
  assert.equal(d.draftDoneSets, 1);
  assert.equal(d.weekCount >= 1, true);
  assert.equal(d.recent.length, 2);
  assert.equal(d.recent[0].id, 'w_2');
  assert.equal(d.recent[0].dateText, '今天');
  assert.equal(d.recent[0].volumeText, '1,800 kg');
  assert.equal(d.recent[0].setsText, '5 组');

  ctx.page.onTapRecent({ currentTarget: { dataset: { id: 'w_2' } } });
  assert.deepEqual(ctx.mock.calls.navigateTo, ['/pages/history-detail/history-detail?id=w_2']);
});

test('首页：继续训练携带 freshDraft=false 标记；放弃草稿需确认并清理', async function () {
  const draft = draftUtil.createDraft(plans.findPlan('p1'));
  const ctx = createHome({ storage: { [STORAGE_KEY]: draft } });
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onContinue();
  assert.equal(ctx.app.globalData.freshDraft, false);
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/record/record']);

  ctx.page.onAskAbandon();
  assert.equal(ctx.page.data.showAbandon, true);
  ctx.page.onCancelAbandon();
  assert.equal(ctx.page.data.showAbandon, false);
  assert.ok(ctx.mock.storage[STORAGE_KEY]);

  ctx.page.onAskAbandon();
  ctx.page.onConfirmAbandon();
  assert.equal(ctx.page.data.showAbandon, false);
  assert.equal(ctx.page.data.hasDraft, false);
  assert.equal(ctx.mock.storage[STORAGE_KEY], undefined);
  assert.equal(ctx.mock.calls.toasts.pop(), '已放弃本次训练');
});

test('首页：开始训练新建草稿并跳转记录页；已有草稿时不覆盖', async function () {
  const ctx = createHome({});
  ctx.page.onShow();
  await harness.flushPromises();

  ctx.page.onStart();
  const saved = ctx.mock.storage[STORAGE_KEY];
  assert.ok(saved);
  assert.equal(saved.planId, 'p1');
  assert.equal(saved.exercises.length, 4);
  assert.match(saved.clientId, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(ctx.app.globalData.freshDraft, true);
  assert.deepEqual(ctx.mock.calls.switchTabs, ['/pages/record/record']);

  // 已有草稿时再次点开始训练，不覆盖原 clientId 与已填内容
  saved.exercises[0].sets[0] = { kg: '70', reps: '6', done: true };
  ctx.mock.storage[STORAGE_KEY] = harness.clone(saved);
  ctx.app.globalData.freshDraft = false;
  ctx.page.onStart();
  assert.equal(ctx.mock.storage[STORAGE_KEY].clientId, saved.clientId);
  assert.deepEqual(ctx.mock.storage[STORAGE_KEY].exercises[0].sets[0], { kg: '70', reps: '6', done: true });
  assert.equal(ctx.app.globalData.freshDraft, true);
});

test('首页：加载失败显示错误态，重试后恢复；未完成引导跳首次引导', async function () {
  let fail = true;
  const ctx = createHome({
    listWorkouts: function () {
      if (fail) return Promise.resolve({ data: null, error: { code: 'NETWORK', message: '网络异常' } });
      return Promise.resolve({ data: { workouts: [] }, error: null });
    }
  });
  ctx.page.onShow();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'error');
  assert.match(ctx.page.data.errorMsg, /网络异常/);

  fail = false;
  ctx.page.onRetry();
  await harness.flushPromises();
  assert.equal(ctx.page.data.status, 'ready');
  assert.equal(ctx.page.data.todayPlan.id, 'p1');

  const ctx2 = createHome({
    getProfile: function () {
      return Promise.resolve({ data: { profile: { goal: '增肌', currentPlanId: null, onboarded: false } }, error: null });
    }
  });
  ctx2.page.onShow();
  await harness.flushPromises();
  assert.deepEqual(ctx2.mock.calls.reLaunch, ['/pages/onboarding/onboarding']);
});
