'use strict';

// 小程序 Page 测试支架：mock wx / getApp，提供支持点路径的 setData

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

function createWxMock(initialStorage) {
  const storage = clone(initialStorage || {});
  const calls = {
    toasts: [],
    switchTabs: [],
    navigateTo: [],
    reLaunch: [],
    navigateBack: 0,
    vibrate: 0,
    cloudInit: []
  };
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
    showToast: function (opts) {
      calls.toasts.push((opts && opts.title) || '');
    },
    switchTab: function (opts) {
      calls.switchTabs.push((opts && opts.url) || '');
    },
    navigateTo: function (opts) {
      calls.navigateTo.push((opts && opts.url) || '');
    },
    reLaunch: function (opts) {
      calls.reLaunch.push((opts && opts.url) || '');
    },
    navigateBack: function () {
      calls.navigateBack += 1;
    },
    vibrateShort: function () {
      calls.vibrate += 1;
    },
    cloud: {
      init: function (opts) {
        calls.cloudInit.push(opts || {});
      },
      callFunction: function () {
        return Promise.resolve({ result: { ok: true, data: {} } });
      }
    }
  };
  return { wx: wxMock, storage: storage, calls: calls };
}

function installGlobals(wxMock) {
  global.wx = wxMock;
  const app = {
    globalData: {
      freshDraft: false,
      backgroundResume: false
    }
  };
  global.getApp = function () {
    return app;
  };
  return app;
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
      if (key.indexOf('.') >= 0) {
        setByPath(instance.data, key, clone(p[key]));
      } else {
        instance.data[key] = clone(p[key]);
      }
    });
    if (typeof cb === 'function') cb();
  };
  instance.getTabBar = function () {
    return null;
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
