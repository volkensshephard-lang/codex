'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createChallengeService, progressDocId, resolveCycle, makeCycleId, logDocId, CHALLENGE_ID } = require('../cloudfunctions/challengeService/service');
const { createDb } = require('./helpers/db-mock');

// 构造 UTC+8 的本地时间（毫秒时间戳）
function localTime(dateStr, hour, minute) {
  const base = Date.parse(dateStr + 'T00:00:00Z') - 8 * 3600000;
  return base + ((hour || 0) * 60 + (minute || 0)) * 60000;
}

function makeService(db, openid, clock) {
  return createChallengeService({
    db: db,
    openid: openid,
    now: function () {
      return clock.t;
    }
  });
}

function hasCode(code) {
  return function (err) {
    return !!err && err.code === code;
  };
}

test('createChallengeService：缺少 openid 或 db 时拒绝创建', function () {
  const db = createDb();
  assert.throws(function () { createChallengeService({ db: db, openid: '' }); }, hasCode('UNAUTHENTICATED'));
  assert.throws(function () { createChallengeService({ db: db }); }, hasCode('UNAUTHENTICATED'));
  assert.throws(function () { createChallengeService({ openid: 'u' }); }, hasCode('INTERNAL'));
});

test('getChallenge / getProgress：未加入返回只读配置且不创建进度', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);

  const cfg = await svc.getChallenge();
  assert.equal(cfg.challenge.title, '7天·动起来');
  assert.equal(cfg.challenge.slogan, '每天动一点，七天点亮运动新习惯');
  assert.equal(cfg.challenge.days, 7);
  assert.equal(cfg.challenge.makeupLimit, 3);
  assert.equal(cfg.days.length, 7);
  assert.deepEqual(cfg.days.map(function (d) { return d.dayIndex; }), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(cfg.days[0].exercises.length >= 3);

  const view = await svc.getProgress();
  assert.equal(view.joined, false);
  assert.equal(view.progress, null);
  assert.deepEqual(view.logs, []);
  assert.equal(view.today, '2026-12-30');
  assert.equal(Object.keys(db._store.userProgress || {}).length, 0);
});

test('joinChallenge：加入即开赛（7 个自然日）且重复开赛幂等', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);

  const first = await svc.joinChallenge();
  assert.equal(first.joined, true);
  assert.equal(first.progress.startDate, '2026-12-30');
  assert.equal(first.progress.endDate, '2027-01-05');
  assert.equal(first.progress.status, 'active');
  assert.equal(first.progress.todayIndex, 1);
  assert.equal(first.progress.completedDays, 0);
  assert.equal(first.progress.makeupLimit, 3);
  assert.equal(first.progress.makeupLeft, 3);
  assert.equal(Object.keys(db._store.userProgress).length, 1);
  assert.equal(db._store.userProgress[progressDocId('user_a')].owner, 'user_a');

  // 同日重复开赛：不重置、不新增
  const again = await svc.joinChallenge();
  assert.equal(again.progress.startDate, '2026-12-30');
  assert.equal(again.progress.todayIndex, 1);
  assert.equal(Object.keys(db._store.userProgress).length, 1);

  // 次日再点加入：开赛日与进度保持不变（重复开赛幂等）
  clock.t = localTime('2026-12-31', 9, 0);
  const later = await svc.joinChallenge();
  assert.equal(later.progress.startDate, '2026-12-30');
  assert.equal(later.progress.todayIndex, 2);
  assert.equal(Object.keys(db._store.userProgress).length, 1);
});

