'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateClientId,
  validateExercises,
  validateWorkoutPayload,
  validateProfilePatch,
  computeSummary
} = require('../cloudfunctions/workoutService/lib/validate');

const NOW = new Date(2026, 0, 15, 10, 0, 0).getTime();

function expectInvalid(fn, messagePart) {
  assert.throws(fn, function (err) {
    assert.equal(err.code, 'INVALID_ARGUMENT');
    if (messagePart) {
      assert.ok(err.message.indexOf(messagePart) >= 0, '实际错误信息: ' + err.message);
    }
    return true;
  });
}

function samplePayload(overrides) {
  const base = {
    clientId: 'c_mock_000001',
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
      }
    ]
  };
  return Object.assign(base, overrides || {});
}

test('validateClientId：接受 8–64 位字母数字、下划线、连字符并去除首尾空白', function () {
  assert.equal(validateClientId('  c_abc-1234  '), 'c_abc-1234');
  assert.equal(validateClientId('a'.repeat(64)), 'a'.repeat(64));
});

test('validateClientId：过短、过长、含非法字符或非字符串均拒绝', function () {
  expectInvalid(function () { validateClientId('short'); }, '记录标识');
  expectInvalid(function () { validateClientId('a'.repeat(65)); });
  expectInvalid(function () { validateClientId('c_abc 1234'); });
  expectInvalid(function () { validateClientId('c_abc$1234'); });
  expectInvalid(function () { validateClientId(12345678); });
  expectInvalid(function () { validateClientId(null); });
});

test('validateExercises：清洗合法数据、丢弃全空未完成组、忽略多余字段', function () {
  const cleaned = validateExercises([
    {
      name: '  杠铃深蹲  ',
      target: ' 4 组 × 8–12 次 ',
      tip: ' 双脚与肩同宽 ',
      bodyweight: true,
      sets: [
        { kg: '60.5', reps: '10', done: true },
        { kg: '', reps: '8', done: false },
        { kg: '', reps: '', done: false },
        { kg: 0, reps: 15, done: true }
      ]
    },
    {
      name: '空动作',
      sets: [{ kg: '', reps: '', done: false }]
    }
  ]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].name, '杠铃深蹲');
  assert.equal(cleaned[0].target, '4 组 × 8–12 次');
  assert.equal(cleaned[0].tip, '双脚与肩同宽');
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned[0], 'bodyweight'), false);
  assert.deepEqual(cleaned[0].sets, [
    { kg: 60.5, reps: 10, done: true },
    { kg: null, reps: 8, done: false },
    { kg: 0, reps: 15, done: true }
  ]);
});

test('validateExercises：重量与次数边界', function () {
  const ok = validateExercises([{ name: '硬拉', sets: [{ kg: '2000', reps: '500', done: true }] }]);
  assert.equal(ok[0].sets[0].kg, 2000);
  assert.equal(ok[0].sets[0].reps, 500);

  const rounded = validateExercises([{ name: '硬拉', sets: [{ kg: '60.256', reps: 5, done: false }] }]);
  assert.equal(rounded[0].sets[0].kg, 60.26);

  expectInvalid(function () { validateExercises([{ name: '硬拉', sets: [{ kg: -1, reps: 5, done: false }] }]); }, '重量');
  expectInvalid(function () { validateExercises([{ name: '硬拉', sets: [{ kg: 2001, reps: 5, done: false }] }]); }, '重量');
  expectInvalid(function () { validateExercises([{ name: '硬拉', sets: [{ kg: 10, reps: 1.5, done: false }] }]); }, '整数');
  expectInvalid(function () { validateExercises([{ name: '硬拉', sets: [{ kg: 10, reps: 501, done: false }] }]); }, '次数');
  expectInvalid(function () { validateExercises([{ name: '硬拉', sets: [{ kg: 'abc', reps: 5, done: false }] }]); }, '数字');
});

test('validateExercises：已完成组必须有重量和次数，且次数至少为 1', function () {
  expectInvalid(function () {
    validateExercises([{ name: '卧推', sets: [{ kg: '', reps: 10, done: true }] }]);
  }, '已完成的组需要填写重量和次数');
  expectInvalid(function () {
    validateExercises([{ name: '卧推', sets: [{ kg: 40, reps: '', done: true }] }]);
  }, '已完成的组需要填写重量和次数');
  expectInvalid(function () {
    validateExercises([{ name: '卧推', sets: [{ kg: 40, reps: 0, done: true }] }]);
  }, '至少为 1');
  // 未完成组允许只填重量或只填次数
  const partial = validateExercises([{ name: '卧推', sets: [{ kg: 40, reps: null, done: false }] }]);
  assert.deepEqual(partial[0].sets, [{ kg: 40, reps: null, done: false }]);
});

test('validateExercises：动作与组数上限', function () {
  const many = [];
  for (let i = 0; i < 31; i += 1) many.push({ name: 'A' + i, sets: [] });
  expectInvalid(function () { validateExercises(many); }, '动作数量过多');

  const sets = [];
  for (let i = 0; i < 31; i += 1) sets.push({ kg: 10, reps: 5, done: false });
  expectInvalid(function () { validateExercises([{ name: '卧推', sets: sets }]); }, '组数量过多');

  expectInvalid(function () { validateExercises('not-array'); }, '训练动作');
  expectInvalid(function () { validateExercises([null]); }, '动作格式');
  expectInvalid(function () { validateExercises([{ name: '  ', sets: [] }]); }, '动作名称');
  expectInvalid(function () { validateExercises([{ name: 'A'.repeat(41), sets: [] }]); }, '动作名称过长');
  expectInvalid(function () { validateExercises([{ name: '卧推', sets: 'bad' }]); }, '组数据');
  expectInvalid(function () { validateExercises([{ name: '卧推', sets: ['bad'] }]); }, '组数据');
});

