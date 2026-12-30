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

// 事务内只允许单记录操作（doc().get/set/update/remove），不使用 where 批量操作。
async function txGet(tx, collection, id) {
  try {
    const res = await tx.collection(collection).doc(id).get();
    return (res && res.data) || null;
  } catch (err) {
    if (isDocNotFound(err)) return null;
    throw err;
  }
}

async function txSet(tx, collection, id, data) {
  const payload = Object.assign({}, data);
  delete payload._id;
  await tx.collection(collection).doc(id).set({ data: payload });
}

async function txUpdate(tx, collection, id, data) {
  const payload = Object.assign({}, data);
  delete payload._id;
  await tx.collection(collection).doc(id).update({ data: payload });
}

// 统一事务入口：保留业务错误码，其余数据库/冲突错误收敛为 INTERNAL。
async function withTx(db, fn) {
  if (!db || typeof db.runTransaction !== 'function') {
    throw makeError('INTERNAL', '数据库不可用');
  }
  try {
    return await db.runTransaction(fn);
  } catch (err) {
    if (err && err.code && err.code !== 'TX_CONFLICT' && err.code !== 'INTERNAL') throw err;
    throw makeError('INTERNAL', '数据保存失败，请稍后重试');
  }
}

function progressDocId(openid) {
  return 'u_' + openid;
}

// 周期标识：每个周期唯一（cycleSeq 每次重开 +1），加入重开日志 _id 防止跨周期冲突。
function resolveCycle(progress) {
  if (!progress) return { cycleSeq: 0, cycleId: null };
  const seq = Number.isInteger(progress.cycleSeq) && progress.cycleSeq >= 0 ? progress.cycleSeq : 0;
  const cycleId = progress.cycleId || ('c_' + progress.startDate + '_s' + seq);
  return { cycleSeq: seq, cycleId: cycleId };
}

function makeCycleId(startDate, seq) {
  return 'c_' + startDate + '_s' + seq;
}

