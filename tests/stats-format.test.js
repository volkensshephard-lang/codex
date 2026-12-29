'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const format = require('../miniprogram/utils/format');
const stats = require('../miniprogram/utils/stats');

function ts(y, m, d, hh, mm) {
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0).getTime();
}

test('formatNumber：千分位、四舍五入、负数与非法输入', function () {
  assert.equal(format.formatNumber(0), '0');
  assert.equal(format.formatNumber(999), '999');
  assert.equal(format.formatNumber(1000), '1,000');
  assert.equal(format.formatNumber(1234567), '1,234,567');
  assert.equal(format.formatNumber(-1234), '-1,234');
  assert.equal(format.formatNumber(1234.6), '1,235');
  assert.equal(format.formatNumber('3240'), '3,240');
  assert.equal(format.formatNumber(null), '0');
  assert.equal(format.formatNumber('abc'), '0');
});

test('formatClock / formatRestClock / formatDuration', function () {
  assert.equal(format.formatClock(0), '00:00');
  assert.equal(format.formatClock(59), '00:59');
  assert.equal(format.formatClock(60), '01:00');
  assert.equal(format.formatClock(3599), '59:59');
  assert.equal(format.formatClock(3600), '60:00');
  assert.equal(format.formatClock(-5), '00:00');
  assert.equal(format.formatClock(61.9), '01:01');

  assert.equal(format.formatRestClock(90), '1:30');
  assert.equal(format.formatRestClock(59), '0:59');
  assert.equal(format.formatRestClock(120), '2:00');
  assert.equal(format.formatRestClock(0), '0:00');

  assert.equal(format.formatDuration(0), '0 分钟');
  assert.equal(format.formatDuration(45), '45 分钟');
  assert.equal(format.formatDuration(60), '1 小时');
  assert.equal(format.formatDuration(90), '1 小时 30 分钟');
  assert.equal(format.formatDuration(125), '2 小时 5 分钟');
  assert.equal(format.formatDuration(-3), '0 分钟');
});

test('日期格式化：中文日期、星期、完整时间与相对日期标签', function () {
  assert.equal(format.formatDateCN(ts(2026, 1, 14, 8, 5)), '1月14日');
  assert.equal(format.formatDateShort(ts(2026, 1, 14, 8, 5)), '1/14');
  assert.equal(format.formatDateFull(ts(2026, 1, 5, 9, 7)), '2026年1月5日 09:07');
  assert.equal(format.formatWeekday(ts(2026, 1, 14, 12, 0)), '星期三');
  assert.deepEqual(format.WEEKDAY_SHORT, ['日', '一', '二', '三', '四', '五', '六']);

  const now = ts(2026, 1, 14, 12, 0);
  assert.equal(format.historyDateLabel(ts(2026, 1, 14, 8, 0), now), '今天');
  assert.equal(format.historyDateLabel(ts(2026, 1, 13, 23, 0), now), '昨天');
  assert.equal(format.historyDateLabel(ts(2026, 1, 10, 9, 0), now), '1月10日');
  assert.equal(format.historyDateLabel(ts(2025, 12, 31, 9, 0), now), '2025年12月31日');
  // 跨年：1 月 1 日看 12 月 31 日仍是「昨天」
  assert.equal(format.historyDateLabel(ts(2025, 12, 31, 23, 0), ts(2026, 1, 1, 10, 0)), '昨天');
});

test('greeting：按时段返回问候语', function () {
  assert.equal(format.greeting(4), '夜深了');
  assert.equal(format.greeting(5), '早上好');
  assert.equal(format.greeting(11), '早上好');
  assert.equal(format.greeting(12), '中午好');
  assert.equal(format.greeting(14), '下午好');
  assert.equal(format.greeting(18), '晚上好');
  assert.equal(format.greeting(23), '晚上好');
});

test('stats.startOfDay / addDays / startOfWeek：以周一为一周开始', function () {
  const wed = ts(2026, 1, 14, 15, 30);
  assert.equal(stats.startOfDay(wed), ts(2026, 1, 14, 0, 0));
  assert.equal(stats.addDays(stats.startOfDay(wed), 3), ts(2026, 1, 17, 0, 0));
  assert.equal(stats.startOfWeek(wed), ts(2026, 1, 12, 0, 0));
  // 2026-01-18 是周日，仍属于 1 月 12 日（周一）开始的那一周
  assert.equal(stats.startOfWeek(ts(2026, 1, 18, 23, 59)), ts(2026, 1, 12, 0, 0));
  // 周一当天
  assert.equal(stats.startOfWeek(ts(2026, 1, 12, 0, 0)), ts(2026, 1, 12, 0, 0));
});

