'use strict';

const { initCloud } = require('./utils/cloud');

App({
  onLaunch: function () {
    initCloud();
  },
  onShow: function () {
    // 从后台回到前台时置为 true，页面据此避免把普通回前台误判为「重新进入页面」
    this.globalData.backgroundResume = true;
  },
  globalData: {
    // 从首页「开始训练」进入记录页时置为 true，记录页据此决定是否展示草稿恢复条
    freshDraft: false,
    backgroundResume: false
  }
});
