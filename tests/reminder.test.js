'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runReminder, buildMessage, isExhausted } = require('../cloudfunctions/reminderService/service');
const { createChallengeService } = require('../cloudfunctions/challengeService/service');
const { createDb } = require('./helpers/db-mock');

// 2026-12-30 为 UTC+8 的日期
function localTime(dateStr, hour, minute) {
  const base = Date.parse(dateStr + 'T00:00:00Z') - 8 * 3600000;
  return base + ((hour || 0) * 60 + (minute || 0)) * 60000;
}

const PREVIEW_AT = localTime('2026-12-30', 18, 0);
const URGE_AT = localTime('2026-12-30', 21, 0);

function seedProgress(db, owner, overrides) {
  const doc = Object.assign({
    owner: owner,
    challengeId: 'c_7day_newbie',
    startedAt: 0,
    startDate: '2026-12-28',
    endDate: '2027-01-03',
    checkinDates: [],
    makeupDates: [],
    status: 'active',
    remindQuota: 2,
    lastPreviewDate: null,
    lastUrgeDate: null,
    createdAt: 0,
    updatedAt: 0
  }, overrides || {});
  return db.collection('userProgress').doc('u_' + owner).set({ data: doc }).then(function () {
    return doc;
  });
}

function getProgress(db, owner) {
  return db.collection('userProgress').doc('u_' + owner).get().then(function (res) { return res.data; });
}

test('buildMessage：18:00 预告与 21:00 催办的模板数据与跳转页', function () {
  const doc = { owner: 'user_a', startDate: '2026-12-28', endDate: '2027-01-03' };
  const preview = buildMessage('preview', doc, '2026-12-30');
  assert.equal(preview.touser, 'user_a');
  assert.equal(preview.kind, 'preview');
  assert.equal(preview.page, 'pages/home/home');
  assert.equal(preview.data.thing1.value, '7天·动起来');
  assert.equal(preview.data.thing2.value, '第3天训练已就绪');
  assert.equal(preview.data.time3.value, '18:00');

  const urge = buildMessage('urge', doc, '2026-12-30');
  assert.equal(urge.kind, 'urge');
  assert.equal(urge.page, 'pages/training/training?dayIndex=3');
  assert.equal(urge.data.thing2.value, '今天还没打卡哦');
  assert.equal(urge.data.time3.value, '21:00');

  // dayIndex 夹紧在 1–7
  const clamped = buildMessage('preview', doc, '2027-01-10');
  assert.equal(clamped.data.thing2.value, '第7天训练已就绪');
  const early = buildMessage('preview', doc, '2026-12-20');
  assert.equal(early.data.thing2.value, '第1天训练已就绪');
});

test('isExhausted：识别 43101 / 拒绝类错误', function () {
  assert.equal(isExhausted({ code: 43101, message: 'user refuse' }), true);
  assert.equal(isExhausted({ code: 43107, message: '' }), true);
  assert.equal(isExhausted({ code: 500, message: 'internal error' }), false);
  assert.equal(isExhausted({ code: 0, message: '用户拒绝接受消息' }), true);
  assert.equal(isExhausted(null), false);
});

test('18:00 预告：只给进行中且今日未打卡的用户发送，写 lastPreviewDate 并扣减额度；重复执行幂等', async function () {
  const db = createDb();
  await seedProgress(db, 'u_ok', { remindQuota: 2 });
  const sent = [];
  const send = async function (msg) {
    sent.push(msg);
    return { errCode: 0 };
  };

  const first = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(first.kind, 'preview');
  assert.equal(first.date, '2026-12-30');
  assert.equal(first.scanned, 1);
  assert.equal(first.sent, 1);
  assert.equal(first.failed, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].touser, 'u_ok');
  assert.equal(sent[0].kind, 'preview');
  assert.equal(sent[0].page, 'pages/home/home');
  assert.equal(sent[0].data.thing2.value, '第3天训练已就绪');

  const doc = await getProgress(db, 'u_ok');
  assert.equal(doc.lastPreviewDate, '2026-12-30');
  assert.equal(doc.lastUrgeDate, null);
  assert.equal(doc.remindQuota, 1);

  // 同一触发时间重复执行：幂等，不再发送
  const second = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(second.sent, 0);
  assert.equal(second.skipped, 1);
  assert.equal(sent.length, 1);
  assert.equal((await getProgress(db, 'u_ok')).remindQuota, 1);
});