test('checkin：今日打卡写入 WorkoutLog 并更新双指标；重复打卡幂等、非法 dayIndex 拒绝', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();

  const r1 = await svc.checkin();
  assert.equal(r1.duplicate, false);
  assert.equal(r1.progress.completedDays, 1);
  assert.equal(r1.progress.currentStreak, 1);
  assert.equal(r1.progress.bestStreak, 1);
  assert.equal(r1.progress.todayChecked, true);
  assert.equal(r1.progress.todayCheckin, true);
  assert.equal(r1.progress.todayMakeup, false);
  assert.equal(r1.progress.dayStatuses[0].state, 'done');
  assert.equal(r1.progress.remindFallback, false); // 今日已打卡，不再显示「提醒未送达」兜底提示
  assert.equal(r1.logs.length, 1);
  assert.deepEqual(r1.logs[0], { dayIndex: 1, date: '2026-12-30', isMakeup: false, completedAt: clock.t });

  const logIds = Object.keys(db._store.workoutLogs);
  assert.equal(logIds.length, 1);
  assert.equal(logIds[0], logDocId('user_a', CHALLENGE_ID, makeCycleId('2026-12-30', 0), 1));
  assert.ok(logIds[0].indexOf('c_2026-12-30_s0') >= 0);
  assert.equal(db._store.workoutLogs[logIds[0]].owner, 'user_a');
  assert.equal(db._store.workoutLogs[logIds[0]].cycleId, 'c_2026-12-30_s0');
  assert.equal(db._store.workoutLogs[logIds[0]].isMakeup, false);

  // 重复打卡：duplicate:true，不新增记录、不重复计数
  const r2 = await svc.checkin();
  assert.equal(r2.duplicate, true);
  assert.equal(r2.progress.completedDays, 1);
  assert.equal(r2.logs.length, 1);
  assert.equal(Object.keys(db._store.workoutLogs).length, 1);

  // 客户端传入与今天不符的 dayIndex 被拒绝
  await assert.rejects(function () { return svc.checkin({ dayIndex: 2 }); }, hasCode('DAY_NOT_AVAILABLE'));
  await assert.rejects(function () { return svc.checkin({ dayIndex: '1' }); }, hasCode('DAY_NOT_AVAILABLE'));

  // 未加入用户打卡
  const other = makeService(db, 'user_b', clock);
  await assert.rejects(function () { return other.checkin(); }, hasCode('NOT_JOINED'));
});

test('双指标口径：补卡计入累计完成、不计入连续，且会打断连续', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) }; // 第 1 天
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();
  await svc.checkin(); // D1 打卡

  clock.t = localTime('2026-12-31', 9, 0); // 第 2 天
  await svc.checkin(); // D2 打卡

  clock.t = localTime('2027-01-01', 9, 0); // 第 3 天：故意不打卡

  clock.t = localTime('2027-01-02', 9, 0); // 第 4 天
  const day4 = await svc.checkin();
  assert.equal(day4.progress.completedDays, 3);
  assert.equal(day4.progress.currentStreak, 1); // D1、D2 后断签，D3 未打卡
  assert.equal(day4.progress.bestStreak, 2);

  // 补第 3 天的卡：累计 +1，连续不变，最长连续仍为 2
  const made = await svc.makeup({ dayIndex: 3 });
  assert.equal(made.duplicate, false);
  assert.deepEqual(made.progress.makeupDates, ['2027-01-01']);
  assert.equal(made.progress.completedDays, 4);
  assert.equal(made.progress.currentStreak, 1);
  assert.equal(made.progress.bestStreak, 2);
  assert.equal(made.progress.makeupUsed, 1);
  assert.equal(made.progress.makeupLeft, 2);
  assert.equal(made.progress.dayStatuses[2].state, 'makeup');
  const madeLog = made.logs.filter(function (l) { return l.dayIndex === 3; })[0];
  assert.equal(madeLog.isMakeup, true);
  assert.equal(madeLog.date, '2027-01-01');
  assert.equal(made.logs.length, 4);
  assert.equal(made.progress.completedDays, made.logs.length); // 统计与记录一致

  // 重复补同一天：duplicate:true，不重复消耗次数
  const again = await svc.makeup({ dayIndex: 3 });
  assert.equal(again.duplicate, true);
  assert.equal(again.progress.makeupUsed, 1);
  assert.equal(again.progress.completedDays, 4);
  assert.equal(again.logs.length, 4);

  // 不能补今天、不能补未来、补已打卡的天返回 duplicate
  await assert.rejects(function () { return svc.makeup({ dayIndex: 4 }); }, hasCode('MAKEUP_NOT_ALLOWED'));
  await assert.rejects(function () { return svc.makeup({ dayIndex: 5 }); }, hasCode('MAKEUP_NOT_ALLOWED'));
  const dupDone = await svc.makeup({ dayIndex: 2 });
  assert.equal(dupDone.duplicate, true);
  assert.equal(dupDone.progress.makeupUsed, 1);

  // 非法入参
  for (const bad of [0, 8, '3', 1.5, undefined, null]) {
    await assert.rejects(function () { return svc.makeup({ dayIndex: bad }); }, hasCode('INVALID_ARGUMENT'));
  }
});

