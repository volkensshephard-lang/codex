'use strict';

const GOALS = ['增肌', '减脂', '基础体能'];
const GEARS = ['健身房', '哑铃', '自重'];
const REST_OPTIONS = [60, 90, 120];

const LIMITS = {
  maxExercises: 30,
  maxSets: 30,
  maxKg: 2000,
  maxReps: 500,
  maxName: 40,
  maxTarget: 60,
  maxTip: 300,
  maxPlanId: 32,
  maxPlanName: 60,
  maxClientId: 64
};

const MIN_TIMESTAMP = 1577836800000; // 2020-01-01 00:00:00 UTC
const MAX_DURATION_MIN = 600;

function appError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function invalid(message) {
  return appError('INVALID_ARGUMENT', message);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireString(value, label, maxLen) {
  if (typeof value !== 'string') throw invalid(label + '格式不正确');
  const s = value.trim();
  if (!s) throw invalid(label + '不能为空');
  if (s.length > maxLen) throw invalid(label + '过长');
  return s;
}

function optionalString(value, label, maxLen) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw invalid(label + '格式不正确');
  const s = value.trim();
  if (s.length > maxLen) throw invalid(label + '过长');
  return s;
}

function parseOptionalNumber(value, label) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) throw invalid(label + '必须是数字');
  return n;
}

function validateClientId(value) {
  if (typeof value !== 'string') throw invalid('记录标识格式不正确');
  const s = value.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(s)) throw invalid('记录标识格式不正确');
  return s;
}

function validateExercises(raw) {
  if (!Array.isArray(raw)) throw invalid('训练动作格式不正确');
  if (raw.length > LIMITS.maxExercises) throw invalid('动作数量过多');
  const cleaned = [];
  raw.forEach(function (ex) {
    if (!isPlainObject(ex)) throw invalid('动作格式不正确');
    const name = requireString(ex.name, '动作名称', LIMITS.maxName);
    const target = optionalString(ex.target, '目标提示', LIMITS.maxTarget);
    const tip = optionalString(ex.tip, '动作说明', LIMITS.maxTip);
    if (!Array.isArray(ex.sets)) throw invalid('组数据格式不正确');
    if (ex.sets.length > LIMITS.maxSets) throw invalid('组数量过多');
    const sets = [];
    ex.sets.forEach(function (s) {
      if (!isPlainObject(s)) throw invalid('组数据格式不正确');
      const kg = parseOptionalNumber(s.kg, '重量');
      const reps = parseOptionalNumber(s.reps, '次数');
      const done = s.done === true;
      if (kg !== null && (kg < 0 || kg > LIMITS.maxKg)) {
        throw invalid('重量应在 0–' + LIMITS.maxKg + ' kg 之间');
      }
      if (reps !== null && (!Number.isInteger(reps) || reps < 0 || reps > LIMITS.maxReps)) {
        throw invalid('次数应为 0–' + LIMITS.maxReps + ' 的整数');
      }
      if (done) {
        if (kg === null || reps === null) throw invalid('已完成的组需要填写重量和次数');
        if (reps < 1) throw invalid('已完成的组次数至少为 1');
      }
      sets.push({
        kg: kg === null ? null : Math.round(kg * 100) / 100,
        reps: reps,
        done: done
      });
    });
    // 丢弃完全空白的未完成组
    const kept = sets.filter(function (s) {
      return s.done || s.kg !== null || s.reps !== null;
    });
    if (kept.length === 0) return;
    cleaned.push({ name: name, target: target, tip: tip, sets: kept });
  });
  return cleaned;
}

function computeSummary(exercises) {
  let doneSets = 0;
  let setCount = 0;
  let volume = 0;
  (exercises || []).forEach(function (ex) {
    (ex.sets || []).forEach(function (s) {
      setCount += 1;
      if (s.done) {
        doneSets += 1;
        volume += (s.kg || 0) * (s.reps || 0);
      }
    });
  });
  return { doneSets: doneSets, setCount: setCount, volume: Math.round(volume) };
}