test('21:00 催办：与预告独立计数，扣减额度并写 lastUrgeDate；重复执行幂等', async function () {
  const db = createDb();
  await seedProgress(db, 'u_ok', { remindQuota: 2 });
  const sent = [];
  const send = async function (msg) {
    sent.push(msg);
    return { errCode: 0 };
  };

  // 先跑 18:00 预告
  await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  // 再跑 21:00 催办
  const urge = await runReminder({ db: db, now: function () { return URGE_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(urge.kind, 'urge');
  assert.equal(urge.sent, 1);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].kind, 'urge');
  assert.equal(sent[1].page, 'pages/training/training?dayIndex=3');
  assert.equal(sent[1].data.thing2.value, '今天还没打卡哦');

  let doc = await getProgress(db, 'u_ok');
  assert.equal(doc.lastPreviewDate, '2026-12-30');
  assert.equal(doc.lastUrgeDate, '2026-12-30');
  assert.equal(doc.remindQuota, 0);

  const again = await runReminder({ db: db, now: function () { return URGE_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(again.sent, 0);
  assert.equal(sent.length, 2);
});

test('跳过规则：今日已打卡/已补卡、非 active、周期外、额度为 0 均不发送', async function () {
  const db = createDb();
  await seedProgress(db, 'done_today', { checkinDates: ['2026-12-30'], remindQuota: 2 });
  await seedProgress(db, 'makeup_today', { makeupDates: ['2026-12-30'], remindQuota: 2 });
  await seedProgress(db, 'completed', { status: 'completed', remindQuota: 2 });
  await seedProgress(db, 'expired', { status: 'expired', remindQuota: 2 });
  await seedProgress(db, 'before_start', { startDate: '2026-12-31', endDate: '2027-01-06', remindQuota: 2 });
  await seedProgress(db, 'after_end', { startDate: '2026-12-20', endDate: '2026-12-26', remindQuota: 2 });
  await seedProgress(db, 'zero_quota', { remindQuota: 0 });
  await seedProgress(db, 'eligible', { remindQuota: 1 });

  const sent = [];
  const send = async function (msg) {
    sent.push(msg);
    return { errCode: 0 };
  };
  const res = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(res.scanned, 6); // 查询只取 status=active，共 6 条
  assert.equal(res.sent, 1);
  assert.equal(res.skipped, 5);
  assert.equal(res.failed, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].touser, 'eligible');
});

test('发送失败静默：43101 额度清零并记录错误，不抛错、不影响其他用户', async function () {
  const db = createDb();
  await seedProgress(db, 'a_refuse', { remindQuota: 2 });
  await seedProgress(db, 'b_ok', { remindQuota: 2 });
  const sent = [];
  const send = async function (msg) {
    sent.push(msg);
    if (msg.touser === 'a_refuse') {
      const err = new Error('user refuse to accept the msg');
      err.errCode = 43101;
      throw err;
    }
    return { errCode: 0 };
  };

  const res = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(res.scanned, 2);
  assert.equal(res.sent, 1);
  assert.equal(res.failed, 1);

  const refused = await getProgress(db, 'a_refuse');
  assert.equal(refused.remindQuota, 0);
  assert.equal(refused.lastPreviewDate, null);
  assert.equal(refused.remindLastError.kind, 'preview');
  assert.equal(refused.remindLastError.date, '2026-12-30');
  assert.equal(refused.remindLastError.code, 43101);

  const ok = await getProgress(db, 'b_ok');
  assert.equal(ok.lastPreviewDate, '2026-12-30');
  assert.equal(ok.remindQuota, 1);
});

test('发送失败静默：非额度类错误保留额度、不抛错；返回 errCode 非 0 也按失败处理', async function () {
  const db = createDb();
  await seedProgress(db, 'a_net', { remindQuota: 2 });
  await seedProgress(db, 'b_resp', { remindQuota: 2 });
  const send = async function (msg) {
    if (msg.touser === 'a_net') throw new Error('network timeout');
    return { errCode: 43101, errMsg: 'user refuse' };
  };
  const res = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(res.failed, 2);
  assert.equal(res.sent, 0);

  const a = await getProgress(db, 'a_net');
  assert.equal(a.remindQuota, 2); // 非额度类错误保留额度
  assert.equal(a.lastPreviewDate, null);
  assert.equal(a.remindLastError.message, 'network timeout');

  const b = await getProgress(db, 'b_resp');
  assert.equal(b.remindQuota, 0); // 返回 43101 视为额度耗尽
  assert.equal(b.lastPreviewDate, null);
});

test('非触发时段不执行；未配置模板 ID 时全部跳过且不抛错', async function () {
  const db = createDb();
  await seedProgress(db, 'u_ok', { remindQuota: 2 });
  const sent = [];
  const send = async function (msg) {
    sent.push(msg);
    return { errCode: 0 };
  };

  for (const hour of [0, 9, 12, 17, 19, 20, 22, 23]) {
    const t = localTime('2026-12-30', hour, 0);
    const res = await runReminder({ db: db, now: function () { return t; }, send: send, templateId: 'tpl_test' });
    assert.equal(res.kind, null);
    assert.equal(res.sent, 0);
  }
  assert.equal(sent.length, 0);

  const noTpl = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: '' });
  assert.equal(noTpl.kind, 'preview');
  assert.equal(noTpl.sent, 0);
  assert.equal(noTpl.skipped, 1);
  assert.equal(sent.length, 0);
  assert.equal((await getProgress(db, 'u_ok')).remindQuota, 2);
});

test('跨日幂等标记：昨天的 lastPreviewDate 不阻止今天发送；今天已发送则跳过', async function () {
  const db = createDb();
  await seedProgress(db, 'u_prev', { lastPreviewDate: '2026-12-29', remindQuota: 3 });
  await seedProgress(db, 'u_today', { lastPreviewDate: '2026-12-30', remindQuota: 3 });
  const sent = [];
  const send = async function (msg) {
    sent.push(msg);
    return { errCode: 0 };
  };
  const res = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(res.sent, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].touser, 'u_prev');
  assert.equal((await getProgress(db, 'u_prev')).lastPreviewDate, '2026-12-30');
  assert.equal((await getProgress(db, 'u_prev')).remindQuota, 2);
  assert.equal((await getProgress(db, 'u_today')).remindQuota, 3);
});

