'use strict';

const api = require('../../utils/api');
const statsUtil = require('../../utils/stats');
const format = require('../../utils/format');
const tabbar = require('../../utils/tabbar');

Page({
  data: {
    status: 'loading',
    errorMsg: '',
    range: '7d',
    rangeOptions: [
      { value: '7d', label: '近 7 天' },
      { value: '30d', label: '近 30 天' }
    ],
    overview: { weekCount: 0, weekVolumeText: '0', streakWeeks: 0 },
    bars: [],
    summaryText: '',
    trendEmpty: false,
    history: []
  },

  onShow: function () {
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.stats);
    this.load();
  },

  load: function () {
    const that = this;
    this.setData({ status: 'loading', errorMsg: '' });
    api.listWorkouts().then(function (res) {
      if (res.error) {
        that.setData({ status: 'error', errorMsg: res.error.message || '加载失败，请重试' });
        return;
      }
      that.workouts = (res.data && res.data.workouts) || [];
      that.render();
    });
  },

  render: function () {
    const now = Date.now();
    const workouts = this.workouts || [];
    if (workouts.length === 0) {
      this.setData({
        status: 'ready',
        overview: { weekCount: 0, weekVolumeText: '0', streakWeeks: 0 },
        bars: [],
        summaryText: '',
        trendEmpty: false,
        history: []
      });
      return;
    }
    const overview = statsUtil.buildOverview(workouts, now);
    const trend = statsUtil.buildTrend(workouts, this.data.range, now);
    const history = workouts.map(function (w) {
      return statsUtil.buildHistoryRow(w, now);
    });
    this.setData({
      status: 'ready',
      overview: {
        weekCount: overview.weekCount,
        weekVolumeText: format.formatNumber(overview.weekVolume),
        streakWeeks: overview.streakWeeks
      },
      bars: trend.bars,
      summaryText: trend.summaryText,
      trendEmpty: trend.totalCount === 0,
      history: history
    });
  },

  onPickRange: function (e) {
    const range = e.currentTarget.dataset.range;
    if (!range || range === this.data.range) return;
    this.setData({ range: range });
    this.render();
  },

  onTapHistory: function (e) {
    wx.navigateTo({ url: '/pages/history-detail/history-detail?id=' + e.currentTarget.dataset.id });
  },

  onGoPlan: function () {
    wx.switchTab({ url: '/pages/plan/plan' });
  },

  onRetry: function () {
    this.load();
  }
});
