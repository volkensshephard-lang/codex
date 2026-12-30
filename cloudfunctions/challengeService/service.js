'use strict';

const { dateStr, addDays, diffDays } = require('./lib/date');
const {
  completedDays,
  currentStreak,
  bestStreak,
  dayStates,
  makeupCandidates,
  statusFor
} = require('./lib/progress');
const { CHALLENGE, CHALLENGE_DAYS } = require('./lib/content');

const CHALLENGE_ID = CHALLENGE._id;
const MAX_REMIND_QUOTA = 30;

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function isDocNotFound(err) {
  const msg = String((err && (err.errMsg || err.message)) || '');
  if (/collection/i.test(msg)) return false;
  if (/document\s+not\s+exist/i.test(msg) || /文档不存在/.test(msg)) return true;
  const code = err && (err.errCode !== undefined ? err.errCode : err.code);
  if (code === -502004) return true;
  return false;
}

async function getDoc(db, collection, id) {
  try {
    const res = await db.collection(collection).doc(id).get();
    return (res && res.data) || null;
  } catch (err) {
    if (isDocNotFound(err)) return null;
    throw makeError('INTERNAL', '数据读取失败，请稍后重试');
  }
}

async function listDocs(db, collection, query, orderField, orderDir, limit) {
  try {
    let ref = db.collection(collection).where(query || {});
    if (orderField && typeof ref.orderBy === 'function') {
      ref = ref.orderBy(orderField, orderDir || 'asc');
    }
    if (limit && typeof ref.limit === 'function') {
      ref = ref.limit(limit);
    }
    const res = await ref.get();
    return (res && res.data) || [];
  } catch (err) {
    throw makeError('INTERNAL', '数据读取失败，请稍后重试');
  }
}

async function setDoc(db, collection, id, data) {
  const payload = Object.assign({}, data);
  delete payload._id;
  try {
    await db.collection(collection).doc(id).set({ data: payload });
  } catch (err) {
    throw makeError('INTERNAL', '数据保存失败，请稍后重试');
  }
}

function progressDocId(openid) {
  return 'u_' + openid;
}

function logDocId(openid, challengeId, dayIndex) {
  return 'w_' + challengeId + '_' + openid + '_d' + dayIndex;
}

function publicChallenge(doc) {
  return {
    id: doc._id || CHALLENGE_ID,
    title: doc.title,
    slogan: doc.slogan,
    days: doc.days || 7,
    makeupLimit: typeof doc.makeupLimit === 'number' ? doc.makeupLimit : 3,
    safety: doc.safety || CHALLENGE.safety
  };
}

function publicDay(doc) {
  return {
    dayIndex: doc.dayIndex,
    title: doc.title,
    focus: doc.focus,
    durationMin: doc.durationMin,
    tip: doc.tip,
    exercises: Array.isArray(doc.exercises) ? doc.exercises : []
  };
}