test('computeSummary：仅统计已完成组的组数与训练量，自重 0 kg 仍计组数', function () {
  const summary = computeSummary([
    { sets: [{ kg: 60, reps: 10, done: true }, { kg: 60, reps: 8, done: true }, { kg: 100, reps: 10, done: false }] },
    { sets: [{ kg: 0, reps: 15, done: true }, { kg: null, reps: 5, done: false }] }
  ]);
  assert.deepEqual(summary, { doneSets: 3, setCount: 5, volume: 1080 });
});

test('validateWorkoutPayload：返回清洗后的记录并计算时长与汇总', function () {
  const result = validateWorkoutPayload(samplePayload(), NOW);
  assert.equal(result.clientId, 'c_mock_000001');
  assert.equal(result.planId, 'p1');
  assert.equal(result.planName, '增肌入门 · 三分化');
  assert.equal(result.durationMin, 25);
  assert.equal(result.endedAt, NOW - 5 * 60 * 1000);
  assert.equal(result.exercises.length, 1);
  assert.equal(result.exercises[0].sets.length, 2);
  assert.deepEqual(result.summary, { doneSets: 2, setCount: 2, volume: 1080 });
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'owner'), false);
});

test('validateWorkoutPayload：endedAt 缺省用当前时间，时长限制在 1–600 分钟', function () {
  const p1 = samplePayload({ startedAt: NOW - 10 * 1000 });
  delete p1.endedAt;
  const r1 = validateWorkoutPayload(p1, NOW);
  assert.equal(r1.endedAt, NOW);
  assert.equal(r1.durationMin, 1);

  const r2 = validateWorkoutPayload(samplePayload({ startedAt: NOW - 20 * 60 * 60 * 1000, endedAt: NOW }), NOW);
  assert.equal(r2.durationMin, 600);
});

test('validateWorkoutPayload：时间、计划字段与完成组校验', function () {
  expectInvalid(function () { validateWorkoutPayload(null, NOW); }, '请求格式');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ planId: '' }), NOW); }, '计划标识');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ planName: 123 }), NOW); }, '计划名称');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ startedAt: '2026-01-01' }), NOW); }, '开始时间');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ startedAt: 1577836800000 - 1 }), NOW); }, '开始时间不合法');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ startedAt: NOW + 25 * 60 * 60 * 1000 }), NOW); }, '开始时间不合法');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ endedAt: NOW - 40 * 60 * 1000 }), NOW); }, '结束时间不能早于开始时间');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ endedAt: NOW + 6 * 60 * 1000 }), NOW); }, '结束时间不合法');
  expectInvalid(function () {
    validateWorkoutPayload(samplePayload({
      exercises: [{ name: '卧推', sets: [{ kg: 40, reps: 10, done: false }] }]
    }), NOW);
  }, '至少完成一组');
  expectInvalid(function () { validateWorkoutPayload(samplePayload({ exercises: [] }), NOW); }, '至少完成一组');
});

test('validateProfilePatch：合法字段、器械去重与当前计划空值', function () {
  assert.deepEqual(validateProfilePatch({ goal: '减脂' }), { goal: '减脂' });
  assert.deepEqual(validateProfilePatch({ gear: ['哑铃', '自重', '哑铃'] }), { gear: ['哑铃', '自重'] });
  assert.deepEqual(validateProfilePatch({ restSec: 120 }), { restSec: 120 });
  assert.deepEqual(validateProfilePatch({ currentPlanId: ' p2 ' }), { currentPlanId: 'p2' });
  assert.deepEqual(validateProfilePatch({ currentPlanId: '' }), { currentPlanId: null });
  assert.deepEqual(validateProfilePatch({ currentPlanId: null }), { currentPlanId: null });
  assert.deepEqual(validateProfilePatch({ onboarded: true }), { onboarded: true });
});

test('validateProfilePatch：非法值全部拒绝', function () {
  expectInvalid(function () { validateProfilePatch(null); }, '请求格式');
  expectInvalid(function () { validateProfilePatch({}); }, '没有可更新内容');
  expectInvalid(function () { validateProfilePatch({ goal: '增高' }); }, '训练目标');
  expectInvalid(function () { validateProfilePatch({ gear: [] }); }, '器械条件');
  expectInvalid(function () { validateProfilePatch({ gear: '哑铃' }); }, '器械条件');
  expectInvalid(function () { validateProfilePatch({ gear: ['哑铃', '杠铃'] }); }, '器械条件');
  expectInvalid(function () { validateProfilePatch({ restSec: 45 }); }, '休息时长');
  expectInvalid(function () { validateProfilePatch({ restSec: '90' }); }, '休息时长');
  expectInvalid(function () { validateProfilePatch({ currentPlanId: 123 }); }, '计划标识');
  expectInvalid(function () { validateProfilePatch({ currentPlanId: 'p'.repeat(33) }); }, '计划标识');
  expectInvalid(function () { validateProfilePatch({ onboarded: 'yes' }); }, '引导状态');
});
