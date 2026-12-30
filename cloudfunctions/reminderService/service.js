'use strict';

// 提醒尽力而为：
// - 定时触发器每日 18:00（预告）与 21:00（催办）各跑一次（见 config.json）。
// - 仅给「进行中、今天还没打卡、今天未提醒过、仍有订阅额度」的用户发送一次性订阅消息。
// - 幂等标记发送前落库：先用条件原子更新占用 lastPreviewDate / lastUrgeDate 并扣减额度，
//   占用成功才发送；重复触发或并发触发只有一个能占用成功，杜绝重复下发。
// - 发送失败静默：非额度类错误回滚标记与额度并记 remindLastError；额度类错误置 0 并回滚标记，
//   页面据 remindQuota=0 展示兜底提示，不影响其他用户。
// - 扫描分页：按 _id 升序 skip/limit 分批读取，避免单次 limit 截断用户。

const { dateStr, diffDays, hourOf } = require('./lib/date');

const CHALLENGE_TITLE = '7天·动起来';
const PREVIEW_HOUR = 18;
const URGE_HOUR = 21;
const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGES = 1000;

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

async function scanActivePage(db, offset, pageSize) {
  let ref = db.collection('userProgress').where({ status: 'active' });
  if (typeof ref.orderBy === 'function') ref = ref.orderBy('_id', 'asc');
  if (typeof ref.skip === 'function') ref = ref.skip(offset);
  if (typeof ref.limit === 'function') ref = ref.limit(pageSize);
  const res = await ref.get();
  return (res && res.data) || [];
}

// 发送前条件原子占用：仅当标记不是今天、额度 > 0、仍为 active 且今日未打卡/未补卡时，
// 才原子写入幂等标记并扣减 1 次额度；stats.updated === 1 才允许发送。
async function claimSendSlot(db, doc, flag, today, ts) {
  const _ = db.command;
  if (!_ || typeof _.neq !== 'function' || typeof _.inc !== 'function' || typeof _.gt !== 'function') {
    throw new Error('database command operators unavailable');
  }
  const patch = {};
  patch[flag] = today;
  patch.remindQuota = _.inc(-1);
  patch.updatedAt = ts;
  const query = {
    _id: doc._id,
    status: 'active',
    remindQuota: _.gt(0)
  };
  query[flag] = _.neq(today);
  if (typeof _.nin === 'function') {
    query.checkinDates = _.nin([today]);
    query.makeupDates = _.nin([today]);
  }
  const res = await db.collection('userProgress').where(query).update({ data: patch });
  return !!(res && res.stats && res.stats.updated === 1);
}

// 发送失败后回滚占用（幂等标记恢复原值，非额度类错误归还额度，额度类错误直接清零）。
async function releaseSendSlot(db, doc, flag, failure, kind, today, ts) {
  const _ = db.command;
  const patch = {
    [flag]: doc[flag] === undefined ? null : doc[flag],
    remindLastError: {
      kind: kind,
      date: today,
      code: failure.code,
      message: String(failure.message).slice(0, 120),
      at: ts
    },
    updatedAt: ts
  };
  if (isExhausted(failure)) patch.remindQuota = 0;
  else patch.remindQuota = _.inc(1);
  try {
    await db.collection('userProgress').doc(doc._id).update({ data: patch });
  } catch (saveErr) {
    // 静默：失败状态落不了库也不影响其他用户
  }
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

  const pageSize = Number.isInteger(opts.pageSize) && opts.pageSize > 0 ? opts.pageSize : DEFAULT_PAGE_SIZE;
  const maxPages = Number.isInteger(opts.maxPages) && opts.maxPages > 0 ? opts.maxPages : MAX_PAGES;
  const flag = kind === 'preview' ? 'lastPreviewDate' : 'lastUrgeDate';
  const send = opts.send;
  const hasTemplate = !!(opts.templateId);

  for (let page = 0; page < maxPages; page += 1) {
    let docs;
    try {
      docs = await scanActivePage(db, page * pageSize, pageSize);
    } catch (err) {
      throw new Error('reminder query failed: ' + ((err && err.message) || 'unknown'));
    }
    if (!docs.length) break;
    result.scanned += docs.length;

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
      if (doc[flag] === today || !(doc.remindQuota > 0)) {
        result.skipped += 1;
        continue;
      }
      if (!hasTemplate || typeof send !== 'function') {
        result.skipped += 1;
        continue;
      }

      let claimed;
      try {
        claimed = await claimSendSlot(db, doc, flag, today, ts);
      } catch (claimErr) {
        result.failed += 1;
        continue;
      }
      if (!claimed) {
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
        result.sent += 1;
      } else {
        result.failed += 1;
        await releaseSendSlot(db, doc, flag, failure, kind, today, ts);
      }
    }

    if (docs.length < pageSize) break;
  }

  return result;
}

module.exports = {
  runReminder: runReminder,
  buildMessage: buildMessage,
  isExhausted: isExhausted,
  PREVIEW_HOUR: PREVIEW_HOUR,
  URGE_HOUR: URGE_HOUR,
  DEFAULT_PAGE_SIZE: DEFAULT_PAGE_SIZE
};
