'use strict';

// 与 challengeService/lib/date.js 相同的 UTC+8 日期工具（云函数独立部署，不能跨目录引用）。

const OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

function dateStr(ms) {
  const d = new Date(Number(ms) + OFFSET_MS);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function parseDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDays(value, n) {
  const t = parseDate(value);
  if (Number.isNaN(t)) return '';
  const d = new Date(t + n * 86400000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function diffDays(from, to) {
  const a = parseDate(from);
  const b = parseDate(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  return Math.round((b - a) / 86400000);
}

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
