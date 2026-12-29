'use strict';

const draftUtil = require('./draft');

// 同步自定义 tab 栏的选中项与「记录」红点（存在未结束训练草稿时显示）
function syncTabBar(page, selected) {
  if (!page || typeof page.getTabBar !== 'function') return;
  const tabBar = page.getTabBar();
  if (!tabBar) return;
  tabBar.setData({
    selected: selected,
    recordDot: !!draftUtil.getDraft()
  });
}

const TAB_INDEX = {
  home: 0,
  plan: 1,
  record: 2,
  stats: 3,
  me: 4
};

module.exports = {
  syncTabBar: syncTabBar,
  TAB_INDEX: TAB_INDEX
};
