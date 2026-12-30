'use strict';

// 挑战只读配置默认内容。
// 云数据库 `challenges` / `challengeDays` 中存在配置时以数据库为准；为空时回退到这里，
// 保证新环境在未导入种子数据时也能跑通。种子 JSON 见 database/seeds/。

const CHALLENGE = {
  _id: 'c_7day_newbie',
  title: '7天·动起来',
  slogan: '每天动一点，七天点亮运动新习惯',
  days: 7,
  makeupLimit: 3,
  safety: '量力而行，如有不适请立即停止。'
};

const CHALLENGE_DAYS = [
  {
    _id: 'c_7day_newbie_d1',
    challengeId: 'c_7day_newbie',
    dayIndex: 1,
    title: '唤醒身体',
    focus: '全身激活',
    durationMin: 8,
    tip: '第一天的目标是动起来，动作放慢，先找到呼吸和节奏。',
    exercises: [
      { name: '开合跳', sets: 3, reps: '30 秒', tip: '落地轻一点，膝盖微屈缓冲。' },
      { name: '徒手深蹲', sets: 3, reps: '10 次', tip: '膝盖朝脚尖方向，背部保持挺直。' },
      { name: '原地高抬腿', sets: 2, reps: '20 秒', tip: '抬到大腿接近水平即可，不用求快。' },
      { name: '肩颈放松', sets: 2, reps: '30 秒', tip: '缓慢绕肩，不要用力甩动。' }
    ]
  },
  {
    _id: 'c_7day_newbie_d2',
    challengeId: 'c_7day_newbie',
    dayIndex: 2,
    title: '下肢启动',
    focus: '腿臀激活',
    durationMin: 10,
    tip: '下肢是日常活动的基础，今天重点感受臀部和大腿发力。',
    exercises: [
      { name: '徒手深蹲', sets: 3, reps: '12 次', tip: '下蹲到大腿接近水平，起身时呼气。' },
      { name: '臀桥', sets: 3, reps: '12 次', tip: '顶峰停顿 1 秒，用臀部发力而不是腰部。' },
      { name: '弓步蹲', sets: 3, reps: '8 次/侧', tip: '前后脚站稳，下蹲时前膝不内扣。' },
      { name: '靠墙静蹲', sets: 2, reps: '20 秒', tip: '背贴墙，大腿与地面接近平行。' }
    ]
  },
  {
    _id: 'c_7day_newbie_d3',
    challengeId: 'c_7day_newbie',
    dayIndex: 3,
    title: '核心唤醒',
    focus: '腹部与核心',
    durationMin: 9,
    tip: '核心训练全程收紧肚子，腰部不适就停下来休息。',
    exercises: [
      { name: '平板支撑', sets: 3, reps: '20 秒', tip: '身体成一条直线，不要塌腰或撅臀。' },
      { name: '仰卧卷腹', sets: 3, reps: '10 次', tip: '下背贴地，用腹部带动肩膀离地。' },
      { name: '臀桥', sets: 2, reps: '10 次', tip: '动作缓慢，避免腰部代偿。' },
      { name: '跪姿俯卧撑', sets: 2, reps: '6 次', tip: '膝盖着地，身体从头到膝保持直线。' }
    ]
  },
  {
    _id: 'c_7day_newbie_d4',
    challengeId: 'c_7day_newbie',
    dayIndex: 4,
    title: '轻量恢复',
    focus: '拉伸放松',
    durationMin: 8,
    tip: '练到第四天，给身体一点恢复时间，拉伸时保持自然呼吸。',
    exercises: [
      { name: '猫牛式', sets: 2, reps: '8 次', tip: '跟着呼吸缓慢弓背、塌腰。' },
      { name: '站姿体前屈', sets: 2, reps: '20 秒', tip: '膝盖微屈，慢慢向下够，不要弹震。' },
      { name: '大腿前侧拉伸', sets: 2, reps: '20 秒/侧', tip: '扶墙站稳，膝盖朝下。' },
      { name: '深呼吸放松', sets: 2, reps: '30 秒', tip: '吸气 4 秒、呼气 6 秒，放松肩颈。' }
    ]
  },
  {
    _id: 'c_7day_newbie_d5',
    challengeId: 'c_7day_newbie',
    dayIndex: 5,
    title: '上肢激活',
    focus: '胸肩背',
    durationMin: 10,
    tip: '上肢动作宁慢勿快，肩膀保持放松下沉。',
    exercises: [
      { name: '跪姿俯卧撑', sets: 3, reps: '8 次', tip: '手肘贴近身体，胸口接近地面。' },
      { name: '墙壁俯卧撑', sets: 3, reps: '10 次', tip: '身体保持直线，靠墙推起。' },
      { name: '超人式', sets: 3, reps: '10 次', tip: '俯卧同时抬起手臂和腿，不要过度仰头。' },
      { name: '肩部环绕', sets: 2, reps: '15 次', tip: '小幅度画圈，避免耸肩。' }
    ]
  },
  {
    _id: 'c_7day_newbie_d6',
    challengeId: 'c_7day_newbie',
    dayIndex: 6,
    title: '全身循环',
    focus: '轻量有氧',
    durationMin: 12,
    tip: '今天把几个基础动作串起来，组间休息 30–60 秒。',
    exercises: [
      { name: '开合跳', sets: 3, reps: '30 秒', tip: '保持均匀呼吸，脚下轻落。' },
      { name: '原地小跑', sets: 3, reps: '30 秒', tip: '前脚掌着地，手臂自然摆动。' },
      { name: '徒手深蹲', sets: 3, reps: '10 次', tip: '动作稳定比数量更重要。' },
      { name: '平板支撑', sets: 2, reps: '20 秒', tip: '收紧核心，不塌腰。' }
    ]
  },
  {
    _id: 'c_7day_newbie_d7',
    challengeId: 'c_7day_newbie',
    dayIndex: 7,
    title: '点亮挑战',
    focus: '综合巩固',
    durationMin: 12,
    tip: '最后一天，把前六天的动作做一遍，给自己一个完整的收尾。',
    exercises: [
      { name: '开合跳', sets: 3, reps: '30 秒', tip: '热身启动，节奏放稳。' },
      { name: '徒手深蹲', sets: 3, reps: '12 次', tip: '下蹲控制，起身呼气。' },
      { name: '跪姿俯卧撑', sets: 2, reps: '8 次', tip: '身体保持直线，手肘贴身。' },
      { name: '平板支撑', sets: 2, reps: '25 秒', tip: '保持呼吸，不要憋气。' },
      { name: '站姿拉伸', sets: 2, reps: '20 秒', tip: '放松全身，缓慢呼吸。' }
    ]
  }
];

module.exports = {
  CHALLENGE: CHALLENGE,
  CHALLENGE_DAYS: CHALLENGE_DAYS
};
