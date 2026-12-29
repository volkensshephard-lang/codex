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
    history: [],
    historyLimited: false
  },

  onShow: function () {
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.stats);
    this.load();
  },

  load: function () {
    const that = this;
    // 请求序号：连续 onShow（如在历史详情删改后返回）时只采纳最后一次请求的结果，避免旧响应覆盖新数据
    const seq = (this.loadSeq || 0) + 1;
    this.loadSeq = seq;
    this.setData({ status: 'loading', errorMsg: '' });
    api.listWorkouts().then(function (res) {
      if (seq !== that.loadSeq) return;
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
        history: [],
        historyLimited: false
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
      history: history,
      // 云函数一次最多返回最近 200 条；达到上限时明确告知，避免误以为统计覆盖全部历史
      historyLimited: history.length >= 200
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
