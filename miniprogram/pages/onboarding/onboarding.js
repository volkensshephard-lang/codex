'use strict';

const api = require('../../utils/api');
const plans = require('../../utils/plans');

Page({
  data: {
    step: 1,
    goals: plans.GOALS,
    selectedGoal: '',
    submitting: false
  },

  onLoad: function () {
    this.loadProfile();
  },

  loadProfile: function () {
    const that = this;
    api.getProfile().then(function (res) {
      if (res.error) return;
      const profile = res.data && res.data.profile;
      if (profile && profile.onboarded) {
        wx.switchTab({ url: '/pages/home/home' });
        return;
      }
      if (profile && profile.goal && !that.data.selectedGoal) {
        that.setData({ selectedGoal: profile.goal });
      }
    });
  },

  onStart: function () {
    this.setData({ step: 2 });
  },

  onPickGoal: function (e) {
    this.setData({ selectedGoal: e.currentTarget.dataset.goal });
  },

  onSubmit: function () {
    const that = this;
    if (this.data.submitting) return;
    if (!this.data.selectedGoal) {
      wx.showToast({ title: '先选择一个训练目标', icon: 'none' });
      return;
    }
    this.setData({ submitting: true });
    api.updateProfile({ goal: this.data.selectedGoal, onboarded: true }).then(function (res) {
      that.setData({ submitting: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '保存失败，请重试', icon: 'none' });
        return;
      }
      wx.switchTab({ url: '/pages/plan/plan' });
    });
  }
});