test('补卡上限：每周期最多 3 次，第 4 次拒绝', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();
  await svc.checkin(); // D1

  clock.t = localTime('2027-01-03', 9, 0); // 第 5 天（D2、D3、D4 均错过）
  await svc.makeup({ dayIndex: 2 });
  await svc.makeup({ dayIndex: 3 });
  const third = await svc.makeup({ dayIndex: 4 });
  assert.equal(third.progress.makeupUsed, 3);
  assert.equal(third.progress.makeupLeft, 0);
  assert.equal(third.progress.completedDays, 4);

  clock.t = localTime('2027-01-04', 9, 0); // 第 6 天（D5 也错过）
  await assert.rejects(function () { return svc.makeup({ dayIndex: 5 }); }, hasCode('MAKEUP_LIMIT_REACHED'));

  // 上限用完后仍可正常打卡
  const day6 = await svc.checkin();
  assert.equal(day6.duplicate, false);
  assert.equal(day6.progress.completedDays, 5); // 打卡 D1、D6 + 补卡 D2、D3、D4
  assert.equal(day6.logs.length, 5);
  assert.equal(day6.progress.currentStreak, 1);
});

test('跨越 UTC+8 零点：零点前属当天、零点后属次日；昨天可补卡、补卡不计连续', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 23, 50) }; // 12-30 23:50（UTC+8）
  const svc = makeService(db, 'user_a', clock);
  const joined = await svc.joinChallenge();
  assert.equal(joined.progress.startDate, '2026-12-30');
  await svc.checkin();

  // 23:59 仍是同一天
  clock.t = localTime('2026-12-30', 23, 59);
  const still = await svc.getProgress();
  assert.equal(still.today, '2026-12-30');
  assert.equal(still.progress.todayIndex, 1);
  assert.equal(still.progress.completedDays, 1);

  // 次日 00:00 起进入第 2 天
  clock.t = localTime('2026-12-31', 0, 0);
  const next = await svc.getProgress();
  assert.equal(next.today, '2026-12-31');
  assert.equal(next.progress.todayIndex, 2);
  assert.equal(next.progress.dayStatuses[0].state, 'done');
  assert.equal(next.progress.dayStatuses[1].state, 'today');
  await assert.rejects(function () { return svc.checkin({ dayIndex: 1 }); }, hasCode('DAY_NOT_AVAILABLE'));
  const day2 = await svc.checkin();
  assert.equal(day2.duplicate, false);
  assert.equal(day2.logs.length, 2);
  assert.equal(day2.logs[0].dayIndex, 2);
  assert.equal(day2.logs[0].date, '2026-12-31');
  assert.equal(day2.progress.currentStreak, 2);

  // 另一个用户：12-30 加入但未打卡，12-31 零点后补 12-30 的卡
  clock.t = localTime('2026-12-30', 23, 55);
  const b = makeService(db, 'user_b', clock);
  await b.joinChallenge();
  clock.t = localTime('2026-12-31', 0, 1);
  const makeupB = await b.makeup({ dayIndex: 1 });
  assert.equal(makeupB.duplicate, false);
  assert.deepEqual(makeupB.progress.makeupDates, ['2026-12-30']);
  assert.equal(makeupB.progress.completedDays, 1);
  assert.equal(makeupB.progress.currentStreak, 0); // 补卡不计连续
  assert.equal(makeupB.progress.dayStatuses[0].state, 'makeup');
  assert.equal(makeupB.progress.dayStatuses[1].state, 'today');
});

