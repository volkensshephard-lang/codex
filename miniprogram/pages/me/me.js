'use strict';

const api = require('../../utils/api');
const plans = require('../../utils/plans');
const tabbar = require('../../utils/tabbar');
const config = require('../../utils/config');

Page({
  data: {
    status: 'loading',
    errorMsg: '',
    goalText: '',
    gearText: '',
    restText: '',
    planText: '',
    version: config.appVersion,
    sheet: { show: false, kind: '', title: '', multi: false, options: [] },
    showWipe1: false,
    showWipe2: false,
    wiping: false,
    info: { show: false, title: '', body: '' }
  },

  onShow: function () {
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.me);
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
      that.applyProfile(profile);
    });
  },

  applyProfile: function (profile) {
    const plan = profile.currentPlanId ? plans.findPlan(profile.currentPlanId) : null;
    const gear = profile.gear || [];
    this.setData({
      status: 'ready',
      goalText: profile.goal,
      gearText: gear.length ? gear.join(' / ') : '未设置',
      restText: profile.restSec + ' 秒',
      planText: plan ? plan.name : '未选择'
    });
  },

  onOpenGoal: function () {
    const current = this.profile ? this.profile.goal : '';
    this.setData({
      sheet: {
        show: true,
        kind: 'goal',
        title: '训练目标',
        multi: false,
        options: plans.GOALS.map(function (g) {
          return { value: g, label: g, checked: g === current };
        })
      }
    });
  },

  onOpenGear: function () {
    const gear = (this.profile && this.profile.gear) || [];
    this.setData({
      sheet: {
        show: true,
        kind: 'gear',
        title: '器械条件（可多选）',
        multi: true,
        options: plans.GEARS.map(function (g) {
          return { value: g, label: g, checked: gear.indexOf(g) >= 0 };
        })
      }
    });
  },

  onOpenRest: function () {
    const current = this.profile ? this.profile.restSec : 0;
    this.setData({
      sheet: {
        show: true,
        kind: 'rest',
        title: '默认休息时长',
        multi: false,
        options: plans.REST_OPTIONS.map(function (s) {
          return { value: s, label: s + ' 秒', checked: s === current };
        })
      }
    });
  },

  onCloseSheet: function () {
    this.setData({ 'sheet.show': false });
  },

  onSheetConfirm: function (e) {
    const values = (e.detail && e.detail.values) || [];
    const kind = this.data.sheet.kind;
    if (kind === 'gear') {
      if (values.length === 0) {
        wx.showToast({ title: '至少选择一项器械条件', icon: 'none' });
        return;
      }
      this.savePatch({ gear: values });
      return;
    }
    if (values.length === 0) return;
    this.savePatch(kind === 'goal' ? { goal: values[0] } : { restSec: values[0] });
  },

  savePatch: function (patch) {
    const that = this;
    api.updateProfile(patch).then(function (res) {
      if (res.error) {
        wx.showToast({ title: res.error.message || '保存失败，请重试', icon: 'none' });
        return;
      }
      that.profile = res.data.profile;
      that.setData({ 'sheet.show': false });
      that.applyProfile(that.profile);
      wx.showToast({ title: '已保存', icon: 'none' });
    });
  },

  onGoPlan: function () {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  onAskWipe1: function () {
    this.setData({ showWipe1: true });
  },

  onCancelWipe1: function () {
    this.setData({ showWipe1: false });
  },

  onConfirmWipe1: function () {
    this.setData({ showWipe1: false, showWipe2: true });
  },

  onCancelWipe2: function () {
    this.setData({ showWipe2: false });
  },

  onConfirmWipe2: function () {
    const that = this;
    if (this.data.wiping) return;
    this.setData({ wiping: true });
    api.deleteAllWorkouts().then(function (res) {
      that.setData({ wiping: false, showWipe2: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '删除失败，请重试', icon: 'none' });
        return;
      }
      tabbar.syncTabBar(that, tabbar.TAB_INDEX.me);
      wx.showToast({ title: '全部记录已删除', icon: 'none' });
    });
  },

  onOpenInfo: function () {
    this.setData({
      info: {
        show: true,
        title: '数据用途说明',
        body: '本小程序只收集安排和记录训练所需的信息：训练目标、器械条件与训练记录。训练记录按微信登录身份隔离保存，仅你自己可见；你可以随时修改或删除记录，删除后统计会同步更新。'
      }
    });
  },

  onCloseInfo: function () {
    this.setData({ 'info.show': false });
  },

  onRetry: function () {
    this.load();
  }
});
