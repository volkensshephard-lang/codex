'use strict';

// 小程序 Page 测试支架：mock wx / getApp，提供支持点路径的 setData。

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function setByPath(target, keyPath, value) {
  const parts = String(keyPath).split('.');
  let cur = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur[parts[i]] === null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function createWxMock(initialStorage, options) {
  const opts = options || {};
  const storage = clone(initialStorage || {});
  const calls = {
    toasts: [],
    modals: [],
    subscribeCalls: [],
    navigateTo: [],
    reLaunch: [],
    navigateBack: 0,
    cloudInit: []
  };
  let modalConfirm = opts.modalConfirm !== false;
  const subscribeResult = opts.subscribeResult || 'accept';
  const wxMock = {
    getStorageSync: function (key) {
      return Object.prototype.hasOwnProperty.call(storage, key) ? clone(storage[key]) : '';
    },
    setStorageSync: function (key, value) {
      storage[key] = clone(value);
    },
    removeStorageSync: function (key) {
      delete storage[key];
    },
    showToast: function (o) {
      calls.toasts.push((o && o.title) || '');
    },
    showModal: function (o) {
      calls.modals.push({ title: (o && o.title) || '', content: (o && o.content) || '' });
      if (o && typeof o.success === 'function') {
        o.success({ confirm: modalConfirm, cancel: !modalConfirm });
      }
    },
    requestSubscribeMessage: function (o) {
      calls.subscribeCalls.push((o && o.tmplIds) || []);
      const tmplId = ((o && o.tmplIds) || [])[0];
      const res = {};
      if (subscribeResult === 'none') {
        if (o && typeof o.fail === 'function') o.fail({ errMsg: 'requestSubscribeMessage:fail' });
        return;
      }
      if (tmplId) res[tmplId] = subscribeResult === 'reject' ? 'reject' : 'accept';
      if (o && typeof o.success === 'function') o.success(res);
    },
    navigateTo: function (o) {
      calls.navigateTo.push((o && o.url) || '');
    },
    redirectTo: function (o) {
      calls.navigateTo.push((o && o.url) || '');
    },
    reLaunch: function (o) {
      calls.reLaunch.push((o && o.url) || '');
    },
    navigateBack: function () {
      calls.navigateBack += 1;
    },
    cloud: {
      init: function (o) {
        calls.cloudInit.push(o || {});
      },
      callFunction: function () {
        return Promise.resolve({ result: { ok: true, data: {} } });
      }
    }
  };
  return {
    wx: wxMock,
    storage: storage,
    calls: calls,
    setModalConfirm: function (v) { modalConfirm = !!v; }
  };
}

function installGlobals(wxMock) {
  global.wx = wxMock;
  return { globalData: {} };
}

function loadPageDefinition(modulePath) {
  let definition = null;
  global.Page = function (def) {
    definition = def;
  };
  delete require.cache[require.resolve(modulePath)];
  require(modulePath);
  if (!definition) throw new Error('Page() 未被调用: ' + modulePath);
  return definition;
}

function createPageInstance(definition) {
  const instance = {};
  Object.keys(definition).forEach(function (key) {
    if (key === 'data') {
      instance.data = clone(definition.data);
    } else if (typeof definition[key] === 'function') {
      instance[key] = definition[key].bind(instance);
    } else {
      instance[key] = definition[key];
    }
  });
  instance.setData = function (patch, cb) {
    const p = patch || {};
    Object.keys(p).forEach(function (key) {
      if (key.indexOf('.') >= 0) setByPath(instance.data, key, clone(p[key]));
      else instance.data[key] = clone(p[key]);
    });
    if (typeof cb === 'function') cb();
  };
  return instance;
}

function flushPromises() {
  return new Promise(function (resolve) {
    setImmediate(resolve);
  });
}

module.exports = {
  clone: clone,
  createWxMock: createWxMock,
  installGlobals: installGlobals,
  loadPageDefinition: loadPageDefinition,
  createPageInstance: createPageInstance,
  flushPromises: flushPromises
};
