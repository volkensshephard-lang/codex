'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createWorkoutService, workoutDocId } = require('../cloudfunctions/workoutService/service');
const { createDb } = require('./helpers/db-mock');

const NOW = new Date(2026, 0, 15, 10, 0, 0).getTime();

function makeService(db, openid, now) {
  return createWorkoutService({
    db: db,
    openid: openid,
    now: function () {
      return now === undefined ? NOW : now;
    }
  });
}

function samplePayload(clientId, overrides) {
  const base = {
    clientId: clientId || 'client_000001',
    planId: 'p1',
    planName: '增肌入门 · 三分化',
    startedAt: NOW - 30 * 60 * 1000,
    endedAt: NOW - 5 * 60 * 1000,
    exercises: [
      {
        name: '杠铃深蹲',
        target: '4 组 × 8–12 次',
        tip: '双脚与肩同宽',
        sets: [
          { kg: 60, reps: 10, done: true },
          { kg: 60, reps: 8, done: true },
          { kg: '', reps: '', done: false }
        ]
      },
      {
        name: '平板支撑',
        target: '3 组 × 30 秒',
        sets: [{ kg: 0, reps: 1, done: true }]
      }
    ]
  };
  return Object.assign(base, overrides || {});
}

test('createWorkoutService：缺少微信身份时拒绝创建', function () {
  assert.throws(
    function () { createWorkoutService({ db: createDb(), openid: '' }); },
    function (err) { return err.code === 'UNAUTHENTICATED'; }
  );
  assert.throws(
    function () { createWorkoutService({ db: createDb() }); },
    function (err) { return err.code === 'UNAUTHENTICATED'; }
  );
});

test('getProfile / updateProfile：默认值、创建与增量更新、持久化到 users 集合', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');

  assert.deepEqual(await svc.getProfile(), { profile: null });

  const created = await svc.updateProfile({ goal: '减脂' });
  assert.equal(created.profile.goal, '减脂');
  assert.deepEqual(created.profile.gear, ['健身房']);
  assert.equal(created.profile.restSec, 90);
  assert.equal(created.profile.currentPlanId, null);
  assert.equal(created.profile.onboarded, false);
  assert.equal(created.profile.createdAt, NOW);
  assert.equal(created.profile.updatedAt, NOW);
  assert.equal(db._store.users.openid_A.owner, 'openid_A');
  assert.equal(db._store.users.openid_A._id, 'openid_A');

  const LATER = NOW + 60 * 1000;
  const svc2 = makeService(db, 'openid_A', LATER);
  const updated = await svc2.updateProfile({
    restSec: 120,
    gear: ['哑铃', '自重', '哑铃'],
    currentPlanId: ' p2 ',
    onboarded: true
  });
  assert.equal(updated.profile.goal, '减脂');
  assert.deepEqual(updated.profile.gear, ['哑铃', '自重']);
  assert.equal(updated.profile.restSec, 120);
  assert.equal(updated.profile.currentPlanId, 'p2');
  assert.equal(updated.profile.onboarded, true);
  assert.equal(updated.profile.createdAt, NOW);
  assert.equal(updated.profile.updatedAt, LATER);
  assert.deepEqual((await svc2.getProfile()).profile, updated.profile);

  await assert.rejects(svc.updateProfile({ restSec: 45 }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(svc.updateProfile({}), { code: 'INVALID_ARGUMENT' });
});

test('saveWorkout：服务端写入 owner 与汇总，忽略客户端传入的身份与额外字段', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');

  const payload = samplePayload('client_000001');
  payload.owner = 'openid_B';
  payload.openid = 'openid_B';
  payload._openid = 'openid_B';
  payload._id = 'hacked_id';
  payload.volume = 999999;
  payload.doneSets = 99;

  const res = await svc.saveWorkout(payload);
  const expectedId = workoutDocId('openid_A', 'client_000001');
  assert.equal(res.duplicate, false);
  assert.equal(res.workout.id, expectedId);
  assert.equal(res.workout.planId, 'p1');
  assert.equal(res.workout.durationMin, 25);
  assert.equal(res.workout.doneSets, 3);
  assert.equal(res.workout.setCount, 3);
  assert.equal(res.workout.volume, 1080);

  const doc = db._store.workouts[expectedId];
  assert.equal(doc.owner, 'openid_A');
  assert.equal(doc.volume, 1080);
  assert.equal(Object.keys(db._store.workouts).length, 1);
});

