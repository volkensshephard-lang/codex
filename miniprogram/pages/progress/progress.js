'use strict';

const api = require('../../utils/api');
const format = require('../../utils/format');

Page({
  data: {
    loading: true,
    error: '',
    joined: false,
    progress: null,
    dayRows: [],
    logs: [],
    logCount: 0,
    statusText: '',
    primaryAction: 'home',
    primaryLabel: '返回挑战首页',
    weekRangeText: ''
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
    const days = data.days || [];
    if (!data.joined || !data.progress) {
      this.setData({
        loading: false,
        error: '',
        joined: false,
        progress: null,
        dayRows: [],
        logs: [],
        logCount: 0,
        statusText: '',
        primaryAction: 'home',
        primaryLabel: '返回挑战首页',
        weekRangeText: ''
      });
      return;
    }
    const p = data.progress;
    const titleByIndex = {};
    days.forEach(function (d) { titleByIndex[d.dayIndex] = d.title; });
    const dayRows = (p.dayStatuses || []).map(function (s) {
      return {
        dayIndex: s.dayIndex,
        title: titleByIndex[s.dayIndex] || ('第 ' + s.dayIndex + ' 天'),
        dateText: format.formatDateCN(s.date),
        state: s.state,
        stateLabel: format.dayStateLabel(s.state),
        canMakeup: s.state === 'missed' && p.status === 'active',
        actionLabel: '查看当天训练'
      };
    });
    const logs = (data.logs || []).map(function (l) {
      return {
        key: 'log_' + l.dayIndex + '_' + l.date,
        dayIndex: l.dayIndex,
        dateText: format.formatDateCN(l.date),
        typeLabel: l.isMakeup ? '补卡' : '打卡',
        isMakeup: !!l.isMakeup,
        completedAtText: format.formatDateTime(l.completedAt)
      };
    });
    let statusText = '挑战进行中';
    if (p.status === 'completed') statusText = '挑战达成';
    else if (p.status === 'expired') statusText = '挑战未完成';
    const finished = p.status === 'completed' || p.status === 'expired';
    this.setData({
      loading: false,
      error: '',
      joined: true,
      progress: p,
      dayRows: dayRows,
      logs: logs,
      logCount: logs.length,
      statusText: statusText,
      primaryAction: finished ? 'result' : 'home',
      primaryLabel: finished ? '查看挑战结果' : '返回挑战首页',
      weekRangeText: format.formatDateCN(p.startDate) + ' 至 ' + format.formatDateCN(p.endDate)
    });
  },

  onRetry: function () {
    this.load();
  },

  onDayTap: function (e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const dayIndex = Number(ds.dayindex);
    if (!dayIndex) return;
    wx.navigateTo({ url: '/pages/training/training?dayIndex=' + dayIndex });
  },

  onPrimary: function () {
    if (this.data.primaryAction === 'result') {
      wx.navigateTo({ url: '/pages/complete/complete' });
      return;
    }
    wx.reLaunch({ url: '/pages/home/home' });
  },

  onBack: function () {
    wx.reLaunch({ url: '/pages/home/home' });
  }
});
