'use strict';

const config = require('./config');

let inited = false;
const FUNCTION_NAME = 'challengeService';

function initCloud() {
  if (inited) return true;
  if (typeof wx === 'undefined' || !wx.cloud) return false;
  const options = { traceUser: true };
  if (config.cloudEnvId) options.env = config.cloudEnvId;
  wx.cloud.init(options);
  inited = true;
  return true;
}

function mapCallError(err) {
  const raw = (err && (err.errMsg || err.message)) || '';
  if (raw.indexOf('env') >= 0 || raw.indexOf('cloud init') >= 0) {
    return { code: 'CLOUD_CONFIG', message: '云环境未配置，请检查 utils/config.js' };
  }
  if (raw.indexOf('not found') >= 0 || raw.indexOf('FunctionName') >= 0) {
    return { code: 'CLOUD_CONFIG', message: '云函数未部署，请先部署 challengeService' };
  }
  return { code: 'NETWORK', message: '网络异常，请检查网络后重试' };
}

// 统一返回 { data, error }，不 reject；页面只按 error 展示
function call(action, payload) {
  return new Promise(function (resolve) {
    if (!initCloud()) {
      resolve({ data: null, error: { code: 'NO_CLOUD', message: '当前环境不支持云开发' } });
      return;
    }
    wx.cloud.callFunction({
      name: FUNCTION_NAME,
      data: { action: action, payload: payload || {} },
      success: function (res) {
        const result = res && res.result;
        if (result && result.ok) {
          resolve({ data: result.data, error: null });
          return;
        }
        const error = (result && result.error) || { code: 'UNKNOWN', message: '服务返回异常，请稍后重试' };
        resolve({ data: null, error: error });
      },
      fail: function (err) {
        resolve({ data: null, error: mapCallError(err) });
      }
    });
  });
}

module.exports = {
  initCloud: initCloud,
  call: call
};
