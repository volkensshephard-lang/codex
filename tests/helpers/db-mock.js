'use strict';

// 内存版云数据库 mock：
// 覆盖 challengeService / reminderService 用到的 doc().get/set/update/remove、
// where().orderBy().skip().limit().get()/update()/remove()，
// 以及云函数端事务 runTransaction（快照隔离 + 写冲突检测与自动重试）和原子操作符。

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function isOp(value) {
  return !!(value && typeof value === 'object' && typeof value.__op === 'string');
}

const command = {
  inc: function (v) { return { __op: 'inc', value: v }; },
  neq: function (v) { return { __op: 'neq', value: v }; },
  eq: function (v) { return { __op: 'eq', value: v }; },
  gt: function (v) { return { __op: 'gt', value: v }; },
  gte: function (v) { return { __op: 'gte', value: v }; },
  lt: function (v) { return { __op: 'lt', value: v }; },
  lte: function (v) { return { __op: 'lte', value: v }; },
  in: function (v) { return { __op: 'in', value: v }; },
  nin: function (v) { return { __op: 'nin', value: v }; },
  set: function (v) { return { __op: 'set', value: v }; }
};

function matchValue(actual, expected) {
  if (!isOp(expected)) return actual === expected;
  switch (expected.__op) {
    case 'eq': return actual === expected.value;
    case 'neq': return actual !== expected.value;
    case 'gt': return actual !== undefined && actual !== null && actual > expected.value;
    case 'gte': return actual !== undefined && actual !== null && actual >= expected.value;
    case 'lt': return actual !== undefined && actual !== null && actual < expected.value;
    case 'lte': return actual !== undefined && actual !== null && actual <= expected.value;
    case 'in':
      if (Array.isArray(actual)) return expected.value.some(function (v) { return actual.indexOf(v) >= 0; });
      return Array.isArray(expected.value) && expected.value.indexOf(actual) >= 0;
    case 'nin':
      if (Array.isArray(actual)) return !expected.value.some(function (v) { return actual.indexOf(v) >= 0; });
      return !(Array.isArray(expected.value) && expected.value.indexOf(actual) >= 0);
    default: return false;
  }
}

function matches(doc, query) {
  return Object.keys(query || {}).every(function (key) {
    return matchValue(doc[key], query[key]);
  });
}

function applyUpdate(doc, data) {
  Object.keys(data || {}).forEach(function (key) {
    const value = data[key];
    if (isOp(value) && value.__op === 'inc') {
      doc[key] = (Number(doc[key]) || 0) + value.value;
    } else if (isOp(value) && value.__op === 'set') {
      doc[key] = clone(value.value);
    } else {
      doc[key] = clone(value);
    }
  });
}

function docNotFound() {
  const e = new Error('document not exists');
  e.errCode = -1;
  return e;
}

