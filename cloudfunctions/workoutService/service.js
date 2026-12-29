'use strict';

const {
  appError,
  validateWorkoutPayload,
  validateProfilePatch,
  validateExercises,
  computeSummary
} = require('./lib/validate');

const USERS = 'users';
const WORKOUTS = 'workouts';

const PROFILE_DEFAULTS = {
  goal: '增肌',
  gear: ['健身房'],
  restSec: 90,
  currentPlanId: null,
  onboarded: false
};

// 云数据库 doc().get() 读取不存在的文档时会抛异常（errCode -1 / 文案含 does not exist / not exist）。
// 只有这种情况返回 null；超时、权限、网络等其他错误必须向上抛出，交给客户端重试。
function isDocNotFound(err) {
  if (!err) return false;
  const code = err.errCode !== undefined ? err.errCode : err.code;
  const msg = String(err.errMsg || err.message || '');
  if (code === 'DOCUMENT_NOT_FOUND' || code === 'DATABASE_DOCUMENT_NOT_EXIST') return true;
  if (/collection.*not\s*exist/i.test(msg)) return false;
  return /document.*(does not exist|not\s*exist)/i.test(msg);
}

// 训练记录使用确定性 _id（openid + clientId），重复提交落到同一文档，天然幂等
function workoutDocId(openid, clientId) {
  return 'w_' + openid + '_' + clientId;
}

function toProfile(doc) {
  if (!doc) return null;
  return {
    goal: doc.goal || PROFILE_DEFAULTS.goal,
    gear: Array.isArray(doc.gear) && doc.gear.length ? doc.gear : PROFILE_DEFAULTS.gear.slice(),
    restSec: typeof doc.restSec === 'number' ? doc.restSec : PROFILE_DEFAULTS.restSec,
    currentPlanId: doc.currentPlanId || null,
    onboarded: doc.onboarded === true,
    createdAt: doc.createdAt || 0,
    updatedAt: doc.updatedAt || 0
  };
}

function toWorkout(doc) {
  return {
    id: doc._id,
    clientId: doc.clientId || '',
    planId: doc.planId || '',
    planName: doc.planName || '',
    startedAt: doc.startedAt || 0,
    endedAt: doc.endedAt || 0,
    durationMin: doc.durationMin || 0,
    exercises: doc.exercises || [],
    doneSets: doc.doneSets || 0,
    setCount: doc.setCount || 0,
    volume: doc.volume || 0,
    createdAt: doc.createdAt || 0,
    updatedAt: doc.updatedAt || 0
  };
}

