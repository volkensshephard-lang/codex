'use strict';

const api = require('../../utils/api');
const subscribe = require('../../utils/subscribe');
const format = require('../../utils/format');

Page({
  data: {
    loading: true,
    error: '',
    joined: false,
    day: null,
    dayIndex: 0,
    dateText: '',
    mode: '',
    statusText: '',
    primaryAction: 'none',
    primaryLabel: '',
    makeupLeft: 0,
    makeupUsed: 0,
    makeupLimit: 3,
    submitting: false
  },

  onLoad: function (options) {
    const requested = Number(options && options.dayIndex);
    this.requestedDayIndex = requested && Number.isInteger(requested) ? requested : 0;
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

  applyView: function (raw) {
    const data = raw || {};
    const days = data.days || [];
    if (!data.joined || !data.progress) {
      this.setData({ loading: false, error: '', joined: false, day: null, dayIndex: 0, mode: '', primaryAction: 'none' });
      return;
    }
    const p = data.progress;
    let target = this.requestedDayIndex || p.todayIndex;
    if (!target) target = 7;
    let day = null;
    for (let i = 0; i < days.length; i += 1) {
      if (days[i].dayIndex === target) day = days[i];
    }
    if (!day && days.length) day = days[0];
    if (!day) {
      this.setData({ loading: false, error: '训练内容暂未配置，请稍后重试' });
      return;
    }
    let state = 'upcoming';
    let date = '';
    const statuses = p.dayStatuses || [];
    for (let i = 0; i < statuses.length; i += 1) {
      if (statuses[i].dayIndex === day.dayIndex) {
        state = statuses[i].state;
        date = statuses[i].date;
      }
    }
    let mode = state;
    let statusText = format.dayStateLabel(state);
    let primaryAction = 'none';
    let primaryLabel = '';
    if (state === 'today' && p.status === 'active') {
      mode = 'checkin';
      statusText = '今日未打卡';
      primaryAction = 'checkin';
      primaryLabel = '完成今日打卡';
    } else if (state === 'missed' && p.status === 'active') {
      mode = 'makeup';
      statusText = '已错过·可补卡';
      if (p.makeupLeft > 0) {
        primaryAction = 'makeup';
        primaryLabel = '确认提交补卡';
      } else {
        primaryLabel = '补卡次数已用完';
      }
    } else if (state === 'missed') {
      mode = 'ended';
      statusText = '未完成';
    } else if (state === 'done') {
      mode = 'done';
      statusText = '已打卡';
    } else if (state === 'makeup') {
      mode = 'done';
      statusText = '已补卡';
    } else if (state === 'upcoming') {
      mode = 'upcoming';
      statusText = '未开始';
    } else if (state === 'today') {
      mode = 'ended';
      statusText = '今日未打卡';
    }
    const exercises = (day.exercises || []).map(function (ex, i) {
      return {
        key: 'ex_' + i,
        name: ex.name,
        sets: ex.sets,
        reps: ex.reps,
        tip: ex.tip,
        targetText: ex.sets + ' 组 × ' + ex.reps
      };
    });
    this.setData({
      loading: false,
      error: '',
      joined: true,
      dayIndex: day.dayIndex,
      day: {
        dayIndex: day.dayIndex,
        title: day.title,
        focus: day.focus,
        durationMin: day.durationMin,
        tip: day.tip,
        exercises: exercises
      },
      dateText: format.formatDateCN(date),
      mode: mode,
      statusText: statusText,
      primaryAction: primaryAction,
      primaryLabel: primaryLabel,
      makeupLeft: p.makeupLeft,
      makeupUsed: p.makeupUsed,
      makeupLimit: p.makeupLimit
    });
  },

  onRetry: function () {
    this.load();
  },

  recordSubscribe: function () {
    // 交互中续订额度：失败静默，不影响打卡/补卡主流程
    api.recordSubscribe(1).then(function () {}).catch(function () {});
  },

  onCheckin: function () {
    const that = this;
    if (that.data.submitting) return;
    if (that.data.mode !== 'checkin') return;
    that.setData({ submitting: true });
    // 点击事件的同步调用栈中拉起一次性订阅授权（平台限制），不阻塞打卡
    subscribe.requestRemindSubscribe(function (granted) {
      if (granted) that.recordSubscribe();
    });
    api.checkin({ dayIndex: that.data.dayIndex }).then(function (res) {
      that.setData({ submitting: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '打卡失败，请重试', icon: 'none' });
        return;
      }
      if (res.data && res.data.duplicate) {
        wx.showToast({ title: '今天已经打过卡', icon: 'none' });
      } else {
        wx.showToast({ title: '打卡成功，明天继续', icon: 'none' });
      }
      that.applyView(res.data || {});
    }).catch(function () {
      that.setData({ submitting: false });
      wx.showToast({ title: '打卡失败，请重试', icon: 'none' });
    });
  },

  onMakeup: function () {
    const that = this;
    if (that.data.submitting) return;
    if (that.data.primaryAction !== 'makeup') return;
    wx.showModal({
      title: '确认提交补卡',
      content: '补卡计入累计完成天数，不计入连续天数；本周期补卡剩余 ' + that.data.makeupLeft + ' 次。',
      confirmText: '确认补卡',
      success: function (r) {
        if (!r.confirm) return;
        that.doMakeup();
      }
    });
  },

  doMakeup: function () {
    const that = this;
    if (that.data.submitting) return;
    that.setData({ submitting: true });
    api.makeup(that.data.dayIndex).then(function (res) {
      that.setData({ submitting: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '补卡失败，请重试', icon: 'none' });
        return;
      }
      if (res.data && res.data.duplicate) {
        wx.showToast({ title: '该天已完成，无需补卡', icon: 'none' });
      } else {
        wx.showToast({ title: '补卡成功，继续加油', icon: 'none' });
      }
      that.applyView(res.data || {});
    }).catch(function () {
      that.setData({ submitting: false });
      wx.showToast({ title: '补卡失败，请重试', icon: 'none' });
    });
  },

  onBack: function () {
    wx.reLaunch({ url: '/pages/home/home' });
  }
});