test('完成与结算：7 天打卡达成、补卡也可补齐第 7 天；完成后拒绝继续操作', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();

  let last = null;
  for (let i = 1; i <= 7; i += 1) {
    clock.t = localTime('2026-12-30', 9, 0) + (i - 1) * 86400000;
    last = await svc.checkin();
  }
  assert.equal(last.progress.status, 'completed');
  assert.equal(last.progress.completedDays, 7);
  assert.equal(last.progress.currentStreak, 7);
  assert.equal(last.progress.bestStreak, 7);
  assert.equal(last.progress.dayStatuses.every(function (s) { return s.state === 'done'; }), true);
  assert.equal(last.logs.length, 7);

  await assert.rejects(function () { return svc.checkin(); }, hasCode('CHALLENGE_FINISHED'));
  await assert.rejects(function () { return svc.makeup({ dayIndex: 1 }); }, hasCode('CHALLENGE_FINISHED'));

  // 另一路径：第 6 天漏签，第 7 天打卡后补第 6 天 → 达成 7 天
  clock.t = localTime('2026-12-30', 9, 0);
  const svc2 = makeService(db, 'user_c', clock);
  await svc2.joinChallenge();
  for (let i = 1; i <= 5; i += 1) {
    clock.t = localTime('2026-12-30', 9, 0) + (i - 1) * 86400000;
    await svc2.checkin();
  }
  // 跳过第 6 天，第 7 天打卡
  clock.t = localTime('2027-01-05', 9, 0);
  const day7 = await svc2.checkin();
  assert.equal(day7.progress.completedDays, 6);
  assert.equal(day7.progress.status, 'active');
  assert.equal(day7.progress.currentStreak, 1);
  // 补第 6 天 → 累计 7 天达成，连续仍为 1
  const made6 = await svc2.makeup({ dayIndex: 6 });
  assert.equal(made6.progress.status, 'completed');
  assert.equal(made6.progress.completedDays, 7);
  assert.equal(made6.progress.currentStreak, 1);
  assert.equal(made6.progress.bestStreak, 5);
  assert.equal(made6.progress.makeupUsed, 1);
  assert.equal(made6.logs.length, 7);
});

test('周期结束：超过 endDate 标记 expired，拒绝打卡/补卡，可重新开始', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();
  await svc.checkin();

  clock.t = localTime('2027-01-06', 9, 0); // endDate 2027-01-05 的次日
  const view = await svc.getProgress();
  assert.equal(view.progress.status, 'expired');
  assert.equal(view.progress.todayIndex, null);
  assert.equal(view.progress.dayStatuses[0].state, 'done');
  assert.equal(view.progress.dayStatuses[1].state, 'missed');
  assert.equal(view.progress.completedDays, 1);

  await assert.rejects(function () { return svc.checkin(); }, hasCode('CHALLENGE_ENDED'));
  await assert.rejects(function () { return svc.makeup({ dayIndex: 2 }); }, hasCode('CHALLENGE_ENDED'));

  // 到期后加入（重复开赛）不会自动重开
  const rejoin = await svc.joinChallenge();
  assert.equal(rejoin.progress.status, 'expired');
  assert.equal(rejoin.progress.startDate, '2026-12-30');

  // 显式重新开始：开启新周期（新 cycleId），旧周期日志保留但不计入新周期
  const oldCycleId = resolveCycle(db._store.userProgress[progressDocId('user_a')]).cycleId;
  const restarted = await svc.restartChallenge();
  assert.equal(restarted.duplicate, false);
  assert.equal(restarted.restarted, true);
  assert.equal(restarted.progress.status, 'active');
  assert.equal(restarted.progress.startDate, '2027-01-06');
  assert.equal(restarted.progress.endDate, '2027-01-12');
  assert.equal(restarted.progress.cycleSeq, 1);
  assert.notEqual(restarted.progress.cycleId, oldCycleId);
  assert.deepEqual(restarted.progress.checkinDates, []);
  assert.deepEqual(restarted.progress.makeupDates, []);
  assert.equal(restarted.logs.length, 0);
  assert.equal(Object.keys(db._store.workoutLogs).length, 1); // 旧周期日志作为历史保留
  assert.equal(Object.keys(db._store.workoutLogs)[0], logDocId('user_a', CHALLENGE_ID, oldCycleId, 1));
});

