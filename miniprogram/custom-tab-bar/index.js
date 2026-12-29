'use strict';

const TABS = [
  { pagePath: '/pages/home/home', text: '首页', icon: '⌂' },
  { pagePath: '/pages/plan/plan', text: '计划', icon: '▦' },
  { pagePath: '/pages/record/record', text: '记录', icon: '✎' },
  { pagePath: '/pages/stats/stats', text: '统计', icon: '▥' },
  { pagePath: '/pages/me/me', text: '我的', icon: '◉' }
];

Component({
  data: {
    selected: 0,
    recordDot: false,
    list: TABS
  },
  methods: {
    onTap: function (e) {
      const index = Number(e.currentTarget.dataset.index);
      const tab = TABS[index];
      if (!tab) return;
      wx.switchTab({ url: tab.pagePath });
    }
  }
});