test('P1-3 发送前落库：send 执行时幂等标记已写入且额度已扣减，避免重复下发', async function () {
  const db = createDb();
  await seedProgress(db, 'u_ok', { remindQuota: 2 });
  let seen = null;
  const send = async function (msg) {
    seen = await getProgress(db, 'u_ok');
    return { errCode: 0 };
  };

  const res = await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(res.sent, 1);
  assert.equal(seen.lastPreviewDate, '2026-12-30');
  assert.equal(seen.remindQuota, 1);

  // 发送前落库后，第一次仍在 send 中时第二次触发，也不能重复占用额度与下发
  let entered;
  const started = new Promise(function (resolve) { entered = resolve; });
  let release;
  const gate = new Promise(function (resolve) { release = resolve; });
  let calls = 0;
  const send2 = async function (msg) {
    calls += 1;
    entered();
    await gate;
    return { errCode: 0 };
  };

  const db2 = createDb();
  await seedProgress(db2, 'u_ok', { remindQuota: 2 });
  const p1 = runReminder({ db: db2, now: function () { return PREVIEW_AT; }, send: send2, templateId: 'tpl_test' });
  await started;
  const r2 = await runReminder({ db: db2, now: function () { return PREVIEW_AT; }, send: send2, templateId: 'tpl_test' });
  release();
  const r1 = await p1;
  assert.equal(r1.sent, 1);
  assert.equal(r2.sent, 0);
  assert.equal(calls, 1);
  assert.equal((await getProgress(db2, 'u_ok')).remindQuota, 1);
});