test('restartChallenge：仅完成/过期可重开；进行中调用幂等不重置；不影响其他用户', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const a = makeService(db, 'user_a', clock);
  const b = makeService(db, 'user_b', clock);
  await a.joinChallenge();
  await b.joinChallenge();
  await b.checkin();

  // 进行中调用重开：duplicate:true 不重置
  const activeRestart = await a.restartChallenge();
  assert.equal(activeRestart.duplicate, true);
  assert.equal(activeRestart.progress.startDate, '2026-12-30');

  // 让 A 完成 7 天
  for (let i = 1; i <= 7; i += 1) {
    clock.t = localTime('2026-12-30', 9, 0) + (i - 1) * 86400000;
    await a.checkin();
  }
  assert.equal((await a.getProgress()).progress.status, 'completed');

  clock.t = localTime('2027-01-05', 10, 0);
  const restarted = await a.restartChallenge();
  assert.equal(restarted.restarted, true);
  assert.equal(restarted.progress.startDate, '2027-01-05');
  assert.equal(restarted.logs.length, 0);

  // 幂等：紧接着再次重开不会再次重置（此时已是 active）
  clock.t = localTime('2027-01-05', 10, 5);
  const again = await a.restartChallenge();
  assert.equal(again.duplicate, true);
  assert.equal(again.progress.startDate, '2027-01-05');

  // B 的记录不受影响；A 的旧周期日志保留作历史，新周期只看当前 cycleId
  const bView = await b.getProgress();
  assert.equal(bView.progress.completedDays, 1);
  assert.equal(bView.logs.length, 1);
  assert.equal(Object.keys(db._store.workoutLogs).length, 8); // A 旧周期 7 条 + B 1 条
});

test('recordSubscribe：记录交互中续订的提醒额度，非法入参拒绝，额度封顶', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await assert.rejects(function () { return svc.recordSubscribe(1); }, hasCode('NOT_JOINED'));
  await svc.joinChallenge();

  assert.equal((await svc.recordSubscribe({ count: 1 })).progress.remindQuota, 1);
  assert.equal((await svc.recordSubscribe()).progress.remindQuota, 2);
  assert.equal((await svc.recordSubscribe({ count: 3 })).progress.remindQuota, 5);
  for (const bad of [0, 4, 1.5, '1', null]) {
    await assert.rejects(function () { return svc.recordSubscribe({ count: bad }); }, hasCode('INVALID_ARGUMENT'));
  }
  for (let i = 0; i < 12; i += 1) {
    await svc.recordSubscribe({ count: 3 });
  }
  assert.equal((await svc.getProgress()).progress.remindQuota, 30);
});

test('身份隔离：两个用户的进度与记录互不可见、互不影响', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const a = makeService(db, 'user_a', clock);
  const b = makeService(db, 'user_b', clock);

  await a.joinChallenge();
  const aCheck = await a.checkin();
  assert.equal(aCheck.progress.completedDays, 1);

  const bBefore = await b.getProgress();
  assert.equal(bBefore.joined, false);
  assert.deepEqual(bBefore.logs, []);

  const bJoin = await b.joinChallenge();
  assert.equal(bJoin.progress.completedDays, 0);
  assert.equal(bJoin.logs.length, 0);
  assert.deepEqual(bJoin.progress.checkinDates, []);

  const bCheck = await b.checkin();
  assert.equal(bCheck.progress.completedDays, 1);
  assert.equal(bCheck.logs.length, 1);

  const aAfter = await a.getProgress();
  assert.equal(aAfter.progress.completedDays, 1);
  assert.equal(aAfter.logs.length, 1);
  assert.equal(aAfter.logs[0].date, '2026-12-30');

  assert.equal(Object.keys(db._store.userProgress).length, 2);
  assert.equal(Object.keys(db._store.workoutLogs).length, 2);
  assert.ok(db._store.userProgress[progressDocId('user_a')]);
  assert.ok(db._store.userProgress[progressDocId('user_b')]);
  assert.notEqual(db._store.userProgress[progressDocId('user_a')].owner, db._store.userProgress[progressDocId('user_b')].owner);
});

