'use strict';

const STORAGE_KEY = 'training_draft_v1';

function getDraft() {
  try {
    const draft = wx.getStorageSync(STORAGE_KEY);
    return draft && draft.clientId && draft.planId ? draft : null;
  } catch (e) {
    return null;
  }
}

function saveDraft(draft) {
  try {
    wx.setStorageSync(STORAGE_KEY, draft);
    return true;
  } catch (e) {
    return false;
  }
}

function clearDraft() {
  try {
    wx.removeStorageSync(STORAGE_KEY);
    return true;
  } catch (e) {
    return false;
  }
}

function newClientId() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// 按目标提示的组数生成初始组（解析失败默认 3 组，限制 1–10 组）
function parseTargetSets(target) {
  const m = /^\s*(\d+)\s*组/.exec(target || '');
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 10) return n;
  }
  return 3;
}

function createDraft(plan) {
  return {
    clientId: newClientId(),
    planId: plan.id,
    planName: plan.name,
    startedAt: Date.now(),
    exercises: plan.exercises.map(function (ex) {
      const count = parseTargetSets(ex.target);
      const bodyweight = ex.bodyweight === true;
      const sets = [];
      for (let i = 0; i < count; i += 1) {
        // 自重动作重量默认填 0（仍可修改），其余动作留空
        sets.push({ kg: bodyweight ? '0' : '', reps: '', done: false });
      }
      return {
        name: ex.name,
        target: ex.target || '',
        tip: ex.tip || '',
        bodyweight: bodyweight,
        sets: sets
      };
    })
  };
}

module.exports = {
  getDraft: getDraft,
  saveDraft: saveDraft,
  clearDraft: clearDraft,
  newClientId: newClientId,
  parseTargetSets: parseTargetSets,
  createDraft: createDraft
};
