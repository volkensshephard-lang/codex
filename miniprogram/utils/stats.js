'use strict';

const format = require('./format');

function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addDays(ts, days) {
  const d = new Date(ts);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

// 周一为一周的开始
function startOfWeek(ts) {
  const d = new Date(startOfDay(ts));
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return d.getTime();
}

function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// 训练量：仅统计已完成（done）的组，重量 × 次数后求和
function summarizeExercises(exercises) {
  let doneSets = 0;
  let setCount = 0;
  let volume = 0;
  (exercises || []).forEach(function (ex) {
    const sets = (ex && ex.sets) || [];
    sets.forEach(function (set) {
      setCount += 1;
      const kg = numOrNull(set.kg);
      const reps = numOrNull(set.reps);
      if (set.done) {
        doneSets += 1;
        if (kg !== null && reps !== null) volume += kg * reps;
      }
    });
  });
  return { doneSets: doneSets, setCount: setCount, volume: Math.round(volume) };
}

function workoutVolume(workout) {
  if (!workout) return 0;
  if (typeof workout.volume === 'number') return workout.volume;
  return summarizeExercises(workout.exercises).volume;
}

function hasWorkoutInRange(workouts, start, end) {
  for (let i = 0; i < workouts.length; i += 1) {
    const t = workouts[i].startedAt;
    if (t >= start && t < end) return true;
  }
  return false;
}

// 首页打卡条 + 统计概览：本周次数 / 本周训练量 / 连续周数
function buildOverview(workouts, now) {
  const list = workouts || [];
  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 7);
  const todayStart = startOfDay(now);

  let weekCount = 0;
  let weekVolume = 0;
  list.forEach(function (w) {
    if (w.startedAt >= weekStart && w.startedAt < weekEnd) {
      weekCount += 1;
      weekVolume += workoutVolume(w);
    }
  });

  const labels = ['一', '二', '三', '四', '五', '六', '日'];
  const weekDays = [];
  for (let i = 0; i < 7; i += 1) {
    const dayStart = addDays(weekStart, i);
    weekDays.push({
      label: labels[i],
      done: hasWorkoutInRange(list, dayStart, addDays(dayStart, 1)),
      today: dayStart === todayStart
    });
  }

  // 连续周数：本周有记录从本周起算；本周还没练则从上周起算
  let cursor = weekStart;
  if (!hasWorkoutInRange(list, cursor, addDays(cursor, 7))) {
    cursor = addDays(cursor, -7);
  }
  let streakWeeks = 0;
  while (streakWeeks < 520 && hasWorkoutInRange(list, cursor, addDays(cursor, 7))) {
    streakWeeks += 1;
    cursor = addDays(cursor, -7);
  }

  return {
    weekDays: weekDays,
    weekCount: weekCount,
    weekVolume: weekVolume,
    streakWeeks: streakWeeks
  };
}

// 训练量趋势柱状图：近 7 天按天；近 30 天按 5 天 × 6 组聚合
function buildTrend(workouts, range, now) {
  const list = workouts || [];
  const todayStart = startOfDay(now);
  const buckets = [];
  const is30 = range === '30d';

  if (is30) {
    for (let i = 0; i < 6; i += 1) {
      const start = addDays(todayStart, -29 + i * 5);
      buckets.push({ start: start, end: addDays(start, 5), label: format.formatDateShort(start) });
    }
  } else {
    for (let i = 6; i >= 0; i -= 1) {
      const start = addDays(todayStart, -i);
      buckets.push({
        start: start,
        end: addDays(start, 1),
        label: format.WEEKDAY_SHORT[new Date(start).getDay()]
      });
    }
  }

  const totalStart = buckets[0].start;
  const totalEnd = buckets[buckets.length - 1].end;
  let totalCount = 0;
  let totalVolume = 0;
  list.forEach(function (w) {
    if (w.startedAt >= totalStart && w.startedAt < totalEnd) {
      totalCount += 1;
      totalVolume += workoutVolume(w);
    }
  });

  const values = buckets.map(function (b) {
    let value = 0;
    list.forEach(function (w) {
      if (w.startedAt >= b.start && w.startedAt < b.end) value += workoutVolume(w);
    });
    return value;
  });

  let max = 0;
  values.forEach(function (v) {
    if (v > max) max = v;
  });

  let latestIdx = -1;
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (values[i] > 0) {
      latestIdx = i;
      break;
    }
  }

  const bars = buckets.map(function (b, i) {
    const value = values[i];
    return {
      label: b.label,
      value: value,
      valueText: value > 0 ? format.formatNumber(value) : '',
      heightPct: max > 0 && value > 0 ? Math.max(4, Math.round((value / max) * 100)) : 0,
      hot: value > 0 && (i === latestIdx || value === max)
    };
  });

  const days = is30 ? 30 : 7;
  return {
    bars: bars,
    totalCount: totalCount,
    totalVolume: totalVolume,
    max: max,
    summaryText: '近 ' + days + ' 天训练 ' + totalCount + ' 次，总训练量 ' + format.formatNumber(totalVolume) + ' kg'
  };
}

function buildHistoryRow(workout, now) {
  const summary = summarizeExercises(workout.exercises);
  const doneSets = typeof workout.doneSets === 'number' ? workout.doneSets : summary.doneSets;
  return {
    id: workout.id,
    dateText: format.historyDateLabel(workout.startedAt, now),
    planName: workout.planName || '训练',
    metaText: doneSets + ' 组 · ' + format.formatDuration(workout.durationMin),
    volumeText: format.formatNumber(workout.volume) + ' kg'
  };
}

module.exports = {
  startOfDay: startOfDay,
  addDays: addDays,
  startOfWeek: startOfWeek,
  summarizeExercises: summarizeExercises,
  workoutVolume: workoutVolume,
  buildOverview: buildOverview,
  buildTrend: buildTrend,
  buildHistoryRow: buildHistoryRow
};
