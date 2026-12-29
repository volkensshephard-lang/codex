'use strict';

const api = require('../../utils/api');
const plans = require('../../utils/plans');
const stats = require('../../utils/stats');
const format = require('../../utils/format');
const draftUtil = require('../../utils/draft');
const tabbar = require('../../utils/tabbar');

Page({
  data: {
    status: 'loading',
    errorMsg: '',
    dateText: '',
    greetingText: '',
    todayPlan: null,
    hasDraft: false,
    draftPlanName: '',
    draftDoneSets: 0,
    weekDays: [],
    weekCount: 0,
    recent: [],
    showAbandon: false
  },

  onShow: function () {
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.home);
    this.refreshClock();
    this.load();
  },

  refreshClock: function () {
    const now = new Date();
    this.setData({
      dateText: format.formatDateCN(now.getTime()) + ' ' + format.formatWeekday(now.getTime()),
      greetingText: format.greeting(now.getHours()) + '，今天练什么？'
    });
  },

  load: function () {
    const that = this;
    this.setData({ status: 'loading', errorMsg: '' });
    Promise.all([api.getProfile(), api.listWorkouts()]).then(function (results) {
      const profileRes = results[0];
      const listRes = results[1];
      if (profileRes.error || listRes.error) {
        const err = profileRes.error || listRes.error;
        that.setData({ status: 'error', errorMsg: (err && err.message) || '加载失败，请重试' });
        return;
      }
      const profile = profileRes.data && profileRes.data.profile;
      if (!profile || !profile.onboarded) {
        wx.reLaunch({ url: '/pages/onboarding/onboarding' });
        return;
      }
      const workouts = (listRes.data && listRes.data.workouts) || [];
      that.applyData(profile, workouts);
    });
  },

  applyData: function (profile, workouts) {
    const now = Date.now();
    const plan = profile.currentPlanId ? plans.findPlan(profile.currentPlanId) : null;
    const overview = stats.buildOverview(workouts, now);
    const draft = draftUtil.getDraft();
    const draftDoneSets = draft ? stats.summarizeExercises(draft.exercises).doneSets : 0;
    const recent = workouts.slice(0, 3).map(function (w) {
      const row = stats.buildHistoryRow(w, now);
      return {
        id: row.id,
        dateText: row.dateText,
        setsText: row.metaText.split(' · ')[0],
        volumeText: row.volumeText
      };
    });
    this.setData({
      status: 'ready',
      todayPlan: plan ? {
        id: plan.id,
        name: plan.name,
        summary: plan.exercises.map(function (e) { return e.name; }).join(' · '),
        meta: plan.days + ' · ' + plan.mins
      } : null,
      hasDraft: !!draft,
      draftPlanName: draft ? draft.planName : '',
      draftDoneSets: draftDoneSets,
      weekDays: overview.weekDays,
      weekCount: overview.weekCount,
      recent: recent
    });
  },

  onStart: function () {
    if (!this.data.todayPlan) return;
    const plan = plans.findPlan(this.data.todayPlan.id);
    if (!plan) return;
    if (!draftUtil.getDraft()) {
      draftUtil.saveDraft(draftUtil.createDraft(plan));
    }
    getApp().globalData.freshDraft = true;
    wx.switchTab({ url: '/pages/record/record' });
  },

  onContinue: function () {
    getApp().globalData.freshDraft = false;
    wx.switchTab({ url: '/pages/record/record' });
  },

  onTapPlan: function () {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  onAskAbandon: function () {
    this.setData({ showAbandon: true });
  },

  onCancelAbandon: function () {
    this.setData({ showAbandon: false });
  },

  onConfirmAbandon: function () {
    draftUtil.clearDraft();
    this.setData({ showAbandon: false, hasDraft: false, draftPlanName: '', draftDoneSets: 0 });
    wx.showToast({ title: '已放弃本次训练', icon: 'none' });
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.home);
  },

  onTapRecent: function (e) {
    wx.navigateTo({ url: '/pages/history-detail/history-detail?id=' + e.currentTarget.dataset.id });
  },

  onRetry: function () {
    this.load();
  }
});