test('saveWorkout：同一 clientId 重复提交只落一条记录（幂等）', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');
  const first = await svc.saveWorkout(samplePayload('client_same_01'));
  const id = first.workout.id;

  const secondPayload = samplePayload('client_same_01');
  secondPayload.exercises = [{ name: '硬拉', sets: [{ kg: 200, reps: 5, done: true }] }];
  const second = await svc.saveWorkout(secondPayload);

  assert.equal(second.duplicate, true);
  assert.equal(second.workout.id, id);
  assert.equal(second.workout.planId, 'p1');
  assert.equal(second.workout.volume, 1080);
  assert.equal(second.workout.exercises[0].name, '杠铃深蹲');
  assert.equal(Object.keys(db._store.workouts).length, 1);

  // 网络失败后重试语义：同 clientId 第三次提交仍然不新增记录
  const third = await svc.saveWorkout(samplePayload('client_same_01'));
  assert.equal(third.duplicate, true);
  assert.equal(Object.keys(db._store.workouts).length, 1);
});

test('saveWorkout：参数不合法时不写入任何记录', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');
  await assert.rejects(
    svc.saveWorkout(samplePayload('client_000002', {
      exercises: [{ name: '卧推', sets: [{ kg: 40, reps: 10, done: false }] }]
    })),
    { code: 'INVALID_ARGUMENT' }
  );
  await assert.rejects(svc.saveWorkout(samplePayload('short')), { code: 'INVALID_ARGUMENT' });
  assert.equal(Object.keys(db._store.workouts || {}).length, 0);
});

test('身份隔离：两个用户不能读取、修改或删除彼此的记录', async function () {
  const db = createDb();
  const svcA = makeService(db, 'openid_A');
  const svcB = makeService(db, 'openid_B');

  const a1 = await svcA.saveWorkout(samplePayload('shared_client_1', { startedAt: NOW - 3 * 3600 * 1000, endedAt: NOW - 2 * 3600 * 1000 }));
  const a2 = await svcA.saveWorkout(samplePayload('client_a_2', { startedAt: NOW - 2 * 3600 * 1000, endedAt: NOW - 3600 * 1000 }));
  const b1 = await svcB.saveWorkout(samplePayload('shared_client_1', { startedAt: NOW - 3600 * 1000, endedAt: NOW - 1800 * 1000 }));

  // 同一 clientId 在不同用户下生成不同文档
  assert.notEqual(a1.workout.id, b1.workout.id);
  assert.equal(a1.workout.id, 'w_openid_A_shared_client_1');
  assert.equal(b1.workout.id, 'w_openid_B_shared_client_1');

  const listA = await svcA.listWorkouts();
  assert.equal(listA.workouts.length, 2);
  assert.deepEqual(listA.workouts.map(function (w) { return w.id; }), [a2.workout.id, a1.workout.id]);
  const listB = await svcB.listWorkouts();
  assert.equal(listB.workouts.length, 1);
  assert.equal(listB.workouts[0].id, b1.workout.id);

  await assert.rejects(svcB.getWorkout(a1.workout.id), { code: 'NOT_FOUND' });
  await assert.rejects(svcB.updateWorkout({
    id: a1.workout.id,
    exercises: [{ name: '硬拉', sets: [{ kg: 10, reps: 1, done: true }] }]
  }), { code: 'NOT_FOUND' });
  await assert.rejects(svcB.deleteWorkout({ id: a1.workout.id }), { code: 'NOT_FOUND' });
  assert.equal(db._store.workouts[a1.workout.id].volume, 1080);

  // 删除自己的记录不影响他人
  const removed = await svcA.deleteWorkout({ id: a1.workout.id });
  assert.equal(removed.id, a1.workout.id);
  await assert.rejects(svcA.getWorkout(a1.workout.id), { code: 'NOT_FOUND' });
  assert.equal((await svcB.listWorkouts()).workouts.length, 1);

  // 清空自己的记录只删除自己的
  const cleared = await svcA.deleteAllWorkouts();
  assert.equal(cleared.removed, 1);
  assert.equal((await svcA.listWorkouts()).workouts.length, 0);
  assert.equal((await svcB.listWorkouts()).workouts.length, 1);
  assert.ok(db._store.workouts[b1.workout.id]);
});