test('统计与记录一致：任意操作序列后 completedDays === logs.length === checkin+makeup 去重数', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();

  // 第 1 天打卡
  let view = await svc.checkin();
  // 第 2 天错过，第 3 天打卡，随后补第 2 天
  clock.t = localTime('2027-01-01', 9, 0);
  view = await svc.checkin();
  view = await svc.makeup({ dayIndex: 2 });
  // 重复打卡 + 重复补卡都不改变计数
  await svc.checkin();
  await svc.makeup({ dayIndex: 2 });
  view = await svc.getProgress();

  const p = view.progress;
  assert.equal(p.completedDays, 3);
  assert.equal(view.logs.length, 3);
  assert.equal(p.checkinDates.length, 2);
  assert.equal(p.makeupDates.length, 1);
  assert.equal(p.completedDays, p.checkinDates.length + p.makeupDates.length);
  assert.equal(p.currentStreak, 1);
  assert.equal(p.bestStreak, 1);
  const logDays = view.logs.map(function (l) { return l.dayIndex; }).sort();
  assert.deepEqual(logDays, [1, 2, 3]);
});

test('读取与写入失败：非「文档不存在」错误统一抛 INTERNAL，不误判为不存在', async function () {
  const notFound = new Error('database timeout');
  const failingDb = {
    collection: function () {
      return {
        doc: function () {
          return {
            get: async function () { throw notFound; },
            set: async function () { throw new Error('write timeout'); }
          };
        },
        where: function () {
          const q = {
            orderBy: function () { return q; },
            limit: function () { return q; },
            get: async function () { throw notFound; }
          };
          return q;
        }
      };
    }
  };
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = createChallengeService({ db: failingDb, openid: 'user_a', now: function () { return clock.t; } });
  await assert.rejects(function () { return svc.getProgress(); }, hasCode('INTERNAL'));

  // 集合不存在错误不应被当作「文档不存在」吞掉
  const collErr = new Error('collection not exists');
  const collDb = {
    collection: function () {
      return {
        doc: function () {
          return {
            get: async function () { throw collErr; },
            set: async function () { throw collErr; }
          };
        },
        where: function () {
          const q = { orderBy: function () { return q; }, limit: function () { return q; }, get: async function () { throw collErr; } };
          return q;
        }
      };
    }
  };
  const svc2 = createChallengeService({ db: collDb, openid: 'user_a', now: function () { return clock.t; } });
  await assert.rejects(function () { return svc2.getProgress(); }, hasCode('INTERNAL'));

  // 写入失败：progress 读为不存在（document not exists）但 set 失败 → INTERNAL，且不留下脏数据
  const setFailDb = {
    collection: function () {
      return {
        doc: function () {
          return {
            get: async function () {
              const e = new Error('document not exists');
              e.errCode = -1;
              throw e;
            },
            set: async function () { throw new Error('write timeout'); }
          };
        },
        where: function () {
          const q = { orderBy: function () { return q; }, limit: function () { return q; }, get: async function () { return { data: [] }; } };
          return q;
        }
      };
    }
  };
  const svc3 = createChallengeService({ db: setFailDb, openid: 'user_a', now: function () { return clock.t; } });
  await assert.rejects(function () { return svc3.joinChallenge(); }, hasCode('INTERNAL'));
});

test('P1-1 并发写覆盖：打卡与订阅额度并发提交触发事务冲突重试，两侧写入都不丢失', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();

  let releaseFirst;
  const waitFirst = new Promise(function (resolve) { releaseFirst = resolve; });
  let retries = 0;
  db._hooks.beforeCommit = async function (attempt, keys) {
    const hasLog = keys.some(function (k) { return k.indexOf('workoutLogs/') === 0; });
    if (hasLog && attempt === 0) await waitFirst;
    if (!hasLog && attempt === 0) releaseFirst();
    if (hasLog && attempt > 0) retries += 1;
  };

  const results = await Promise.all([svc.checkin(), svc.recordSubscribe({ count: 2 })]);
  const checked = results[0];
  const subscribed = results[1];
  assert.ok(retries >= 1, '应发生事务冲突并自动重试');
  assert.equal(checked.duplicate, false);
  assert.equal(checked.progress.completedDays, 1);
  assert.equal(checked.progress.remindQuota, 2);
  assert.equal(subscribed.progress.remindQuota, 2);

  const final = await svc.getProgress();
  assert.equal(final.progress.completedDays, 1);
  assert.equal(final.progress.remindQuota, 2);
  assert.equal(final.logs.length, 1);
  const progressDoc = db._store.userProgress[progressDocId('user_a')];
  assert.deepEqual(progressDoc.checkinDates, ['2026-12-30']);
  assert.equal(progressDoc.remindQuota, 2);
});

