'use strict';

// 提醒尽力而为：
// - 定时触发器每日 18:00（预告）与 21:00（催办）各跑一次（18:00 实际由 18 点触发，见 index.js）。
// - 仅给「进行中、今天还没打卡、今天未提醒过、仍有订阅额度」的用户发送一次性订阅消息。
// - 发送失败静默：不抛出、不中断其他用户；额度耗尽时把 remindQuota 置 0（页内兜底据此展示），
//   其他失败记录 remindLastError 并保留额度，等下一次触发或手动重试。
// - 幂等：同一用户同一天同一类型只发送一次（lastPreviewDate / lastUrgeDate），定时触发器重复投递不会重复发。

const { dateStr, diffDays, hourOf } = require('./lib/date');

const CHALLENGE_TITLE = '7天·动起来';
const PREVIEW_HOUR = 18;
const URGE_HOUR = 21;

function buildMessage(kind, doc, today) {
  let dayIndex = diffDays(doc.startDate, today) + 1;
  if (!Number.isFinite(dayIndex)) dayIndex = 1;
  dayIndex = Math.min(7, Math.max(1, dayIndex));
  if (kind === 'preview') {
    return {
      touser: doc.owner,
      page: 'pages/home/home',
      kind: 'preview',
      data: {
        thing1: { value: CHALLENGE_TITLE },
        thing2: { value: '第' + dayIndex + '天训练已就绪' },
        time3: { value: '18:00' }
      }
    };
  }
  return {
    touser: doc.owner,
    page: 'pages/training/training?dayIndex=' + dayIndex,
    kind: 'urge',
    data: {
      thing1: { value: CHALLENGE_TITLE },
      thing2: { value: '今天还没打卡哦' },
      time3: { value: '21:00' }
    }
  };
}

function isExhausted(failure) {
  if (!failure) return false;
  const code = Number(failure.code);
  if (code === 43101 || code === 43107) return true;
  const msg = String(failure.message || '').toLowerCase();
  return msg.indexOf('refuse') >= 0 || msg.indexOf('拒绝') >= 0 || msg.indexOf('未订阅') >= 0 || msg.indexOf('not subscribe') >= 0;
}

function cleanDoc(doc) {
  const copy = Object.assign({}, doc);
  delete copy._id;
  return copy;
}

async function runReminder(opts) {
  const db = opts && opts.db;
  const ts = typeof opts.now === 'function' ? opts.now() : Date.now();
  const today = dateStr(ts);
  const hour = hourOf(ts);
  let kind = null;
  if (hour === PREVIEW_HOUR) kind = 'preview';
  else if (hour === URGE_HOUR) kind = 'urge';

  const result = { kind: kind, date: today, scanned: 0, sent: 0, skipped: 0, failed: 0 };
  if (!kind) return result;

  let docs = [];
  try {
    const res = await db.collection('userProgress').where({ status: 'active' }).limit(1000).get();
    docs = (res && res.data) || [];
  } catch (err) {
    throw new Error('reminder query failed: ' + ((err && err.message) || 'unknown'));
  }
  result.scanned = docs.length;

  const flag = kind === 'preview' ? 'lastPreviewDate' : 'lastUrgeDate';
  const send = opts.send;
  const hasTemplate = !!(opts.templateId);

  for (let i = 0; i < docs.length; i += 1) {
    const doc = docs[i];
    if (doc.status !== 'active') {
      result.skipped += 1;
      continue;
    }
    if (diffDays(doc.startDate, today) < 0 || diffDays(doc.endDate, today) > 0) {
      result.skipped += 1;
      continue;
    }
    const checkin = Array.isArray(doc.checkinDates) ? doc.checkinDates : [];
    const makeup = Array.isArray(doc.makeupDates) ? doc.makeupDates : [];
    if (checkin.indexOf(today) >= 0 || makeup.indexOf(today) >= 0) {
      result.skipped += 1;
      continue;
    }
    if (doc[flag] === today) {
      result.skipped += 1;
      continue;
    }
    if (!hasTemplate || typeof send !== 'function') {
      result.skipped += 1;
      continue;
    }
    if (!(doc.remindQuota > 0)) {
      result.skipped += 1;
      continue;
    }

    const msg = buildMessage(kind, doc, today);
    let ok = false;
    let failure = null;
    try {
      const resp = await send({ touser: msg.touser, page: msg.page, data: msg.data, kind: msg.kind });
      if (resp && typeof resp === 'object' && resp.errCode !== undefined && Number(resp.errCode) !== 0) {
        failure = { code: resp.errCode, message: resp.errMsg || 'send failed' };
      } else {
        ok = true;
      }
    } catch (err) {
      failure = {
        code: (err && (err.errCode !== undefined ? err.errCode : err.code)) || 0,
        message: (err && (err.errMsg || err.message)) || 'send failed'
      };
    }

    if (ok) {
      doc[flag] = today;
      doc.remindQuota = Math.max(0, (doc.remindQuota || 0) - 1);
      doc.updatedAt = ts;
      try {
        await db.collection('userProgress').doc(doc._id).set({ data: cleanDoc(doc) });
        result.sent += 1;
      } catch (saveErr) {
        result.failed += 1;
      }
    } else {
      result.failed += 1;
      if (isExhausted(failure)) doc.remindQuota = 0;
      doc.remindLastError = {
        kind: kind,
        date: today,
        code: failure.code,
        message: String(failure.message).slice(0, 120),
        at: ts
      };
      doc.updatedAt = ts;
      try {
        await db.collection('userProgress').doc(doc._id).set({ data: cleanDoc(doc) });
      } catch (saveErr) {
        // 静默：失败状态落不了库也不影响其他用户
      }
    }
  }

  return result;
}

module.exports = {
  runReminder: runReminder,
  buildMessage: buildMessage,
  isExhausted: isExhausted,
  PREVIEW_HOUR: PREVIEW_HOUR,
  URGE_HOUR: URGE_HOUR
};
