'use strict';

const api = require('../../utils/api');
const plans = require('../../utils/plans');
const tabbar = require('../../utils/tabbar');

Page({
  data: {
    status: 'loading',
    errorMsg: '',
    goal: '',
    goals: plans.GOALS,
    planList: [],
    currentPlanId: '',
    switching: false,
    sheet: { show: false, name: '', tip: '' },
    confirm: { show: false, planId: '', title: '', body: '' }
  },

  onShow: function () {
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.plan);
    this.load();
  },

  load: function () {
    const that = this;
    this.setData({ status: 'loading', errorMsg: '' });
    api.getProfile().then(function (res) {
      if (res.error) {
        that.setData({ status: 'error', errorMsg: res.error.message || '加载失败，请重试' });
        return;
      }
      const profile = res.data && res.data.profile;
      if (!profile || !profile.onboarded) {
        wx.reLaunch({ url: '/pages/onboarding/onboarding' });
        return;
      }
      that.profile = profile;
      that.expandedId = '';
      that.setData({
        status: 'ready',
        currentPlanId: profile.currentPlanId || '',
        goal: profile.goal
      });
      that.buildList();
    });
  },

  buildList: function () {
    const expandedId = this.expandedId || '';
    const currentId = this.data.currentPlanId;
    const list = plans.plansByGoal(this.data.goal).map(function (p) {
      return {
        id: p.id,
        name: p.name,
        days: p.days,
        mins: p.mins,
        countText: '共 ' + p.exercises.length + ' 个动作',
        preview: p.exercises.slice(0, 4).map(function (e) { return e.name; }).join(' · '),
        expanded: expandedId === p.id,
        exercises: p.exercises.map(function (e, idx) {
          return { idx: idx, name: e.name, target: e.target };
        }),
        isCurrent: p.id === currentId
      };
    });
    this.setData({ planList: list });
  },

  onPickGoal: function (e) {
    this.expandedId = '';
    this.setData({ goal: e.currentTarget.dataset.goal });
    this.buildList();
  },

  onToggleExpand: function (e) {
    const id = e.currentTarget.dataset.id;
    this.expandedId = this.expandedId === id ? '' : id;
    this.buildList();
  },

  onShowTip: function (e) {
    const plan = plans.findPlan(e.currentTarget.dataset.plan);
    const idx = Number(e.currentTarget.dataset.idx);
    const ex = plan && plan.exercises[idx];
    if (!ex) return;
    this.setData({ sheet: { show: true, name: ex.name, tip: ex.tip } });
  },

  onCloseSheet: function () {
    this.setData({ 'sheet.show': false });
  },

  onAskUse: function (e) {
    const plan = plans.findPlan(e.currentTarget.dataset.id);
    if (!plan) return;
    this.setData({
      confirm: {
        show: true,
        planId: plan.id,
        title: '使用「' + plan.name + '」？',
        body: '更换计划后，首页今日安排将同步更新，历史训练记录会保留。'
      }
    });
  },

  onCancelUse: function () {
    this.setData({ 'confirm.show': false });
  },

  onConfirmUse: function () {
    const that = this;
    if (this.data.switching) return;
    const planId = this.data.confirm.planId;
    this.setData({ switching: true });
    api.updateProfile({ currentPlanId: planId }).then(function (res) {
      that.setData({ switching: false, 'confirm.show': false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '切换失败，请重试', icon: 'none' });
        return;
      }
      const plan = plans.findPlan(planId);
      that.setData({ currentPlanId: planId });
      that.buildList();
      wx.showToast({ title: '已切换到「' + (plan ? plan.name : '计划') + '」', icon: 'none' });
    });
  },

  onRetry: function () {
    this.load();
  }
});