test('P1-1 并发重复打卡：两个并发 checkin 只产生一条日志且计数为 1', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  await svc.joinChallenge();

  let releaseFirst;
  const waitFirst = new Promise(function (resolve) { releaseFirst = resolve; });
  let first = true;
  db._hooks.beforeCommit = async function (attempt) {
    if (first && attempt === 0) {
      first = false;
      await waitFirst;
    } else if (!first && attempt === 0) {
      releaseFirst();
    }
  };

  const results = await Promise.all([svc.checkin(), svc.checkin()]);
  assert.equal(results.filter(function (r) { return r.duplicate === false; }).length, 1);
  assert.equal(results.filter(function (r) { return r.duplicate === true; }).length, 1);
  assert.equal(Object.keys(db._store.workoutLogs).length, 1);
  assert.equal((await svc.getProgress()).progress.completedDays, 1);
});

test('P1-2 周期标识：重开后新旧周期同一天日志 ID 不同且互不覆盖', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);
  const joined = await svc.joinChallenge();
  const oldCycleId = joined.progress.cycleId;
  assert.equal(oldCycleId, 'c_2026-12-30_s0');
  await svc.checkin();
  const oldLogId = logDocId('user_a', CHALLENGE_ID, oldCycleId, 1);
  assert.ok(db._store.workoutLogs[oldLogId]);

  // 完成 7 天后重开新周期
  for (let i = 2; i <= 7; i += 1) {
    clock.t = localTime('2026-12-30', 9, 0) + (i - 1) * 86400000;
    await svc.checkin();
  }
  clock.t = localTime('2027-01-06', 9, 0);
  const restarted = await svc.restartChallenge();
  const newCycleId = restarted.progress.cycleId;
  assert.equal(newCycleId, 'c_2027-01-06_s1');
  assert.notEqual(newCycleId, oldCycleId);
  assert.equal(restarted.logs.length, 0);

  const freshCheck = await svc.checkin();
  assert.equal(freshCheck.duplicate, false);
  assert.equal(freshCheck.progress.completedDays, 1);
  assert.equal(freshCheck.logs.length, 1);
  const newLogId = logDocId('user_a', CHALLENGE_ID, newCycleId, 1);
  assert.notEqual(newLogId, oldLogId);
  assert.ok(db._store.workoutLogs[oldLogId], '旧周期日志保留');
  assert.ok(db._store.workoutLogs[newLogId], '新周期日志独立写入');
  assert.equal(db._store.workoutLogs[newLogId].cycleId, newCycleId);
  assert.equal(db._store.workoutLogs[oldLogId].cycleId, oldCycleId);
});

test('handleAction：动作分发与未知动作错误', async function () {
  const db = createDb();
  const clock = { t: localTime('2026-12-30', 9, 0) };
  const svc = makeService(db, 'user_a', clock);

  const before = await svc.handleAction({ action: 'getProgress' });
  assert.equal(before.joined, false);
  const joined = await svc.handleAction({ action: 'joinChallenge' });
  assert.equal(joined.joined, true);
  const checked = await svc.handleAction({ action: 'checkin', payload: {} });
  assert.equal(checked.progress.completedDays, 1);
  const cfg = await svc.handleAction({ action: 'getChallenge' });
  assert.equal(cfg.days.length, 7);
  await assert.rejects(function () { return svc.handleAction({ action: 'notExist' }); }, hasCode('UNKNOWN_ACTION'));
});
