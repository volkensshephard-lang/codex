'use strict';

const api = require('../../utils/api');
const format = require('../../utils/format');

Page({
  data: {
    loading: true,
    error: '',
    joined: false,
    status: 'active',
    statusTitle: '挑战进行中',
    statusDesc: '',
    completedDays: 0,
    currentStreak: 0,
    bestStreak: 0,
    makeupUsed: 0,
    makeupLimit: 3,
    startDateText: '',
    endDateText: '',
    dayDots: [],
    slogan: '',
    canRestart: false,
    restarting: false
  },

  onShow: function () {
    this.load();
  },

  load: function () {
    const that = this;
    that.setData({ loading: true, error: '' });
    return api.getProgress().then(function (res) {
      if (res.error) {
        that.setData({ loading: false, error: res.error.message || '加载失败，请稍后重试' });
        return;
      }
      that.applyView(res.data || {});
    }).catch(function () {
      that.setData({ loading: false, error: '加载失败，请稍后重试' });
    });
  },

  applyView: function (data) {
    const challenge = data.challenge || { slogan: '每天动一点，七天点亮运动新习惯' };
    if (!data.joined || !data.progress) {
      this.setData({
        loading: false,
        error: '',
        joined: false,
        status: '',
        statusTitle: '尚未加入挑战',
        statusDesc: '加入 7 天新手挑战后，这里会展示你的挑战结果。',
        dayDots: [],
        canRestart: false,
        slogan: challenge.slogan || ''
      });
      return;
    }
    const p = data.progress;
    let statusDesc = '挑战还在进行中，完成今天的训练继续点亮进度。';
    if (p.status === 'completed') statusDesc = '7 天全部点亮！把这份运动习惯继续保持下去。';
    if (p.status === 'expired') statusDesc = '本期 7 天周期已结束，累计完成 ' + p.completedDays + ' 天，下次继续加油。';
    const dayDots = (p.dayStatuses || []).map(function (d) {
      return {
        dayIndex: d.dayIndex,
        state: d.state,
        stateLabel: format.dayStateLabel(d.state)
      };
    });
    this.setData({
      loading: false,
      error: '',
      joined: true,
      status: p.status,
      statusTitle: format.resultTitle(p.status),
      statusDesc: statusDesc,
      completedDays: p.completedDays,
      currentStreak: p.currentStreak,
      bestStreak: p.bestStreak,
      makeupUsed: p.makeupUsed,
      makeupLimit: p.makeupLimit,
      startDateText: format.formatDateCN(p.startDate),
      endDateText: format.formatDateCN(p.endDate),
      dayDots: dayDots,
      slogan: challenge.slogan || '',
      canRestart: p.status === 'completed' || p.status === 'expired',
      restarting: false
    });
  },

  onRetry: function () {
    this.load();
  },

  onRestart: function () {
    const that = this;
    if (that.data.restarting || !that.data.canRestart) return;
    wx.showModal({
      title: '重新开始挑战',
      content: '重新开始将清空当前进度与全部打卡记录，并开启新的 7 天周期。',
      confirmText: '重新开始',
      success: function (r) {
        if (!r.confirm) return;
        that.setData({ restarting: true });
        api.restartChallenge().then(function (res) {
          that.setData({ restarting: false });
          if (res.error) {
            wx.showToast({ title: res.error.message || '重新开始失败，请重试', icon: 'none' });
            return;
          }
          wx.showToast({ title: '已重新开始挑战', icon: 'none' });
          wx.reLaunch({ url: '/pages/home/home' });
        }).catch(function () {
          that.setData({ restarting: false });
          wx.showToast({ title: '重新开始失败，请重试', icon: 'none' });
        });
      }
    });
  },

  onHome: function () {
    wx.reLaunch({ url: '/pages/home/home' });
  }
});
