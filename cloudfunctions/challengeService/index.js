'use strict';

const cloud = require('wx-server-sdk');
const { createChallengeService } = require('./service');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async function (event) {
  let service;
  try {
    const db = cloud.database({ throwOnNotFound: false });
    const ctx = cloud.getWXContext();
    service = createChallengeService({
      db: db,
      openid: ctx && ctx.OPENID,
      now: function () {
        return Date.now();
      }
    });
  } catch (err) {
    return {
      ok: false,
      error: {
        code: (err && err.code) || 'UNAUTHENTICATED',
        message: (err && err.message) || '未获取到微信身份，请在小程序内重试'
      }
    };
  }

  try {
    const data = await service.handleAction(event);
    return { ok: true, data: data };
  } catch (err) {
    if (err && err.code) {
      return { ok: false, error: { code: err.code, message: err.message } };
    }
    console.error('[challengeService] unexpected error:', err);
    return { ok: false, error: { code: 'INTERNAL', message: '服务暂时不可用，请稍后重试' } };
  }
};
