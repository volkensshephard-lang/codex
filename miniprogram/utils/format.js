'use strict';

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

// 千分位分隔，避免依赖 toLocaleString 的平台差异
function formatNumber(value) {
  const n = Math.round(Number(value) || 0);
  const negative = n < 0;
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return negative ? '-' + digits : digits;
}

function formatDateCN(ts) {
  const d = new Date(ts);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function formatDateShort(ts) {
  const d = new Date(ts);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

function formatDateFull(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function formatWeekday(ts) {
  return WEEKDAYS[new Date(ts).getDay()];
}

function historyDateLabel(ts, now) {
  const base = now == null ? Date.now() : now;
  const a = new Date(ts);
  const b = new Date(base);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  const diffDays = Math.round((b.getTime() - a.getTime()) / 86400000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (a.getFullYear() === b.getFullYear()) {
    return (a.getMonth() + 1) + '月' + a.getDate() + '日';
  }
  return a.getFullYear() + '年' + (a.getMonth() + 1) + '月' + a.getDate() + '日';
}

function formatDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m < 60) return m + ' 分钟';
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? h + ' 小时 ' + rest + ' 分钟' : h + ' 小时';
}

// 计时器显示：00:00
function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(s / 60);
  return pad2(m) + ':' + pad2(s % 60);
}

// 休息倒计时显示：1:30
function formatRestClock(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(s / 60);
  return m + ':' + pad2(s % 60);
}

function greeting(hour) {
  if (hour < 5) return '夜深了';
  if (hour < 12) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

module.exports = {
  WEEKDAY_SHORT: WEEKDAY_SHORT,
  pad2: pad2,
  formatNumber: formatNumber,
  formatDateCN: formatDateCN,
  formatDateShort: formatDateShort,
  formatDateFull: formatDateFull,
  formatWeekday: formatWeekday,
  historyDateLabel: historyDateLabel,
  formatDuration: formatDuration,
  formatClock: formatClock,
  formatRestClock: formatRestClock,
  greeting: greeting
};
