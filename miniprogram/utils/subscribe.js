'use strict';

const config = require('./config');

function isConfigured() {
  return !!(config.subscribeTemplateId && config.subscribeTemplateId !== 'YOUR_TEMPLATE_ID');
}

// 提醒尽力而为：一次性订阅每次授权可下发一条。
// 必须在用户点击事件的同步调用栈中调用 wx.requestSubscribeMessage（平台限制，不能先 await）。
function requestRemindSubscribe(onResult) {
  const done = typeof onResult === 'function' ? onResult : function () {};
  if (!isConfigured() || typeof wx === 'undefined' || typeof wx.requestSubscribeMessage !== 'function') {
    done(false);
    return;
  }
  try {
    wx.requestSubscribeMessage({
      tmplIds: [config.subscribeTemplateId],
      success: function (res) {
        done(!!(res && res[config.subscribeTemplateId] === 'accept'));
      },
      fail: function () {
        done(false);
      }
    });
  } catch (e) {
    done(false);
  }
}

module.exports = {
  isConfigured: isConfigured,
  requestRemindSubscribe: requestRemindSubscribe
};