function validateWorkoutPayload(payload, now) {
  if (!isPlainObject(payload)) throw invalid('请求格式不正确');
  const clientId = validateClientId(payload.clientId);
  const planId = requireString(payload.planId, '计划标识', LIMITS.maxPlanId);
  const planName = requireString(payload.planName, '计划名称', LIMITS.maxPlanName);

  const startedAt = payload.startedAt;
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) throw invalid('开始时间格式不正确');
  if (startedAt < MIN_TIMESTAMP || startedAt > now + 24 * 60 * 60 * 1000) throw invalid('开始时间不合法');

  let endedAt = payload.endedAt;
  if (endedAt === undefined || endedAt === null) endedAt = now;
  if (typeof endedAt !== 'number' || !Number.isFinite(endedAt)) throw invalid('结束时间格式不正确');
  if (endedAt < startedAt) throw invalid('结束时间不能早于开始时间');
  if (endedAt > now + 5 * 60 * 1000) throw invalid('结束时间不合法');

  const exercises = validateExercises(payload.exercises);
  const summary = computeSummary(exercises);
  if (summary.doneSets < 1) throw invalid('至少完成一组才能保存');

  const durationMin = Math.min(MAX_DURATION_MIN, Math.max(1, Math.round((endedAt - startedAt) / 60000)));
  return {
    clientId: clientId,
    planId: planId,
    planName: planName,
    startedAt: startedAt,
    endedAt: endedAt,
    durationMin: durationMin,
    exercises: exercises,
    summary: summary
  };
}

function validateProfilePatch(patch) {
  if (!isPlainObject(patch)) throw invalid('请求格式不正确');
  const clean = {};
  let keys = 0;

  if (patch.goal !== undefined) {
    if (GOALS.indexOf(patch.goal) < 0) throw invalid('训练目标不合法');
    clean.goal = patch.goal;
    keys += 1;
  }
  if (patch.gear !== undefined) {
    if (!Array.isArray(patch.gear) || patch.gear.length === 0) throw invalid('器械条件不合法');
    const gear = [];
    patch.gear.forEach(function (g) {
      if (GEARS.indexOf(g) < 0) throw invalid('器械条件不合法');
      if (gear.indexOf(g) < 0) gear.push(g);
    });
    if (gear.length === 0) throw invalid('器械条件至少选择一项');
    clean.gear = gear;
    keys += 1;
  }
  if (patch.restSec !== undefined) {
    if (REST_OPTIONS.indexOf(patch.restSec) < 0) throw invalid('默认休息时长不合法');
    clean.restSec = patch.restSec;
    keys += 1;
  }
  if (patch.currentPlanId !== undefined) {
    if (patch.currentPlanId === null || patch.currentPlanId === '') {
      clean.currentPlanId = null;
    } else if (typeof patch.currentPlanId === 'string' && patch.currentPlanId.trim().length > 0 && patch.currentPlanId.trim().length <= LIMITS.maxPlanId) {
      clean.currentPlanId = patch.currentPlanId.trim();
    } else {
      throw invalid('计划标识不合法');
    }
    keys += 1;
  }
  if (patch.onboarded !== undefined) {
    if (typeof patch.onboarded !== 'boolean') throw invalid('引导状态不合法');
    clean.onboarded = patch.onboarded;
    keys += 1;
  }
  if (keys === 0) throw invalid('没有可更新内容');
  return clean;
}

module.exports = {
  GOALS: GOALS,
  GEARS: GEARS,
  REST_OPTIONS: REST_OPTIONS,
  appError: appError,
  validateClientId: validateClientId,
  validateExercises: validateExercises,
  computeSummary: computeSummary,
  validateWorkoutPayload: validateWorkoutPayload,
  validateProfilePatch: validateProfilePatch
};
