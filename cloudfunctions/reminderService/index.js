'use strict';

const cloud = require('wx-server-sdk');
const { runReminder } = require('./service');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// 定时触发器每日 18:00 与 21:00 触发一次（见 config.json：0 0 18,21 * * * *）。
// 函数内按 UTC+8 小时判断发送「预告」还是「催办」；发送失败静默，不抛出。
// 模板 ID 通过云函数环境变量 SUBSCRIBE_TEMPLATE_ID 配置，不写进仓库。
exports.main = async function () {
  try {
    const db = cloud.database();
    const result = await runReminder({
      db: db,
      now: function () {
        return Date.now();
      },
      templateId: process.env.SUBSCRIBE_TEMPLATE_ID || '',
      send: async function (msg) {
        return cloud.openapi.subscribeMessage.send({
          touser: msg.touser,
          templateId: process.env.SUBSCRIBE_TEMPLATE_ID || '',
          page: msg.page,
          data: msg.data,
          miniprogramState: process.env.MINIPROGRAM_STATE || 'formal'
        });
      }
    });
    console.log('[reminderService]', JSON.stringify(result));
    return result;
  } catch (err) {
    console.error('[reminderService] unexpected error:', err);
    return { error: 'INTERNAL' };
  }
};
