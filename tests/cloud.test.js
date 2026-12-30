'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const cloud = require('../miniprogram/utils/cloud');
const api = require('../miniprogram/utils/api');
const subscribe = require('../miniprogram/utils/subscribe');
const config = require('../miniprogram/utils/config');

function installWx(handler) {
  const calls = [];
  global.wx = {
    cloud: {
      init: function () {},
      callFunction: function (opts) {
        calls.push(opts);
        handler(opts);
      }
    }
  };
  return calls;
}

test('cloud.call：无云开发环境时返回 NO_CLOUD', async function () {
  const prev = global.wx;
  delete global.wx;
  try {
    const res = await cloud.call('getProgress');
    assert.equal(res.data, null);
    assert.equal(res.error.code, 'NO_CLOUD');
  } finally {
    if (prev !== undefined) global.wx = prev;
  }
});

test('cloud.call：成功返回 data，失败返回结构化错误', async function () {
  installWx(function (opts) {
    opts.success({ result: { ok: true, data: { joined: true } } });
  });
  const ok = await cloud.call('getProgress', { a: 1 });
  assert.deepEqual(ok, { data: { joined: true }, error: null });

  installWx(function (opts) {
    opts.success({ result: { ok: false, error: { code: 'NOT_JOINED', message: '还没有加入挑战' } } });
  });
  const bad = await cloud.call('checkin');
  assert.equal(bad.data, null);
  assert.equal(bad.error.code, 'NOT_JOINED');
  assert.equal(bad.error.message, '还没有加入挑战');

  installWx(function (opts) {
    opts.success({ result: null });
  });
  const unknown = await cloud.call('x');
  assert.equal(unknown.error.code, 'UNKNOWN');
});

test('cloud.call：fail 回调按错误文案映射', async function () {
  const cases = [
    ['cloud init fail: env not found', 'CLOUD_CONFIG'],
    ['FunctionName parameter could not be found', 'CLOUD_CONFIG'],
    ['request:fail timeout', 'NETWORK']
  ];
  for (const item of cases) {
    const msg = item[0];
    const expected = item[1];
    installWx(function (opts) {
      opts.fail({ errMsg: msg });
    });
    const res = await cloud.call('getProgress');
    assert.equal(res.data, null);
    assert.equal(res.error.code, expected, msg);
  }
});

test('api：动作与 payload 映射到 challengeService', async function () {
  const calls = installWx(function (opts) {
    opts.success({ result: { ok: true, data: {} } });
  });
  await api.getChallenge();
  await api.getProgress();
  await api.joinChallenge();
  await api.checkin({ dayIndex: 3 });
  await api.makeup(2);
  await api.restartChallenge();
  await api.recordSubscribe(1);

  assert.deepEqual(calls.map(function (c) { return c.name; }), [
    'challengeService', 'challengeService', 'challengeService', 'challengeService',
    'challengeService', 'challengeService', 'challengeService'
  ]);
  assert.deepEqual(calls.map(function (c) { return c.data.action; }), [
    'getChallenge', 'getProgress', 'joinChallenge', 'checkin', 'makeup', 'restartChallenge', 'recordSubscribe'
  ]);
  assert.deepEqual(calls[3].data.payload, { dayIndex: 3 });
  assert.deepEqual(calls[4].data.payload, { dayIndex: 2 });
  assert.deepEqual(calls[6].data.payload, { count: 1 });
});

test('subscribe：未配置模板时直接回调 false；配置后同步拉起授权并回传结果', function () {
  const prev = config.subscribeTemplateId;
  try {
    config.subscribeTemplateId = '';
    let called = 0;
    let result = null;
    global.wx = {};
    subscribe.requestRemindSubscribe(function (granted) {
      called += 1;
      result = granted;
    });
    assert.equal(called, 1);
    assert.equal(result, false);
    assert.equal(subscribe.isConfigured(), false);

    config.subscribeTemplateId = 'TPL_TEST';
    assert.equal(subscribe.isConfigured(), true);
    let tmplIds = null;
    global.wx = {
      requestSubscribeMessage: function (opts) {
        tmplIds = opts.tmplIds;
        opts.success({ TPL_TEST: 'accept' });
      }
    };
    let accepted = null;
    subscribe.requestRemindSubscribe(function (granted) { accepted = granted; });
    assert.deepEqual(tmplIds, ['TPL_TEST']);
    assert.equal(accepted, true);

    global.wx = {
      requestSubscribeMessage: function (opts) {
        opts.success({ TPL_TEST: 'reject' });
      }
    };
    let rejected = null;
    subscribe.requestRemindSubscribe(function (granted) { rejected = granted; });
    assert.equal(rejected, false);

    global.wx = {
      requestSubscribeMessage: function (opts) {
        opts.fail({ errMsg: 'requestSubscribeMessage:fail' });
      }
    };
    let failed = null;
    subscribe.requestRemindSubscribe(function (granted) { failed = granted; });
    assert.equal(failed, false);
  } finally {
    config.subscribeTemplateId = prev;
    delete global.wx;
  }
});
