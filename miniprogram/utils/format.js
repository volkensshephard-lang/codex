'use strict';

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

// 将毫秒时间戳格式化为 UTC+8 的「YYYY-MM-DD HH:mm」
function formatDateTime(ms) {
  const n = typeof ms === 'number' ? ms : Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n + 8 * 60 * 60 * 1000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
}

// 「YYYY-MM-DD」→「12月30日」
function formatDateCN(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return '';
  return Number(m[2]) + '月' + Number(m[3]) + '日';
}

// 7 天状态文案
function dayStateLabel(state) {
  if (state === 'done') return '已打卡';
  if (state === 'makeup') return '已补卡';
  if (state === 'today') return '今天';
  if (state === 'missed') return '未完成';
  return '未开始';
}

// 完成页状态文案
function resultTitle(status) {
  if (status === 'completed') return '挑战达成';
  if (status === 'expired') return '挑战未完成';
  return '挑战进行中';
}

module.exports = {
  formatDateTime: formatDateTime,
  formatDateCN: formatDateCN,
  dayStateLabel: dayStateLabel,
  resultTitle: resultTitle
};
