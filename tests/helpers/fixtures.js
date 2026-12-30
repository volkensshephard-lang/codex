'use strict';

const { CHALLENGE, CHALLENGE_DAYS } = require('../../cloudfunctions/challengeService/lib/content');

function challenge() {
  return {
    id: CHALLENGE._id,
    title: CHALLENGE.title,
    slogan: CHALLENGE.slogan,
    days: CHALLENGE.days,
    makeupLimit: CHALLENGE.makeupLimit,
    safety: CHALLENGE.safety
  };
}

function days() {
  return CHALLENGE_DAYS.map(function (d) {
    return {
      dayIndex: d.dayIndex,
      title: d.title,
      focus: d.focus,
      durationMin: d.durationMin,
      tip: d.tip,
      exercises: d.exercises.map(function (e) { return Object.assign({}, e); })
    };
  });
}

function baseStatuses() {
  return [
    { dayIndex: 1, date: '2026-12-28', state: 'done', isToday: false },
    { dayIndex: 2, date: '2026-12-29', state: 'missed', isToday: false },
    { dayIndex: 3, date: '2026-12-30', state: 'makeup', isToday: false },
    { dayIndex: 4, date: '2026-12-31', state: 'today', isToday: true },
    { dayIndex: 5, date: '2027-01-01', state: 'upcoming', isToday: false },
    { dayIndex: 6, date: '2027-01-02', state: 'upcoming', isToday: false },
    { dayIndex: 7, date: '2027-01-03', state: 'upcoming', isToday: false }
  ];
}

function makeProgress(overrides) {
  const base = {
    startDate: '2026-12-28',
    endDate: '2027-01-03',
    status: 'active',
    today: '2026-12-31',
    todayIndex: 4,
    checkinDates: ['2026-12-28', '2026-12-31'],
    makeupDates: ['2026-12-30'],
    completedDays: 3,
    currentStreak: 1,
    bestStreak: 1,
    makeupUsed: 1,
    makeupLimit: 3,
    makeupLeft: 2,
    todayChecked: false,
    todayCheckin: false,
    todayMakeup: false,
    dayStatuses: baseStatuses(),
    canMakeup: true,
    makeupCandidates: [2],
    remindQuota: 0,
    remindFallback: true
  };
  const merged = Object.assign(base, overrides || {});
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, 'dayStatuses')) merged.dayStatuses = overrides.dayStatuses;
  return merged;
}

function makeLogs(overrides) {
  return overrides || [
    { dayIndex: 1, date: '2026-12-28', isMakeup: false, completedAt: Date.parse('2026-12-28T10:30:00Z') },
    { dayIndex: 3, date: '2026-12-30', isMakeup: true, completedAt: Date.parse('2026-12-30T10:30:00Z') },
    { dayIndex: 4, date: '2026-12-31', isMakeup: false, completedAt: Date.parse('2026-12-31T10:30:00Z') }
  ];
}

function makeView(overrides) {
  const base = {
    joined: true,
    challenge: challenge(),
    days: days(),
    today: '2026-12-31',
    progress: makeProgress(),
    logs: makeLogs()
  };
  return Object.assign(base, overrides || {});
}

function makeNotJoined() {
  return { joined: false, challenge: challenge(), days: days(), today: '2026-12-31', progress: null, logs: [] };
}

module.exports = {
  challenge: challenge,
  days: days,
  baseStatuses: baseStatuses,
  makeProgress: makeProgress,
  makeLogs: makeLogs,
  makeView: makeView,
  makeNotJoined: makeNotJoined
};