test('summarizeExercises：只统计已完成组，自重 0 kg 计入组数不计训练量', function () {
  const summary = stats.summarizeExercises([
    {
      sets: [
        { kg: '60', reps: '10', done: true },
        { kg: 40, reps: 5, done: false },
        { kg: 0, reps: 15, done: true }
      ]
    },
    {
      sets: [{ kg: '', reps: '', done: false }]
    },
    null
  ]);
  assert.deepEqual(summary, { doneSets: 2, setCount: 4, volume: 600 });
  assert.deepEqual(stats.summarizeExercises(null), { doneSets: 0, setCount: 0, volume: 0 });
  // 训练量四舍五入到整数
  assert.equal(stats.summarizeExercises([{ sets: [{ kg: 10.5, reps: 1, done: true }] }]).volume, 11);
});

test('workoutVolume：优先使用已保存的 volume 字段，否则按组计算', function () {
  assert.equal(stats.workoutVolume(null), 0);
  assert.equal(stats.workoutVolume({ volume: 1200, exercises: [{ sets: [{ kg: 99, reps: 99, done: true }] }] }), 1200);
  assert.equal(stats.workoutVolume({ exercises: [{ sets: [{ kg: 50, reps: 10, done: true }] }] }), 500);
});

test('buildOverview：本周次数、训练量、打卡圆点与连续周数', function () {
  const now = ts(2026, 1, 14, 12, 0); // 周三
  const workouts = [
    { startedAt: ts(2026, 1, 12, 10, 0), volume: 100 }, // 本周一
    { startedAt: ts(2026, 1, 14, 8, 0), volume: 50 },   // 今天（本周三）
    { startedAt: ts(2026, 1, 11, 23, 0), volume: 70 },  // 上周日（上周）
    { startedAt: ts(2026, 1, 6, 9, 0), volume: 30 },    // 上周
    { startedAt: ts(2025, 12, 30, 9, 0), volume: 20 },  // 前第 2 周
    { startedAt: ts(2025, 12, 23, 9, 0), volume: 10 }   // 前第 3 周
  ];
  const overview = stats.buildOverview(workouts, now);
  assert.equal(overview.weekCount, 2);
  assert.equal(overview.weekVolume, 150);
  assert.equal(overview.streakWeeks, 4);
  assert.deepEqual(overview.weekDays.map(function (d) { return d.label; }), ['一', '二', '三', '四', '五', '六', '日']);
  assert.deepEqual(overview.weekDays.map(function (d) { return d.done; }), [true, false, true, false, false, false, false]);
  assert.deepEqual(overview.weekDays.map(function (d) { return d.today; }), [false, false, true, false, false, false, false]);
});

test('buildOverview：本周未练从上周起算连续周数；无数据全为 0', function () {
  const now = ts(2026, 1, 14, 12, 0);
  const onlyLastWeek = stats.buildOverview([{ startedAt: ts(2026, 1, 8, 9, 0), volume: 300 }], now);
  assert.equal(onlyLastWeek.weekCount, 0);
  assert.equal(onlyLastWeek.weekVolume, 0);
  assert.equal(onlyLastWeek.streakWeeks, 1);
  assert.equal(onlyLastWeek.weekDays.filter(function (d) { return d.done; }).length, 0);

  const empty = stats.buildOverview([], now);
  assert.equal(empty.weekCount, 0);
  assert.equal(empty.weekVolume, 0);
  assert.equal(empty.streakWeeks, 0);
  assert.equal(empty.weekDays.length, 7);
  assert.equal(empty.weekDays[2].today, true);

  const defaulted = stats.buildOverview(undefined, now);
  assert.equal(defaulted.streakWeeks, 0);
});

