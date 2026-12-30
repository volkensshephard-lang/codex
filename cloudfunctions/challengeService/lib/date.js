'use strict';

// UTC+8 日期工具：挑战按自然日、UTC+8 零点切分，所有日期计算都在服务端完成。
// 云函数运行环境时区不保证为 UTC+8，这里统一用「时间戳 + 8 小时」后取 UTC 字段。

const OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

// 毫秒时间戳 → UTC+8 的 YYYY-MM-DD
function dateStr(ms) {
  const d = new Date(Number(ms) + OFFSET_MS);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

// YYYY-MM-DD → UTC 零点毫秒（非法输入返回 NaN）
function parseDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

// YYYY-MM-DD 加减天数
function addDays(value, n) {
  const t = parseDate(value);
  if (Number.isNaN(t)) return '';
  const d = new Date(t + n * 86400000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

// from → to 的整天差（to 晚于 from 为正）
function diffDays(from, to) {
  const a = parseDate(from);
  const b = parseDate(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  return Math.round((b - a) / 86400000);
}

// 毫秒时间戳在 UTC+8 的小时（0–23）
function hourOf(ms) {
  return new Date(Number(ms) + OFFSET_MS).getUTCHours();
}

module.exports = {
  OFFSET_MS: OFFSET_MS,
  dateStr: dateStr,
  parseDate: parseDate,
  addDays: addDays,
  diffDays: diffDays,
  hourOf: hourOf
};
