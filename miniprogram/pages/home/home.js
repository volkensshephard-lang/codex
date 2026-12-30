'use strict';

const api = require('../../utils/api');
const subscribe = require('../../utils/subscribe');
const format = require('../../utils/format');

Page({
  data: {
    loading: true,
    error: '',
    joined: false,
    challenge: null,
    progress: null,
    days: [],
    todayDay: null,
    todayExerciseCount: 0,
    dayDots: [],
    primaryAction: 'join',
    primaryLabel: '立即加入挑战',
    todayStatusText: '',
    weekRangeText: '',
    remindText: '每日 18:00 预告 · 21:00 催办',
    remindFallback: false,
    submitting: false,
    subscribing: false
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
    const challenge = data.challenge || {
      title: '7天·动起来',
      slogan: '每天动一点，七天点亮运动新习惯',
      days: 7,
      makeupLimit: 3,
      safety: '量力而行，如有不适请立即停止。'
    };
    const days = data.days || [];
    if (!data.joined || !data.progress) {
      this.setData({
        loading: false,
        error: '',
        joined: false,
        challenge: challenge,
        days: days,
        progress: null,
        todayDay: null,
        todayExerciseCount: 0,
        dayDots: [],
        primaryAction: 'join',
        primaryLabel: '立即加入挑战',
        todayStatusText: '',
        weekRangeText: '',
        remindFallback: false,
        remindText: '每日 18:00 预告 · 21:00 催办'
      });
      return;
    }
    const p = data.progress;
    let todayDay = null;
    for (let i = 0; i < days.length; i += 1) {
      if (days[i].dayIndex === p.todayIndex) todayDay = days[i];
    }
    let primaryAction = 'start';
    let primaryLabel = '开始今日训练';
    if (p.status === 'completed' || p.status === 'expired') {
      primaryAction = 'result';
      primaryLabel = '查看挑战结果';
    } else if (p.todayChecked) {
      primaryAction = 'viewToday';
      primaryLabel = '查看今日训练';
    }
    let todayStatusText = '今日未打卡';
    if (p.todayCheckin) todayStatusText = '今日已打卡';
    else if (p.todayMakeup) todayStatusText = '今日已补卡';
    else if (p.status === 'completed') todayStatusText = '挑战已完成';
    else if (p.status === 'expired') todayStatusText = '挑战已结束';
    const dayDots = (p.dayStatuses || []).map(function (d) {
      return {
        dayIndex: d.dayIndex,
        state: d.state,
        dateText: format.formatDateCN(d.date),
        stateLabel: format.dayStateLabel(d.state)
      };
    });
    const quota = p.remindQuota || 0;
    this.setData({
      loading: false,
      error: '',
      joined: true,
      challenge: challenge,
      days: days,
      progress: p,
      todayDay: todayDay,
      todayExerciseCount: todayDay && todayDay.exercises ? todayDay.exercises.length : 0,
      dayDots: dayDots,
      primaryAction: primaryAction,
      primaryLabel: primaryLabel,
      todayStatusText: todayStatusText,
      weekRangeText: format.formatDateCN(p.startDate) + ' 至 ' + format.formatDateCN(p.endDate),
      remindFallback: !!p.remindFallback,
      remindText: quota > 0 ? ('当前剩余提醒额度 ' + quota + ' 次') : '提醒额度为 0，可点击下方按钮续订'
    });
  },

  onRetry: function () {
    this.load();
  },

  onJoin: function () {
    const that = this;
    if (that.data.submitting) return;
    that.setData({ submitting: true });
    api.joinChallenge().then(function (res) {
      that.setData({ submitting: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '加入失败，请重试', icon: 'none' });
        return;
      }
      wx.showToast({ title: '加入成功，今天开赛', icon: 'none' });
      that.applyView(res.data || {});
    }).catch(function () {
      that.setData({ submitting: false });
      wx.showToast({ title: '加入失败，请重试', icon: 'none' });
    });
  },

  onPrimary: function () {
    const d = this.data;
    if (d.primaryAction === 'join') {
      this.onJoin();
      return;
    }
    if (d.primaryAction === 'result') {
      wx.navigateTo({ url: '/pages/complete/complete' });
      return;
    }
    const dayIndex = d.progress && d.progress.todayIndex ? d.progress.todayIndex : '';
    wx.navigateTo({ url: '/pages/training/training?dayIndex=' + dayIndex });
  },

  onProgress: function () {
    wx.navigateTo({ url: '/pages/progress/progress' });
  },

  onRemind: function () {
    const that = this;
    if (that.data.subscribing) return;
    that.setData({ subscribing: true });
    // 必须在点击事件同步栈中发起订阅授权；授权成功后向服务端登记 1 次提醒额度
    subscribe.requestRemindSubscribe(function (granted) {
      that.setData({ subscribing: false });
      if (!granted) {
        wx.showToast({ title: '未开启提醒，可稍后续订', icon: 'none' });
        return;
      }
      api.recordSubscribe(1).then(function (res) {
        if (res.error || !res.data) return;
        that.applyView(res.data);
        wx.showToast({ title: '提醒额度已增加', icon: 'none' });
      }).catch(function () {
        // 静默：额度登记失败不影响页面
      });
    });
  }
});