test('getWorkout / listWorkouts：参数校验与按开始时间倒序', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');
  const t1 = NOW - 5 * 3600 * 1000;
  const t2 = NOW - 3600 * 1000;
  const t3 = NOW - 2 * 3600 * 1000;
  const w1 = await svc.saveWorkout(samplePayload('client_order_1', { startedAt: t1, endedAt: t1 + 600000 }));
  const w2 = await svc.saveWorkout(samplePayload('client_order_2', { startedAt: t2, endedAt: t2 + 600000 }));
  const w3 = await svc.saveWorkout(samplePayload('client_order_3', { startedAt: t3, endedAt: t3 + 600000 }));

  const list = await svc.listWorkouts();
  assert.deepEqual(list.workouts.map(function (w) { return w.id; }), [w2.workout.id, w3.workout.id, w1.workout.id]);
  assert.deepEqual(list.workouts[0].exercises, w2.workout.exercises);

  await assert.rejects(svc.getWorkout(''), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(svc.getWorkout(null), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(svc.getWorkout('missing_id'), { code: 'NOT_FOUND' });
});

test('updateWorkout：重新计算汇总并保持其他字段不变', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');
  const saved = await svc.saveWorkout(samplePayload('client_update_1'));
  const LATER = NOW + 10 * 60 * 1000;
  const svcLater = makeService(db, 'openid_A', LATER);

  const updated = await svcLater.updateWorkout({
    id: saved.workout.id,
    exercises: [
      { name: '杠铃深蹲', sets: [{ kg: 100, reps: 5, done: true }, { kg: 800, reps: 5, done: false }] },
      { name: '平板支撑', sets: [{ kg: 0, reps: 60, done: true }] }
    ]
  });
  assert.equal(updated.workout.doneSets, 2);
  assert.equal(updated.workout.setCount, 3);
  assert.equal(updated.workout.volume, 500);
  assert.equal(updated.workout.planId, 'p1');
  assert.equal(updated.workout.startedAt, NOW - 30 * 60 * 1000);
  assert.equal(updated.workout.updatedAt, LATER);
  assert.equal(db._store.workouts[saved.workout.id].volume, 500);
  assert.equal(db._store.workouts[saved.workout.id].doneSets, 2);

  // 至少保留一组已完成的组
  await assert.rejects(svcLater.updateWorkout({
    id: saved.workout.id,
    exercises: [{ name: '杠铃深蹲', sets: [{ kg: 100, reps: 5, done: false }] }]
  }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(svcLater.updateWorkout({ id: '', exercises: [] }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(svcLater.updateWorkout({
    id: 'w_missing',
    exercises: [{ name: '杠铃深蹲', sets: [{ kg: 10, reps: 5, done: true }] }]
  }), { code: 'NOT_FOUND' });
});

test('handleAction：分发全部动作并拒绝未知动作', async function () {
  const db = createDb();
  const svc = makeService(db, 'openid_A');

  assert.deepEqual(await svc.handleAction({ action: 'getProfile', payload: {} }), { profile: null });
  const profileRes = await svc.handleAction({ action: 'updateProfile', payload: { goal: '增肌', onboarded: true } });
  assert.equal(profileRes.profile.onboarded, true);

  const saved = await svc.handleAction({ action: 'saveWorkout', payload: samplePayload('client_action_1') });
  const id = saved.workout.id;
  assert.equal((await svc.handleAction({ action: 'listWorkouts' })).workouts.length, 1);
  assert.equal((await svc.handleAction({ action: 'getWorkout', payload: { id: id } })).workout.id, id);
  const updated = await svc.handleAction({
    action: 'updateWorkout',
    payload: { id: id, exercises: [{ name: '硬拉', sets: [{ kg: 80, reps: 6, done: true }] }] }
  });
  assert.equal(updated.workout.volume, 480);
  assert.equal((await svc.handleAction({ action: 'deleteWorkout', payload: { id: id } })).id, id);
  assert.equal((await svc.handleAction({ action: 'deleteAllWorkouts' })).removed, 0);

  await assert.rejects(svc.handleAction({ action: 'dropDatabase' }), { code: 'UNKNOWN_ACTION' });
  await assert.rejects(svc.handleAction(null), { code: 'UNKNOWN_ACTION' });
});

test('getDoc：读取异常抛 INTERNAL 而不是当作不存在（不覆盖已有记录与资料）', async function () {
  const rawDb = createDb();
  const svc = makeService(rawDb, 'openid_A');
  const saved = await svc.saveWorkout(samplePayload('client_read_fail_1'));

  let failReads = true;
  const flakyDb = {
    _store: rawDb._store,
    collection: function (name) {
      const col = rawDb.collection(name);
      return {
        doc: function (id) {
          const d = col.doc(id);
          return {
            get: async function () {
              if (failReads) {
                const e = new Error('database request:fail timeout');
                e.errCode = -501001;
                throw e;
              }
              return d.get();
            },
            set: d.set,
            update: d.update,
            remove: d.remove
          };
        },
        where: function (query) {
          return col.where(query);
        }
      };
    }
  };
  const svcFlaky = makeService(flakyDb, 'openid_A');

  // 保存时读失败：报错而不是整条 set 覆盖已有记录（幂等保护不被绕过）
  await assert.rejects(svcFlaky.saveWorkout(samplePayload('client_read_fail_1', {
    exercises: [{ name: '硬拉', sets: [{ kg: 999, reps: 9, done: true }] }]
  })), { code: 'INTERNAL' });
  assert.equal(rawDb._store.workouts[saved.workout.id].volume, 1080);
  assert.equal(rawDb._store.workouts[saved.workout.id].exercises[0].name, '杠铃深蹲');

  // 查看 / 更新 / 删除：读失败是服务异常，不应误报 NOT_FOUND
  await assert.rejects(svcFlaky.getWorkout(saved.workout.id), { code: 'INTERNAL' });
  await assert.rejects(svcFlaky.updateWorkout({
    id: saved.workout.id,
    exercises: [{ name: '硬拉', sets: [{ kg: 80, reps: 5, done: true }] }]
  }), { code: 'INTERNAL' });
  await assert.rejects(svcFlaky.deleteWorkout({ id: saved.workout.id }), { code: 'INTERNAL' });
  assert.equal(rawDb._store.workouts[saved.workout.id].volume, 1080);

  // 资料：读失败不能用默认值 + 补丁覆盖已有资料
  const created = await svc.updateProfile({ goal: '减脂', restSec: 120 });
  await assert.rejects(svcFlaky.updateProfile({ goal: '增肌' }), { code: 'INTERNAL' });
  assert.equal(rawDb._store.users.openid_A.goal, '减脂');
  assert.equal(rawDb._store.users.openid_A.restSec, 120);
  assert.ok(created.profile);

  // 读取恢复后同一 clientId 重试：命中已有记录，duplicate 且不覆盖
  failReads = false;
  const retry = await svcFlaky.saveWorkout(samplePayload('client_read_fail_1', {
    exercises: [{ name: '硬拉', sets: [{ kg: 999, reps: 9, done: true }] }]
  }));
  assert.equal(retry.duplicate, true);
  assert.equal(retry.workout.volume, 1080);
  assert.equal(retry.workout.exercises[0].name, '杠铃深蹲');

  // 真正不存在（errCode -1 / document not exists）仍按 null 处理
  await assert.rejects(svcFlaky.getWorkout('w_openid_A_missing_doc'), { code: 'NOT_FOUND' });
  assert.deepEqual(await svcFlaky.getProfile(), { profile: created.profile });
});

test('getDoc：集合不存在等错误不被误判为文档不存在', async function () {
  const brokenDb = {
    collection: function () {
      return {
        doc: function () {
          return {
            get: async function () {
              const e = new Error('document.get:fail -502005 database collection not exists');
              e.errCode = -502005;
              throw e;
            },
            set: async function () {
              throw new Error('set 不应被调用');
            }
          };
        }
      };
    }
  };
  const svc = makeService(brokenDb, 'openid_A');
  await assert.rejects(svc.saveWorkout(samplePayload('client_col_missing')), { code: 'INTERNAL' });
});