test('buildTrend 近 7 天：按天聚合、柱高、最大值与最新柱高亮、文字摘要', function () {
  const now = ts(2026, 1, 14, 12, 0); // 周三
  const workouts = [
    { startedAt: ts(2026, 1, 14, 9, 0), volume: 300 },  // 今天
    { startedAt: ts(2026, 1, 14, 7, 0), volume: 0 },    // 今天第二次，0 kg 也算次数
    { startedAt: ts(2026, 1, 12, 9, 0), volume: 100 },  // 周一
    { startedAt: ts(2026, 1, 8, 9, 0), volume: 50 }     // 7 天范围第一天
  ];
  const trend = stats.buildTrend(workouts, '7d', now);
  assert.equal(trend.bars.length, 7);
  assert.deepEqual(trend.bars.map(function (b) { return b.label; }), ['四', '五', '六', '日', '一', '二', '三']);
  assert.deepEqual(trend.bars.map(function (b) { return b.value; }), [50, 0, 0, 0, 100, 0, 300]);
  assert.equal(trend.max, 300);
  assert.deepEqual(trend.bars.map(function (b) { return b.heightPct; }), [17, 0, 0, 0, 33, 0, 100]);
  assert.deepEqual(trend.bars.map(function (b) { return b.hot; }), [false, false, false, false, false, false, true]);
  assert.equal(trend.bars[0].valueText, '50');
  assert.equal(trend.bars[1].valueText, '');
  assert.equal(trend.totalCount, 4);
  assert.equal(trend.totalVolume, 450);
  assert.equal(trend.summaryText, '近 7 天训练 4 次，总训练量 450 kg');
});

test('buildTrend：并列最大值两柱均高亮；空数据摘要为 0', function () {
  const now = ts(2026, 1, 14, 12, 0);
  const workouts = [
    { startedAt: ts(2026, 1, 14, 9, 0), volume: 200 },
    { startedAt: ts(2026, 1, 12, 9, 0), volume: 200 }
  ];
  const trend = stats.buildTrend(workouts, '7d', now);
  assert.equal(trend.bars[4].hot, true);
  assert.equal(trend.bars[6].hot, true);
  assert.deepEqual(trend.bars.map(function (b) { return b.hot; }).filter(Boolean).length, 2);

  const empty = stats.buildTrend([], '7d', now);
  assert.equal(empty.max, 0);
  assert.equal(empty.totalCount, 0);
  assert.equal(empty.totalVolume, 0);
  assert.equal(empty.summaryText, '近 7 天训练 0 次，总训练量 0 kg');
  assert.equal(empty.bars.every(function (b) { return b.heightPct === 0; }), true);
});

test('buildTrend 近 30 天：5 天 × 6 组聚合、边界归属与千分位摘要', function () {
  const now = ts(2026, 1, 14, 12, 0);
  const workouts = [
    { startedAt: ts(2026, 1, 14, 9, 0), volume: 12000 }, // 第 6 组 (1/10–1/14)
    { startedAt: ts(2026, 1, 10, 0, 0), volume: 500 },   // 第 6 组起点
    { startedAt: ts(2025, 12, 21, 0, 0), volume: 700 },  // 第 2 组起点 (12/21)
    { startedAt: ts(2025, 12, 16, 0, 0), volume: 300 },  // 第 1 组起点 (12/16)
    { startedAt: ts(2025, 12, 15, 23, 59), volume: 9999 } // 范围之外
  ];
  const trend = stats.buildTrend(workouts, '30d', now);
  assert.equal(trend.bars.length, 6);
  assert.deepEqual(trend.bars.map(function (b) { return b.label; }), ['12/16', '12/21', '12/26', '12/31', '1/5', '1/10']);
  assert.deepEqual(trend.bars.map(function (b) { return b.value; }), [300, 700, 0, 0, 0, 12500]);
  assert.equal(trend.totalCount, 4);
  assert.equal(trend.totalVolume, 13500);
  assert.equal(trend.bars[5].valueText, '12,500');
  assert.equal(trend.bars[5].hot, true);
  assert.equal(trend.summaryText, '近 30 天训练 4 次，总训练量 13,500 kg');
});

test('buildHistoryRow：日期标签、计划名、组数时长与训练量文本', function () {
  const now = ts(2026, 1, 14, 12, 0);
  const row = stats.buildHistoryRow({
    id: 'w_1',
    planName: '增肌入门 · 三分化',
    startedAt: ts(2026, 1, 14, 9, 0),
    durationMin: 45,
    doneSets: 6,
    volume: 3240,
    exercises: []
  }, now);
  assert.deepEqual(row, {
    id: 'w_1',
    dateText: '今天',
    planName: '增肌入门 · 三分化',
    metaText: '6 组 · 45 分钟',
    volumeText: '3,240 kg'
  });

  const fallback = stats.buildHistoryRow({
    id: 'w_2',
    startedAt: ts(2026, 1, 13, 9, 0),
    durationMin: 90,
    exercises: [{ sets: [{ kg: 20, reps: 10, done: true }] }]
  }, now);
  assert.equal(fallback.dateText, '昨天');
  assert.equal(fallback.planName, '训练');
  assert.equal(fallback.metaText, '1 组 · 1 小时 30 分钟');
  assert.equal(fallback.volumeText, '0 kg');
});