function logDocId(openid, challengeId, cycleId, dayIndex) {
  return 'w_' + challengeId + '_' + cycleId + '_' + openid + '_d' + dayIndex;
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

  async function loadLogs(progress) {
    const cycle = resolveCycle(progress);
    return listDocs(db, 'workoutLogs', {
      owner: openid,
      challengeId: CHALLENGE_ID,
      cycleId: cycle.cycleId
    }, 'completedAt', 'desc', 30);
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
        cycleSeq: resolveCycle(progress).cycleSeq,
        cycleId: resolveCycle(progress).cycleId,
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

  async function syncStatusInTx(tx, progress) {
    const today = dateStr(now());
    const next = statusFor(progress, today);
    if (next !== progress.status) {
      progress.status = next;
      progress.updatedAt = now();
      await txUpdate(tx, 'userProgress', progressDocId(openid), {
        status: next,
        updatedAt: progress.updatedAt
      });
    }
    return progress.status;
  }

  async function getChallenge() {
    return loadConfig();
  }

  async function getProgress() {
    const config = await loadConfig();
    const out = await withTx(db, async function (tx) {
      const progress = await txGet(tx, 'userProgress', progressDocId(openid));
      if (!progress) return { progress: null };
      await syncStatusInTx(tx, progress);
      return { progress: progress };
    });
    return buildView(out.progress, config, out.progress ? await loadLogs(out.progress) : []);
  }

  // 加入即开赛：首次创建进度（7 个自然日，UTC+8 零点切分）。
  // 幂等：事务内已有进度直接返回现状，不重置开始日期；已完成/已结束也不自动重开。
  async function joinChallenge() {
    const config = await loadConfig();
    const today = dateStr(now());
    const out = await withTx(db, async function (tx) {
      let progress = await txGet(tx, 'userProgress', progressDocId(openid));
      if (progress) {
        await syncStatusInTx(tx, progress);
        return { progress: progress };
      }
      const ts = now();
      const cycleSeq = 0;
      progress = {
        owner: openid,
        challengeId: CHALLENGE_ID,
        cycleSeq: cycleSeq,
        cycleId: makeCycleId(today, cycleSeq),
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
      await txSet(tx, 'userProgress', progressDocId(openid), progress);
      return { progress: progress };
    });
    return buildView(out.progress, config, out.progress ? await loadLogs(out.progress) : []);
  }

  // 今日打卡：dayIndex 由服务端按 UTC+8 今日计算（可选校验入参，不信任客户端）。
  // 事务内完成「读进度 + 读日志 + 写日志 + 局部更新进度」，避免并发整文档 set 覆盖。
  async function checkin(payload) {
    const config = await loadConfig();
    const today = dateStr(now());
    const out = await withTx(db, async function (tx) {
      const progress = await txGet(tx, 'userProgress', progressDocId(openid));
      if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
      const status = await syncStatusInTx(tx, progress);
      if (status === 'completed') throw makeError('CHALLENGE_FINISHED', '挑战已经完成，可查看挑战结果');
      if (status === 'expired') throw makeError('CHALLENGE_ENDED', '挑战周期已结束，无法继续打卡');
      const idx = diffDays(progress.startDate, today) + 1;
      if (idx < 1 || idx > config.challenge.days) throw makeError('CHALLENGE_ENDED', '今天不在挑战周期内');
      if (payload && payload.dayIndex !== undefined) {
        if (typeof payload.dayIndex !== 'number' || payload.dayIndex !== idx) {
          throw makeError('DAY_NOT_AVAILABLE', '只能完成今天的训练任务');
        }
      }
      const cycle = resolveCycle(progress);
      const id = logDocId(openid, CHALLENGE_ID, cycle.cycleId, idx);
      const existing = await txGet(tx, 'workoutLogs', id);
      const checkinDates = Array.isArray(progress.checkinDates) ? progress.checkinDates : [];
      const makeupDates = Array.isArray(progress.makeupDates) ? progress.makeupDates : [];
      if (existing || checkinDates.indexOf(today) >= 0 || makeupDates.indexOf(today) >= 0) {
        return { duplicate: true, progress: progress };
      }
      const ts = now();
      await txSet(tx, 'workoutLogs', id, {
        owner: openid,
        challengeId: CHALLENGE_ID,
        cycleId: cycle.cycleId,
        dayIndex: idx,
        date: today,
        isMakeup: false,
        completedAt: ts,
        createdAt: ts
      });
      const nextCheckins = checkinDates.concat([today]).filter(function (d, i, arr) {
        return arr.indexOf(d) === i;
      }).sort();
      const next = Object.assign({}, progress, {
        cycleSeq: cycle.cycleSeq,
        cycleId: cycle.cycleId,
        checkinDates: nextCheckins,
        makeupDates: makeupDates.slice(),
        status: statusFor(Object.assign({}, progress, { checkinDates: nextCheckins }), today),
        updatedAt: ts
      });
      await txUpdate(tx, 'userProgress', progressDocId(openid), {
        cycleSeq: cycle.cycleSeq,
        cycleId: cycle.cycleId,
        checkinDates: nextCheckins,
        makeupDates: makeupDates.slice(),
        status: next.status,
        updatedAt: ts
      });
      return { duplicate: false, progress: next };
    });
    return Object.assign({ duplicate: out.duplicate }, buildView(out.progress, config, await loadLogs(out.progress)));
  }

  // 补卡：仅可补过去（严格早于今天）的漏签天；每周期上限 3 次；补卡计入累计完成、不计入连续。
  async function makeup(payload) {
    const config = await loadConfig();
    const dayIndex = payload && payload.dayIndex;
    if (typeof dayIndex !== 'number' || Math.floor(dayIndex) !== dayIndex || dayIndex < 1 || dayIndex > config.challenge.days) {
      throw makeError('INVALID_ARGUMENT', '补卡日期无效');
    }
    const today = dateStr(now());
    const out = await withTx(db, async function (tx) {
      const progress = await txGet(tx, 'userProgress', progressDocId(openid));
      if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
      const status = await syncStatusInTx(tx, progress);
      if (status === 'completed') throw makeError('CHALLENGE_FINISHED', '挑战已经完成，无需补卡');
      if (status === 'expired') throw makeError('CHALLENGE_ENDED', '挑战周期已结束，无法补卡');
      const targetDate = addDays(progress.startDate, dayIndex - 1);
      const delta = diffDays(targetDate, today);
      if (delta === 0) throw makeError('MAKEUP_NOT_ALLOWED', '今天还没结束，直接完成今日打卡即可');
      if (delta < 0) throw makeError('MAKEUP_NOT_ALLOWED', '这一天还没到，不能补卡');
      const cycle = resolveCycle(progress);
      const id = logDocId(openid, CHALLENGE_ID, cycle.cycleId, dayIndex);
      const existing = await txGet(tx, 'workoutLogs', id);
      const checkinDates = Array.isArray(progress.checkinDates) ? progress.checkinDates : [];
      const makeupDates = Array.isArray(progress.makeupDates) ? progress.makeupDates : [];
      if (existing || checkinDates.indexOf(targetDate) >= 0 || makeupDates.indexOf(targetDate) >= 0) {
        return { duplicate: true, progress: progress };
      }
      if (makeupDates.length >= config.challenge.makeupLimit) {
        throw makeError('MAKEUP_LIMIT_REACHED', '补卡次数已用完（每周期最多 ' + config.challenge.makeupLimit + ' 次）');
      }
      const ts = now();
      await txSet(tx, 'workoutLogs', id, {
        owner: openid,
        challengeId: CHALLENGE_ID,
        cycleId: cycle.cycleId,
        dayIndex: dayIndex,
        date: targetDate,
        isMakeup: true,
        completedAt: ts,
        createdAt: ts
      });
      const nextMakeups = makeupDates.concat([targetDate]).filter(function (d, i, arr) {
        return arr.indexOf(d) === i;
      }).sort();
      const next = Object.assign({}, progress, {
        cycleSeq: cycle.cycleSeq,
        cycleId: cycle.cycleId,
        checkinDates: checkinDates.slice(),
        makeupDates: nextMakeups,
        status: statusFor(Object.assign({}, progress, { makeupDates: nextMakeups }), today),
        updatedAt: ts
      });
      await txUpdate(tx, 'userProgress', progressDocId(openid), {
        cycleSeq: cycle.cycleSeq,
        cycleId: cycle.cycleId,
        checkinDates: checkinDates.slice(),
        makeupDates: nextMakeups,
        status: next.status,
        updatedAt: ts
      });
      return { duplicate: false, progress: next };
    });
    return Object.assign({ duplicate: out.duplicate }, buildView(out.progress, config, await loadLogs(out.progress)));
  }

  // 重新开始挑战：仅已完成或已结束的挑战可重开；生成新 cycleId，旧周期日志保留作历史、不参与新周期统计。
  async function restartChallenge() {
    const config = await loadConfig();
    const today = dateStr(now());
    const out = await withTx(db, async function (tx) {
      const progress = await txGet(tx, 'userProgress', progressDocId(openid));
      if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
      const status = await syncStatusInTx(tx, progress);
      if (status === 'active') {
        return { duplicate: true, progress: progress, restarted: false };
      }
      const ts = now();
      const nextSeq = resolveCycle(progress).cycleSeq + 1;
      const next = Object.assign({}, progress, {
        startedAt: ts,
        startDate: today,
        endDate: addDays(today, 6),
        cycleSeq: nextSeq,
        cycleId: makeCycleId(today, nextSeq),
        checkinDates: [],
        makeupDates: [],
        status: 'active',
        lastPreviewDate: null,
        lastUrgeDate: null,
        updatedAt: ts
      });
      await txSet(tx, 'userProgress', progressDocId(openid), next);
      return { duplicate: false, progress: next, restarted: true };
    });
    return Object.assign(
      { duplicate: out.duplicate, restarted: out.restarted },
      buildView(out.progress, config, out.restarted ? [] : await loadLogs(out.progress))
    );
  }

  // 记录订阅授权额度：事务内原子累加并封顶，避免与打卡/提醒并发互相覆盖。
  async function recordSubscribe(payload) {
    const count = payload && payload.count !== undefined ? payload.count : 1;
    if (typeof count !== 'number' || Math.floor(count) !== count || count < 1 || count > 3) {
      throw makeError('INVALID_ARGUMENT', '订阅次数无效');
    }
    const config = await loadConfig();
    const out = await withTx(db, async function (tx) {
      const progress = await txGet(tx, 'userProgress', progressDocId(openid));
      if (!progress) throw makeError('NOT_JOINED', '还没有加入挑战，请先加入挑战');
      const ts = now();
      const quota = Math.min(MAX_REMIND_QUOTA, Math.max(0, progress.remindQuota || 0) + count);
      const next = Object.assign({}, progress, { remindQuota: quota, updatedAt: ts });
      await txUpdate(tx, 'userProgress', progressDocId(openid), { remindQuota: quota, updatedAt: ts });
      return { progress: next };
    });
    return buildView(out.progress, config, await loadLogs(out.progress));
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
  resolveCycle: resolveCycle,
  makeCycleId: makeCycleId,
  logDocId: logDocId,
  CHALLENGE_ID: CHALLENGE_ID
};
