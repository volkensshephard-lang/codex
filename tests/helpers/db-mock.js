'use strict';

// 内存版云数据库 mock：
// 覆盖 challengeService / reminderService 用到的 doc().get/set/remove、
// where().orderBy().limit().get()/remove()。

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createDb() {
  const store = {};

  function coll(name) {
    if (!store[name]) store[name] = {};
    return store[name];
  }

  function matches(doc, query) {
    return Object.keys(query || {}).every(function (key) {
      return doc[key] === query[key];
    });
  }

  function makeQuery(name, query) {
    const state = { orderBy: null, limit: null };
    const q = {
      orderBy: function (field, dir) {
        state.orderBy = { field: field, dir: String(dir || 'asc').toLowerCase() === 'desc' ? -1 : 1 };
        return q;
      },
      limit: function (n) {
        state.limit = n;
        return q;
      },
      get: async function () {
        let list = Object.keys(coll(name))
          .map(function (id) { return coll(name)[id]; })
          .filter(function (doc) { return matches(doc, query); });
        if (state.orderBy) {
          const field = state.orderBy.field;
          const sign = state.orderBy.dir;
          list = list.slice().sort(function (a, b) {
            if (a[field] === b[field]) return 0;
            return (a[field] > b[field] ? 1 : -1) * sign;
          });
        }
        if (typeof state.limit === 'number') list = list.slice(0, state.limit);
        return { data: list.map(clone) };
      },
      remove: async function () {
        let removed = 0;
        Object.keys(coll(name)).forEach(function (id) {
          if (matches(coll(name)[id], query)) {
            delete coll(name)[id];
            removed += 1;
          }
        });
        return { stats: { removed: removed } };
      }
    };
    return q;
  }

  return {
    _store: store,
    collection: function (name) {
      return {
        doc: function (id) {
          return {
            get: async function () {
              const doc = coll(name)[id];
              if (!doc) {
                const e = new Error('document not exists');
                e.errCode = -1;
                throw e;
              }
              return { data: clone(doc) };
            },
            set: async function (opts) {
              const data = clone((opts && opts.data) || {});
              data._id = id;
              coll(name)[id] = data;
              return { _id: id };
            },
            update: async function (opts) {
              const doc = coll(name)[id];
              if (!doc) {
                const e = new Error('document not exists');
                e.errCode = -1;
                throw e;
              }
              Object.assign(coll(name)[id], clone((opts && opts.data) || {}));
              return { stats: { updated: 1 } };
            },
            remove: async function () {
              if (!coll(name)[id]) {
                const e = new Error('document not exists');
                e.errCode = -1;
                throw e;
              }
              delete coll(name)[id];
              return { stats: { removed: 1 } };
            }
          };
        },
        where: function (query) {
          return makeQuery(name, query);
        }
      };
    }
  };
}

module.exports = { createDb: createDb };
