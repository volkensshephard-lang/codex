'use strict';

// 第一版预设计划（一般健身安排，动作提示为一般健身提示，不构成医疗建议）
const GOALS = ['增肌', '减脂', '基础体能'];
const GEARS = ['健身房', '哑铃', '自重'];
const REST_OPTIONS = [60, 90, 120];

const PLANS = [
  {
    id: 'p1',
    goal: '增肌',
    name: '增肌入门 · 三分化',
    days: '每周 3 天',
    mins: '约 60 分钟',
    exercises: [
      { name: '杠铃深蹲', target: '4 组 × 8–12 次', tip: '双脚与肩同宽，核心收紧，臀部向后向下坐，膝盖方向与脚尖一致，量力而行。' },
      { name: '平板卧推', target: '4 组 × 8–12 次', tip: '肩胛收紧贴紧凳面，杠铃下放至胸部上方，推起时保持手腕中立。' },
      { name: '高位下拉', target: '3 组 × 10–15 次', tip: '挺胸沉肩，用背部发力把横杆拉向锁骨位置，避免身体大幅后仰借力。' },
      { name: '哑铃弯举', target: '3 组 × 12–15 次', tip: '大臂贴近身体，动作放慢，顶峰短暂停顿，不要甩动借力。' }
    ]
  },
  {
    id: 'p2',
    goal: '增肌',
    name: '增肌进阶 · 推拉腿',
    days: '每周 4 天',
    mins: '约 75 分钟',
    exercises: [
      { name: '硬拉', target: '4 组 × 6–10 次', tip: '杠铃贴近小腿，背部保持平直，髋部发力站起；新手建议先用轻重量熟悉动作。' },
      { name: '上斜哑铃卧推', target: '4 组 × 8–12 次', tip: '凳面约 30 度，哑铃下放至胸部两侧，推起时不要相互碰撞。' },
      { name: '坐姿划船', target: '3 组 × 10–12 次', tip: '挺胸收腹，把把手拉向腹部，感受肩胛向中间靠拢。' }
    ]
  },
  {
    id: 'p3',
    goal: '减脂',
    name: '减脂循环 · 全身',
    days: '每周 3 天',
    mins: '约 45 分钟',
    exercises: [
      { name: '高脚杯深蹲', target: '3 组 × 12–15 次', tip: '双手抱哑铃于胸前，下蹲时保持躯干直立，脚跟不要离地。' },
      { name: '俯卧撑', target: '3 组 × 力竭前 2 次', tip: '身体保持一条直线，手肘约 45 度；做不到标准式可先用跪姿。', bodyweight: true },
      { name: '壶铃摆动', target: '3 组 × 15 次', tip: '用髋部铰链发力，不是深蹲；重量从轻开始，先掌握节奏。' }
    ]
  },
  {
    id: 'p4',
    goal: '基础体能',
    name: '基础体能 · 自重入门',
    days: '每周 2 天',
    mins: '约 30 分钟',
    exercises: [
      { name: '徒手深蹲', target: '3 组 × 15 次', tip: '臀部向后坐，像坐椅子一样，膝盖不要内扣。', bodyweight: true },
      { name: '靠墙俯卧撑', target: '3 组 × 12 次', tip: '双手撑墙与肩同高，身体保持直线，缓慢屈肘靠近墙面。', bodyweight: true },
      { name: '平板支撑', target: '3 组 × 30 秒（次数填秒数）', tip: '肘部在肩正下方，收紧腹部和臀部，不要塌腰或撅臀；记录时「次数」一列填写实际支撑秒数。', bodyweight: true }
    ]
  }
];

function findPlan(id) {
  for (let i = 0; i < PLANS.length; i += 1) {
    if (PLANS[i].id === id) return PLANS[i];
  }
  return null;
}

function plansByGoal(goal) {
  return PLANS.filter(function (p) {
    return p.goal === goal;
  });
}

module.exports = {
  GOALS: GOALS,
  GEARS: GEARS,
  REST_OPTIONS: REST_OPTIONS,
  PLANS: PLANS,
  findPlan: findPlan,
  plansByGoal: plansByGoal
};
