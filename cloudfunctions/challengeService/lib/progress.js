'use strict';

const { addDays, diffDays } = require('./date');

// 累计完成天数：真实打卡 + 补卡按日期去重（补卡计入累计完成）
function completedDays(checkinDates, makeupDates) {
  const set = {};
  (checkinDates || []).concat(makeupDates || []).forEach(function (d) {
    if (d) set[d] = true;
  });
  return Object.keys(set).length;
}

// 当前连续天数：只统计真实打卡（checkinDates）；补卡日不参与，且会打断连续。
// 今天还没打卡时允许从昨天起算（今天未结束不算断签）。
function currentStreak(checkinDates, today) {
  const set = {};
  (checkinDates || []).forEach(function (d) { set[d] = true; });
  let cursor = today;
  let streak = 0;
  if (!set[cursor]) cursor = addDays(cursor, -1);
  while (set[cursor]) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

// 历史最长连续天数（只统计真实打卡，口径与当前连续一致）
function bestStreak(checkinDates) {
  const dates = (checkinDates || []).slice().sort();
  let best = 0;
  let run = 0;
  let prev = null;
  dates.forEach(function (d) {
    if (prev && diffDays(prev, d) === 1) run += 1;
    else run = 1;
    if (run > best) best = run;
    prev = d;
  });
  return best;
}

// 7 天窗口内每天的状态：done(已打卡) / makeup(已补卡) / today(今天未完成) / missed(已错过) / upcoming(未到)
function dayStates(progress, today) {
  const checkin = {};
  const makeup = {};
  (progress.checkinDates || []).forEach(function (d) { checkin[d] = true; });
  (progress.makeupDates || []).forEach(function (d) { makeup[d] = true; });
  const list = [];
  for (let i = 1; i <= 7; i += 1) {
    const date = addDays(progress.startDate, i - 1);
    let state;
    if (checkin[date]) state = 'done';
    else if (makeup[date]) state = 'makeup';
    else if (diffDays(today, date) > 0) state = 'upcoming';
    else if (date === today) state = 'today';
    else state = 'missed';
    list.push({ dayIndex: i, date: date, state: state, isToday: date === today });
  }
  return list;
}

// 可补卡的 dayIndex 列表：仅进行中的挑战、过去（严格早于今天）且未完成的天
function makeupCandidates(progress, today) {
  return dayStates(progress, today).filter(function (s) {
    return s.state === 'missed';
  }).map(function (s) {
    return s.dayIndex;
  });
}

// 周期状态：累计完成达到 7 天 → completed；今天晚于 endDate → expired；否则 active
function statusFor(progress, today) {
  const total = completedDays(progress.checkinDates, progress.makeupDates);
  if (progress.status === 'completed' || total >= 7) return 'completed';
  if (diffDays(progress.endDate, today) > 0) return 'expired';
  return 'active';
}

module.exports = {
  completedDays: completedDays,
  currentStreak: currentStreak,
  bestStreak: bestStreak,
  dayStates: dayStates,
  makeupCandidates: makeupCandidates,
  statusFor: statusFor
};
