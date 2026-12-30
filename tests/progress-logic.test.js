'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  completedDays,
  currentStreak,
  bestStreak,
  dayStates,
  makeupCandidates,
  statusFor
} = require('../cloudfunctions/challengeService/lib/progress');

const TODAY = '2026-12-31';

function progress(overrides) {
  return Object.assign({
    startDate: '2026-12-28',
    endDate: '2027-01-03',
    checkinDates: [],
    makeupDates: [],
    status: 'active'
  }, overrides || {});
}

test('completedDays：真实打卡与补卡按日期去重后计入累计', function () {
  assert.equal(completedDays([], []), 0);
  assert.equal(completedDays(['2026-12-28', '2026-12-29'], []), 2);
  assert.equal(completedDays(['2026-12-28'], ['2026-12-27']), 2);
  assert.equal(completedDays(['2026-12-28'], ['2026-12-28']), 1);
});

test('currentStreak：补卡不计连续，且补卡日会打断连续', function () {
  // 12-29、12-30 真实打卡，今天 12-31 已打卡 → 连续 3 天
  assert.equal(currentStreak(['2026-12-29', '2026-12-30', '2026-12-31'], TODAY), 3);
  // 今天还没打卡，从昨天起算：连续 2 天（今天未结束不算断）
  assert.equal(currentStreak(['2026-12-29', '2026-12-30'], TODAY), 2);
  // 昨天补卡（不在 checkinDates），前天打卡 → 当前连续只有 1 天（今天）
  assert.equal(currentStreak(['2026-12-29', '2026-12-31'], TODAY), 1);
  // 昨天与今天都未打卡（昨天为补卡）→ 连续 0
  assert.equal(currentStreak(['2026-12-29'], TODAY), 0);
  assert.equal(currentStreak([], TODAY), 0);
});

test('bestStreak：只统计真实打卡的最长连续', function () {
  assert.equal(bestStreak([]), 0);
  assert.equal(bestStreak(['2026-12-28', '2026-12-29', '2026-12-31']), 2);
  assert.equal(bestStreak(['2026-12-25', '2026-12-26', '2026-12-27']), 3);
  assert.equal(bestStreak(['2026-12-30', '2026-12-29', '2026-12-28']), 3);
});

test('dayStates：7 天窗口内 done / makeup / today / missed / upcoming 状态', function () {
  const p = progress({
    startDate: '2026-12-28',
    checkinDates: ['2026-12-28', '2026-12-29'],
    makeupDates: ['2026-12-30']
  });
  // 今天 2026-12-31 = 第 4 天
  const states = dayStates(p, TODAY);
  assert.equal(states.length, 7);
  assert.deepEqual(states.map(function (s) { return s.state; }), ['done', 'done', 'makeup', 'today', 'upcoming', 'upcoming', 'upcoming']);
  assert.equal(states[3].isToday, true);
  assert.equal(states[3].date, '2026-12-31');
  assert.equal(states[6].date, '2027-01-03');
});

test('dayStates：错过的天标记 missed，且仅进行中挑战可给出补卡候选', function () {
  const p = progress({
    startDate: '2026-12-28',
    checkinDates: ['2026-12-28'],
    makeupDates: []
  });
  const states = dayStates(p, TODAY);
  assert.deepEqual(states.map(function (s) { return s.state; }), ['done', 'missed', 'missed', 'today', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(makeupCandidates(p, TODAY), [2, 3]);

  const expired = progress({
    startDate: '2026-12-28',
    endDate: '2027-01-03',
    checkinDates: ['2026-12-28'],
    status: 'expired'
  });
  // 状态为 expired 时 service 不再开放补卡（makeupCandidates 只按日期；由 service 的状态校验拦截）
  assert.deepEqual(makeupCandidates(expired, TODAY), [2, 3]);
});

test('statusFor：累计 7 天 → completed；超过 endDate → expired；否则 active', function () {
  const active = progress({ checkinDates: ['2026-12-31'] });
  assert.equal(statusFor(active, TODAY), 'active');

  const expired = progress({ startDate: '2026-12-20', endDate: '2026-12-26', checkinDates: ['2026-12-20'] });
  assert.equal(statusFor(expired, TODAY), 'expired');
  // endDate 当天仍为 active（UTC+8 当天未结束）
  assert.equal(statusFor(expired, '2026-12-26'), 'active');

  const done = progress({
    startDate: '2026-12-25',
    endDate: '2026-12-31',
    checkinDates: ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']
  });
  assert.equal(statusFor(done, TODAY), 'completed');

  // 已完成的状态保持 completed
  const doneByStatus = progress({ status: 'completed', startDate: '2026-12-20', endDate: '2026-12-26' });
  assert.equal(statusFor(doneByStatus, '2027-02-01'), 'completed');
});