function createDb(opts) {
  const options = opts || {};
  const store = {};
  const versions = {};
  const hooks = { beforeCommit: options.beforeCommit || null };

  function coll(name, target) {
    if (!target[name]) target[name] = {};
    return target[name];
  }

  function keyOf(name, id) {
    return name + '/' + id;
  }

  function bump(name, id) {
    const key = keyOf(name, id);
    versions[key] = (versions[key] || 0) + 1;
  }

  function makeQuery(name, query, target, onWrite) {
    const state = { orderBy: null, skip: 0, limit: null };
    const q = {
      orderBy: function (field, dir) {
        state.orderBy = { field: field, dir: String(dir || 'asc').toLowerCase() === 'desc' ? -1 : 1 };
        return q;
      },
      skip: function (n) {
        state.skip = Math.max(0, Number(n) || 0);
        return q;
      },
      limit: function (n) {
        state.limit = n;
        return q;
      },
      _matchingIds: function () {
        return Object.keys(coll(name, target)).filter(function (id) {
          return matches(coll(name, target)[id], query);
        });
      },
      _orderedIds: function () {
        let ids = q._matchingIds();
        if (state.orderBy) {
          const field = state.orderBy.field;
          const sign = state.orderBy.dir;
          ids = ids.sort(function (a, b) {
            const va = coll(name, target)[a][field];
            const vb = coll(name, target)[b][field];
            if (va === vb) return a < b ? -1 : (a > b ? 1 : 0);
            return (va > vb ? 1 : -1) * sign;
          });
        } else {
          ids = ids.sort();
        }
        if (state.skip) ids = ids.slice(state.skip);
        if (typeof state.limit === 'number') ids = ids.slice(0, state.limit);
        return ids;
      },
      get: async function () {
        return { data: q._orderedIds().map(function (id) { return clone(coll(name, target)[id]); }) };
      },
      update: async function (opts) {
        const ids = q._matchingIds();
        ids.forEach(function (id) {
          applyUpdate(coll(name, target)[id], (opts && opts.data) || {});
          if (onWrite) onWrite(name, id, false);
        });
        return { stats: { updated: ids.length } };
      },
      remove: async function () {
        const ids = q._matchingIds();
        ids.forEach(function (id) {
          delete coll(name, target)[id];
          if (onWrite) onWrite(name, id, true);
        });
        return { stats: { removed: ids.length } };
      }
    };
    return q;
  }

  function makeDoc(name, id, target, touched, directWrite) {
    return {
      get: async function () {
        const doc = coll(name, target)[id];
        if (!doc) {
          if (options.throwOnNotFound === false) return { data: undefined };
          throw docNotFound();
        }
        return { data: clone(doc) };
      },
      set: async function (opts) {
        const data = clone((opts && opts.data) || {});
        data._id = id;
        coll(name, target)[id] = data;
        if (touched) touched[keyOf(name, id)] = { name: name, id: id };
        if (directWrite) directWrite(name, id);
        return { _id: id };
      },
      update: async function (opts) {
        const doc = coll(name, target)[id];
        if (!doc) throw docNotFound();
        applyUpdate(doc, (opts && opts.data) || {});
        if (touched) touched[keyOf(name, id)] = { name: name, id: id };
        if (directWrite) directWrite(name, id);
        return { stats: { updated: 1 } };
      },
      remove: async function () {
        if (!coll(name, target)[id]) throw docNotFound();
        delete coll(name, target)[id];
        if (touched) touched[keyOf(name, id)] = { name: name, id: id };
        if (directWrite) directWrite(name, id);
        return { stats: { removed: 1 } };
      }
    };
  }

  async function runTransaction(fn, retries) {
    const max = typeof retries === 'number' ? retries : 5;
    for (let attempt = 0; attempt < max; attempt += 1) {
      const snapshot = clone(store);
      const snapVersions = Object.assign({}, versions);
      const touched = {};
      const transaction = {
        collection: function (name) {
          return {
            doc: function (id) { return makeDoc(name, id, snapshot, touched, null); }
          };
        }
      };
      try {
        const result = await fn(transaction);
        if (hooks.beforeCommit) await hooks.beforeCommit(attempt, Object.keys(touched));
        const keys = Object.keys(touched);
        for (let i = 0; i < keys.length; i += 1) {
          if (versions[keys[i]] !== snapVersions[keys[i]]) {
            const conflict = new Error('transaction conflict');
            conflict.code = 'TX_CONFLICT';
            throw conflict;
          }
        }
        // 快照提交：一次性原子写入本次事务涉及的记录
        for (let i = 0; i < keys.length; i += 1) {
          const ref = touched[keys[i]];
          if (snapshot[ref.name][ref.id]) coll(ref.name, store)[ref.id] = clone(snapshot[ref.name][ref.id]);
          else delete coll(ref.name, store)[ref.id];
          bump(ref.name, ref.id);
        }
        return result;
      } catch (err) {
        if (err && err.code === 'TX_CONFLICT' && attempt + 1 < max) continue;
        throw err;
      }
    }
    throw new Error('transaction retry exhausted');
  }

  return {
    _store: store,
    _versions: versions,
    _hooks: hooks,
    command: command,
    runTransaction: runTransaction,
    collection: function (name) {
      return {
        doc: function (id) {
          return makeDoc(name, id, store, null, function (c, d) { bump(c, d); });
        },
        where: function (query) {
          return makeQuery(name, query, store, function (c, d) { bump(c, d); });
        }
      };
    }
  };
}

module.exports = { createDb: createDb, command: command };