test('P1-3 扫描分页：按 pageSize 分批覆盖全部 active 用户，不超过一页也正常结束', async function () {
  const db = createDb();
  const owners = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
  for (let i = 0; i < owners.length; i += 1) {
    await seedProgress(db, owners[i], { remindQuota: 1, checkinDates: i === 2 ? ['2026-12-30'] : [] });
  }
  const sent = [];
  const send = async function (msg) {
    sent.push(msg.touser);
    return { errCode: 0 };
  };
  const res = await runReminder({
    db: db,
    now: function () { return PREVIEW_AT; },
    send: send,
    templateId: 'tpl_test',
    pageSize: 2
  });
  assert.equal(res.scanned, 6);
  assert.equal(res.sent, 5);
  assert.equal(res.skipped, 1);
  assert.equal(sent.length, 5);
  assert.equal(sent.indexOf('u3'), -1);
  for (const owner of ['u1', 'u2', 'u4', 'u5', 'u6']) {
    assert.equal((await getProgress(db, owner)).lastPreviewDate, '2026-12-30');
  }
});

test('P1-1/P1-3 跨云函数并发：提醒原子占用额度与打卡事务并发，进度与额度均不丢失', async function () {
  const db = createDb();
  const clock = { t: PREVIEW_AT };
  const svc = createChallengeService({ db: db, openid: 'u_ok', now: function () { return clock.t; } });
  await svc.joinChallenge();
  await db.collection('userProgress').doc('u_u_ok').update({ data: { remindQuota: 2 } });

  let release;
  const wait = new Promise(function (resolve) { release = resolve; });
  let first = true;
  db._hooks.beforeCommit = async function (attempt, keys) {
    if (keys.some(function (k) { return k.indexOf('workoutLogs/') === 0; }) && attempt === 0 && first) {
      first = false;
      await wait;
    }
  };
  const send = async function () {
    release();
    return { errCode: 0 };
  };

  const results = await Promise.all([
    svc.checkin(),
    runReminder({ db: db, now: function () { return clock.t; }, send: send, templateId: 'tpl_test' })
  ]);
  assert.equal(results[0].duplicate, false);
  assert.equal(results[1].sent, 1);
  const doc = await getProgress(db, 'u_ok');
  assert.deepEqual(doc.checkinDates, ['2026-12-30']);
  assert.equal(doc.remindQuota, 1);
  assert.equal(doc.lastPreviewDate, '2026-12-30');
});

test('额度耗尽静默：额度 0 不再发送，页面以 remindFallback 做兜底', async function () {
  const db = createDb();
  await seedProgress(db, 'u_ok', { remindQuota: 1 });
  const send = async function () { return { errCode: 0 }; };

  await runReminder({ db: db, now: function () { return PREVIEW_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal((await getProgress(db, 'u_ok')).remindQuota, 0);

  // 21:00 额度为 0：跳过，不发送、不抛错
  const urge = await runReminder({ db: db, now: function () { return URGE_AT; }, send: send, templateId: 'tpl_test' });
  assert.equal(urge.sent, 0);
  assert.equal(urge.skipped, 1);
  assert.equal((await getProgress(db, 'u_ok')).lastUrgeDate, null);
});