function createChallengeService(opts) {
  const db = opts && opts.db;
  const openid = opts && opts.openid;
  const nowFn = (opts && opts.now) || Date.now;
  if (!openid) throw makeError('UNAUTHENTICATED', '未获取到微信身份，请在小程序内重试');
  if (!db) throw makeError('INTERNAL', '数据库不可用');

  function now() {
    return nowFn();
  }

  async function loadConfig() {
    let challenge = await getDoc(db, 'challenges', CHALLENGE_ID);
    if (!challenge) challenge = CHALLENGE;
    let days = await listDocs(db, 'challengeDays', { challengeId: CHALLENGE_ID }, 'dayIndex', 'asc', 20);
    if (!days.length) days = CHALLENGE_DAYS;
    return {
      challenge: publicChallenge(challenge),
      days: days.map(publicDay)
    };
  }

  async function readProgress() {
    return getDoc(db, 'userProgress', progressDocId(openid));
  }

  async function writeProgress(doc) {
    await setDoc(db, 'userProgress', progressDocId(openid), doc);
  }

  async function loadLogs() {
    return listDocs(db, 'workoutLogs', { owner: openid, challengeId: CHALLENGE_ID }, 'completedAt', 'desc', 30);
  }

  function buildView(progress, config, logs) {
    const today = dateStr(now());
    if (!progress) {
      return {
        joined: false,
        challenge: config.challenge,
        days: config.days,
        today: today,
        progress: null,
        logs: []
      };
    }
    const checkinDates = Array.isArray(progress.checkinDates) ? progress.checkinDates.slice() : [];
    const makeupDates = Array.isArray(progress.makeupDates) ? progress.makeupDates.slice() : [];
    const total = completedDays(checkinDates, makeupDates);
    const streak = currentStreak(checkinDates, today);
    const states = dayStates(progress, today);
    const makeupUsed = makeupDates.length;
    const candidates = progress.status === 'active' ? makeupCandidates(progress, today) : [];
    const todayCheckin = checkinDates.indexOf(today) >= 0;
    const todayMakeup = makeupDates.indexOf(today) >= 0;
    const rawIndex = diffDays(progress.startDate, today) + 1;
    const todayIndex = rawIndex >= 1 && rawIndex <= 7 ? rawIndex : null;
    const quota = Math.max(0, progress.remindQuota || 0);
    return {
      joined: true,
      challenge: config.challenge,
      days: config.days,
      today: today,
      progress: {
        startDate: progress.startDate,
        endDate: progress.endDate,
        status: progress.status,
        today: today,
        todayIndex: todayIndex,
        checkinDates: checkinDates,
        makeupDates: makeupDates,
        completedDays: total,
        currentStreak: streak,
        bestStreak: bestStreak(checkinDates),
        makeupUsed: makeupUsed,
        makeupLimit: config.challenge.makeupLimit,
        makeupLeft: Math.max(0, config.challenge.makeupLimit - makeupUsed),
        todayChecked: todayCheckin || todayMakeup,
        todayCheckin: todayCheckin,
        todayMakeup: todayMakeup,
        dayStatuses: states,
        canMakeup: candidates.length > 0 && makeupUsed < config.challenge.makeupLimit,
        makeupCandidates: candidates,
        remindQuota: quota,
        remindFallback: progress.status === 'active' && !todayCheckin && !todayMakeup && quota <= 0
      },
      logs: (logs || []).map(function (l) {
        return {
          dayIndex: l.dayIndex,
          date: l.date,
          isMakeup: !!l.isMakeup,
          completedAt: l.completedAt
        };
      })
    };
  }

  async function syncStatus(progress, today) {
    const next = statusFor(progress, today);
    if (next !== progress.status) {
      progress.status = next;
      progress.updatedAt = now();
      await writeProgress(progress);
    }
    return progress.status;
  }

  async function getChallenge() {
    const config = await loadConfig();
    return config;
  }

  async function getProgress() {
    const config = await loadConfig();
    const progress = await readProgress();
    if (!progress) {
      return buildView(null, config, []);
    }
    await syncStatus(progress, dateStr(now()));
    const logs = await loadLogs();
    return buildView(progress, config, logs);
  }

  // 加入即开赛：首次创建进度（7 个自然日，UTC+8 零点切分）。
  // 幂等：已有进度直接返回现状，不重置开始日期；已完成/已结束也不自动重开（重开走 restartChallenge）。
  async function joinChallenge() {
    const config = await loadConfig();
    const today = dateStr(now());
    let progress = await readProgress();
    if (progress) {
      await syncStatus(progress, today);
      return buildView(progress, config, await loadLogs());
    }
    const ts = now();
    progress = {
      owner: openid,
      challengeId: CHALLENGE_ID,
      startedAt: ts,
      startDate: today,
      endDate: addDays(today, 6),
      checkinDates: [],
      makeupDates: [],
      status: 'active',
      remindQuota: 0,
      lastPreviewDate: null,
      lastUrgeDate: null,
      createdAt: ts,
      updatedAt: ts
    };
    await writeProgress(progress);
    return buildView(progress, config, []);
  }

  // 今日打卡：dayIndex 由服务端按 UTC+8 今日计算（可选校验入参，不信任客户端）。
  // 幂等：同一天重复提交返回 duplicate:true，只保留一条 WorkoutLog，不重复计入。
  async function checkin(payload) {
    const config = await loadConfig();
    const today = dateStr(now());
    const progress = await readProgress();
    if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
    const status = await syncStatus(progress, today);
    if (status === 'completed') throw makeError('CHALLENGE_FINISHED', '挑战已经完成，可查看挑战结果');
    if (status === 'expired') throw makeError('CHALLENGE_ENDED', '挑战周期已结束，无法继续打卡');
    const idx = diffDays(progress.startDate, today) + 1;
    if (idx < 1 || idx > config.challenge.days) throw makeError('CHALLENGE_ENDED', '今天不在挑战周期内');
    if (payload && payload.dayIndex !== undefined) {
      if (typeof payload.dayIndex !== 'number' || payload.dayIndex !== idx) {
        throw makeError('DAY_NOT_AVAILABLE', '只能完成今天的训练任务');
      }
    }
    const id = logDocId(openid, CHALLENGE_ID, idx);
    const existing = await getDoc(db, 'workoutLogs', id);
    const checkinDates = Array.isArray(progress.checkinDates) ? progress.checkinDates : [];
    const makeupDates = Array.isArray(progress.makeupDates) ? progress.makeupDates : [];
    if (existing || checkinDates.indexOf(today) >= 0 || makeupDates.indexOf(today) >= 0) {
      return Object.assign({ duplicate: true }, buildView(progress, config, await loadLogs()));
    }
    const ts = now();
    await setDoc(db, 'workoutLogs', id, {
      owner: openid,
      challengeId: CHALLENGE_ID,
      dayIndex: idx,
      date: today,
      isMakeup: false,
      completedAt: ts,
      createdAt: ts
    });
    progress.checkinDates = checkinDates.concat([today]).filter(function (d, i, arr) {
      return arr.indexOf(d) === i;
    }).sort();
    progress.makeupDates = makeupDates.slice();
    progress.status = statusFor(progress, today);
    progress.updatedAt = ts;
    await writeProgress(progress);
    return Object.assign({ duplicate: false }, buildView(progress, config, await loadLogs()));
  }

  // 补卡：仅可补过去（严格早于今天）的漏签天；每周期上限 3 次；补卡计入累计完成、不计入连续。
  // 幂等：同一 dayIndex 重复补卡返回 duplicate:true，不重复消耗次数。
  async function makeup(payload) {
    const config = await loadConfig();
    const dayIndex = payload && payload.dayIndex;
    if (typeof dayIndex !== 'number' || Math.floor(dayIndex) !== dayIndex || dayIndex < 1 || dayIndex > config.challenge.days) {
      throw makeError('INVALID_ARGUMENT', '补卡日期无效');
    }
    const today = dateStr(now());
    const progress = await readProgress();
    if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
    const status = await syncStatus(progress, today);
    if (status === 'completed') throw makeError('CHALLENGE_FINISHED', '挑战已经完成，无需补卡');
    if (status === 'expired') throw makeError('CHALLENGE_ENDED', '挑战周期已结束，无法补卡');
    const targetDate = addDays(progress.startDate, dayIndex - 1);
    const delta = diffDays(targetDate, today);
    if (delta === 0) throw makeError('MAKEUP_NOT_ALLOWED', '今天还没结束，直接完成今日打卡即可');
    if (delta < 0) throw makeError('MAKEUP_NOT_ALLOWED', '这一天还没到，不能补卡');
    const id = logDocId(openid, CHALLENGE_ID, dayIndex);
    const existing = await getDoc(db, 'workoutLogs', id);
    const checkinDates = Array.isArray(progress.checkinDates) ? progress.checkinDates : [];
    const makeupDates = Array.isArray(progress.makeupDates) ? progress.makeupDates : [];
    if (existing || checkinDates.indexOf(targetDate) >= 0 || makeupDates.indexOf(targetDate) >= 0) {
      return Object.assign({ duplicate: true }, buildView(progress, config, await loadLogs()));
    }
    if (makeupDates.length >= config.challenge.makeupLimit) {
      throw makeError('MAKEUP_LIMIT_REACHED', '补卡次数已用完（每周期最多 ' + config.challenge.makeupLimit + ' 次）');
    }
    const ts = now();
    await setDoc(db, 'workoutLogs', id, {
      owner: openid,
      challengeId: CHALLENGE_ID,
      dayIndex: dayIndex,
      date: targetDate,
      isMakeup: true,
      completedAt: ts,
      createdAt: ts
    });
    progress.checkinDates = checkinDates.slice();
    progress.makeupDates = makeupDates.concat([targetDate]).filter(function (d, i, arr) {
      return arr.indexOf(d) === i;
    }).sort();
    progress.status = statusFor(progress, today);
    progress.updatedAt = ts;
    await writeProgress(progress);
    return Object.assign({ duplicate: false }, buildView(progress, config, await loadLogs()));
  }

  // 重新开始挑战：仅已完成或已结束的挑战可重开；重开会清空旧打卡记录并开启新的 7 天周期。
  // 幂等：进行中的挑战再次调用直接返回现状，不重复重置。
  async function restartChallenge() {
    const config = await loadConfig();
    const today = dateStr(now());
    const progress = await readProgress();
    if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
    const status = await syncStatus(progress, today);
    if (status === 'active') {
      return Object.assign({ duplicate: true }, buildView(progress, config, await loadLogs()));
    }
    try {
      await db.collection('workoutLogs').where({ owner: openid, challengeId: CHALLENGE_ID }).remove();
    } catch (err) {
      throw makeError('INTERNAL', '清理旧记录失败，请稍后重试');
    }
    const ts = now();
    progress.startedAt = ts;
    progress.startDate = today;
    progress.endDate = addDays(today, 6);
    progress.checkinDates = [];
    progress.makeupDates = [];
    progress.status = 'active';
    progress.lastPreviewDate = null;
    progress.lastUrgeDate = null;
    progress.updatedAt = ts;
    await writeProgress(progress);
    return Object.assign({ duplicate: false, restarted: true }, buildView(progress, config, []));
  }

  // 记录订阅授权额度：客户端在交互中 requestSubscribeMessage 成功一次记 1 次。
  // 额度只用于「尽力而为」的定时提醒，耗尽后静默并由页内兜底提示。
  async function recordSubscribe(payload) {
    const count = payload && payload.count !== undefined ? payload.count : 1;
    if (typeof count !== 'number' || Math.floor(count) !== count || count < 1 || count > 3) {
      throw makeError('INVALID_ARGUMENT', '订阅次数无效');
    }
    const config = await loadConfig();
    const progress = await readProgress();
    if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
    progress.remindQuota = Math.min(MAX_REMIND_QUOTA, Math.max(0, progress.remindQuota || 0) + count);
    progress.updatedAt = now();
    await writeProgress(progress);
    return buildView(progress, config, await loadLogs());
  }

  async function handleAction(event) {
    const action = event && event.action;
    const payload = event && event.payload && typeof event.payload === 'object' ? event.payload : {};
    switch (action) {
      case 'getChallenge':
        return getChallenge();
      case 'getProgress':
        return getProgress();
      case 'joinChallenge':
        return joinChallenge();
      case 'checkin':
        return checkin(payload);
      case 'makeup':
        return makeup(payload);
      case 'restartChallenge':
        return restartChallenge();
      case 'recordSubscribe':
        return recordSubscribe(payload);
      default:
        throw makeError('UNKNOWN_ACTION', '不支持的操作');
    }
  }

  return {
    getChallenge: getChallenge,
    getProgress: getProgress,
    joinChallenge: joinChallenge,
    checkin: checkin,
    makeup: makeup,
    restartChallenge: restartChallenge,
    recordSubscribe: recordSubscribe,
    handleAction: handleAction
  };
}

module.exports = {
  createChallengeService: createChallengeService,
  progressDocId: progressDocId,
  logDocId: logDocId,
  CHALLENGE_ID: CHALLENGE_ID
};