function createWorkoutService(options) {
  const db = options && options.db;
  const openid = options && options.openid;
  const now = (options && options.now) || Date.now;
  if (!db) throw new Error('createWorkoutService requires db');
  if (!openid) throw appError('UNAUTHENTICATED', '未获取到微信身份，请在小程序内重试');

  // 只把「文档不存在」当作 null；其余读取异常一律抛出，避免把服务故障误判为不存在后覆盖已有数据
  async function getDoc(collection, id) {
    try {
      const res = await db.collection(collection).doc(id).get();
      return res && res.data ? res.data : null;
    } catch (e) {
      if (isDocNotFound(e)) return null;
      throw appError('INTERNAL', '数据读取失败，请稍后重试');
    }
  }

  async function getProfile() {
    const doc = await getDoc(USERS, openid);
    return { profile: toProfile(doc) };
  }

  async function updateProfile(patch) {
    const clean = validateProfilePatch(patch);
    const existing = await getDoc(USERS, openid);
    const t = now();
    if (!existing) {
      const doc = Object.assign({}, PROFILE_DEFAULTS, clean, { owner: openid, createdAt: t, updatedAt: t });
      await db.collection(USERS).doc(openid).set({ data: doc });
      return { profile: toProfile(Object.assign({ _id: openid }, doc)) };
    }
    const next = Object.assign({}, existing, clean, { updatedAt: t });
    await db.collection(USERS).doc(openid).update({ data: Object.assign({}, clean, { updatedAt: t }) });
    return { profile: toProfile(next) };
  }

  async function listWorkouts() {
    const res = await db.collection(WORKOUTS).where({ owner: openid }).orderBy('startedAt', 'desc').limit(200).get();
    return { workouts: (res.data || []).map(toWorkout) };
  }

  async function getWorkout(id) {
    if (typeof id !== 'string' || !id.trim()) throw appError('INVALID_ARGUMENT', '记录标识不合法');
    const doc = await getDoc(WORKOUTS, id);
    if (!doc || doc.owner !== openid) throw appError('NOT_FOUND', '训练记录不存在或已删除');
    return { workout: toWorkout(doc) };
  }

  async function saveWorkout(payload) {
    const input = validateWorkoutPayload(payload, now());
    const id = workoutDocId(openid, input.clientId);
    const existing = await getDoc(WORKOUTS, id);
    if (existing) {
      return { workout: toWorkout(existing), duplicate: true };
    }
    const t = now();
    const doc = {
      owner: openid,
      clientId: input.clientId,
      planId: input.planId,
      planName: input.planName,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      durationMin: input.durationMin,
      exercises: input.exercises,
      doneSets: input.summary.doneSets,
      setCount: input.summary.setCount,
      volume: input.summary.volume,
      createdAt: t,
      updatedAt: t
    };
    await db.collection(WORKOUTS).doc(id).set({ data: doc });
    return { workout: toWorkout(Object.assign({ _id: id }, doc)), duplicate: false };
  }

  async function updateWorkout(payload) {
    if (!payload || typeof payload.id !== 'string' || !payload.id.trim()) {
      throw appError('INVALID_ARGUMENT', '记录标识不合法');
    }
    const exercises = validateExercises(payload.exercises);
    const summary = computeSummary(exercises);
    if (summary.doneSets < 1) throw appError('INVALID_ARGUMENT', '至少保留一组已完成的组');
    const existing = await getDoc(WORKOUTS, payload.id);
    if (!existing || existing.owner !== openid) throw appError('NOT_FOUND', '训练记录不存在或已删除');
    const update = {
      exercises: exercises,
      doneSets: summary.doneSets,
      setCount: summary.setCount,
      volume: summary.volume,
      updatedAt: now()
    };
    await db.collection(WORKOUTS).doc(payload.id).update({ data: update });
    return { workout: toWorkout(Object.assign({}, existing, update)) };
  }

  async function deleteWorkout(payload) {
    if (!payload || typeof payload.id !== 'string' || !payload.id.trim()) {
      throw appError('INVALID_ARGUMENT', '记录标识不合法');
    }
    const existing = await getDoc(WORKOUTS, payload.id);
    if (!existing || existing.owner !== openid) throw appError('NOT_FOUND', '训练记录不存在或已删除');
    await db.collection(WORKOUTS).doc(payload.id).remove();
    return { id: payload.id };
  }

  async function deleteAllWorkouts() {
    const res = await db.collection(WORKOUTS).where({ owner: openid }).remove();
    const removed = res && res.stats && typeof res.stats.removed === 'number' ? res.stats.removed : 0;
    return { removed: removed };
  }

  async function handleAction(event) {
    const action = event && event.action;
    const payload = (event && event.payload) || {};
    switch (action) {
      case 'getProfile':
        return getProfile();
      case 'updateProfile':
        return updateProfile(payload);
      case 'listWorkouts':
        return listWorkouts();
      case 'getWorkout':
        return getWorkout(payload.id);
      case 'saveWorkout':
        return saveWorkout(payload);
      case 'updateWorkout':
        return updateWorkout(payload);
      case 'deleteWorkout':
        return deleteWorkout(payload);
      case 'deleteAllWorkouts':
        return deleteAllWorkouts();
      default:
        throw appError('UNKNOWN_ACTION', '不支持的请求');
    }
  }

  return {
    getProfile: getProfile,
    updateProfile: updateProfile,
    listWorkouts: listWorkouts,
    getWorkout: getWorkout,
    saveWorkout: saveWorkout,
    updateWorkout: updateWorkout,
    deleteWorkout: deleteWorkout,
    deleteAllWorkouts: deleteAllWorkouts,
    handleAction: handleAction
  };
}

module.exports = {
  createWorkoutService: createWorkoutService,
  workoutDocId: workoutDocId
};
