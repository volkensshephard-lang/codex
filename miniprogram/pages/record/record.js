'use strict';

const api = require('../../utils/api');
const format = require('../../utils/format');
const statsUtil = require('../../utils/stats');
const draftUtil = require('../../utils/draft');
const plans = require('../../utils/plans');
const tabbar = require('../../utils/tabbar');

const MAX_SETS_PER_EXERCISE = 30;
const DEFAULT_REST_SEC = 90;

Page({
  data: {
    status: 'empty',
    planName: '',
    dateText: '',
    elapsedText: '00:00',
    showRestoreBar: false,
    exercises: [],
    doneSets: 0,
    volumeText: '0',
    saving: false,
    saveError: false,
    restShow: false,
    restExerciseIndex: -1,
    restText: '1:30',
    restSec: DEFAULT_REST_SEC,
    showEndConfirm: false,
    showAbandonConfirm: false,
    deleteExercise: { show: false, index: -1, body: '' },
    sheet: { show: false, name: '', tip: '' }
  },

  onShow: function () {
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.record);

    const app = getApp();
    const globalData = (app && app.globalData) || {};
    const fresh = !!globalData.freshDraft;
    const fromBackground = !!globalData.backgroundResume;
    globalData.freshDraft = false;
    globalData.backgroundResume = false;

    const draft = draftUtil.getDraft();
    if (!draft) {
      this.draft = null;
      this.restEndAt = 0;
      this.stopTimers();
      this.setData({
        status: 'empty',
        showRestoreBar: false,
        exercises: [],
        doneSets: 0,
        volumeText: '0',
        saving: false,
        saveError: false,
        restShow: false,
        restExerciseIndex: -1
      });
      tabbar.syncTabBar(this, tabbar.TAB_INDEX.record);
      return;
    }

    const sameDraft = this.data.status === 'ready' && this.draft && this.draft.clientId === draft.clientId;
    if (!sameDraft) {
      // 新进入或草稿已更换：以本地草稿为准恢复界面
      this.draft = draft;
      this.restEndAt = 0;
      this.syncView();
      this.setData({
        status: 'ready',
        showRestoreBar: !fresh,
        saving: false,
        saveError: false,
        restShow: false,
        restExerciseIndex: -1
      });
    } else {
      // 同一份草稿：切回本页时按规则决定恢复条；从后台回前台则保持原状态
      if (!fromBackground) this.setData({ showRestoreBar: !fresh });
    }

    this.startElapsedTimer();
    this.loadRestSec();
  },

  onHide: function () {
    this.stopTimers();
    if (this.draft) this.saveDraftNow();
  },

  onUnload: function () {
    this.stopTimers();
    if (this.draft) this.saveDraftNow();
  },

  // 读取个人设置中的默认休息时长；读取失败不影响本地记录（保持默认 90 秒）
  loadRestSec: function () {
    const that = this;
    api.getProfile().then(function (res) {
      if (!res || res.error) return;
      const profile = res.data && res.data.profile;
      const restSec = profile && profile.restSec;
      if (typeof restSec === 'number' && restSec > 0) {
        that.setData({ restSec: restSec });
      }
    });
  },

  buildViewExercises: function () {
    return this.draft.exercises.map(function (ex, ei) {
      const bodyweight = ex.bodyweight === true;
      let targetLine = ex.target ? '目标 ' + ex.target : '按自身情况安排组次';
      if (bodyweight) targetLine += ' · 自重动作重量填 0';
      return {
        key: 'e' + ei,
        ei: ei,
        name: ex.name,
        bodyweight: bodyweight,
        targetLine: targetLine,
        sets: ex.sets.map(function (s, si) {
          return {
            key: 's' + ei + '_' + si,
            si: si,
            label: '第' + (si + 1) + '组',
            kg: s.kg === null || s.kg === undefined ? '' : String(s.kg),
            reps: s.reps === null || s.reps === undefined ? '' : String(s.reps),
            done: !!s.done
          };
        })
      };
    });
  },

  syncView: function () {
    if (!this.draft) return;
    const summary = statsUtil.summarizeExercises(this.draft.exercises);
    this.setData({
      planName: this.draft.planName || '训练',
      dateText: format.formatDateCN(this.draft.startedAt),
      exercises: this.buildViewExercises(),
      doneSets: summary.doneSets,
      volumeText: format.formatNumber(summary.volume)
    });
    this.updateElapsed();
  },

  syncSummary: function () {
    if (!this.draft) return;
    const summary = statsUtil.summarizeExercises(this.draft.exercises);
    this.setData({
      doneSets: summary.doneSets,
      volumeText: format.formatNumber(summary.volume)
    });
  },

  scheduleSaveDraft: function () {
    const that = this;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(function () {
      that.saveTimer = null;
      if (that.draft) draftUtil.saveDraft(that.draft);
    }, 300);
  },

  saveDraftNow: function () {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.draft) draftUtil.saveDraft(this.draft);
  },

  startElapsedTimer: function () {
    const that = this;
    this.stopTimers();
    this.updateElapsed();
    this.tickTimer = setInterval(function () {
      that.onTick();
    }, 1000);
  },

  stopTimers: function () {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  },

  updateElapsed: function () {
    if (!this.draft) return;
    const seconds = Math.floor((Date.now() - this.draft.startedAt) / 1000);
    const text = format.formatClock(seconds);
    if (text !== this.data.elapsedText) {
      this.setData({ elapsedText: text });
    }
  },

  onTick: function () {
    this.updateElapsed();
    if (!this.restEndAt) return;
    const remain = Math.ceil((this.restEndAt - Date.now()) / 1000);
    if (remain <= 0) {
      const wasShown = this.data.restShow;
      this.restEndAt = 0;
      this.setData({ restShow: false, restExerciseIndex: -1 });
      if (wasShown) {
        wx.showToast({ title: '休息结束，可以开始下一组', icon: 'none' });
        if (typeof wx.vibrateShort === 'function') {
          try {
            wx.vibrateShort({ type: 'light' });
          } catch (e) {
            // 部分环境不支持震动，忽略
          }
        }
      }
      return;
    }
    if (this.data.restShow) {
      const text = format.formatRestClock(remain);
      if (text !== this.data.restText) {
        this.setData({ restText: text });
      }
    }
  },

  // 输入框只接受合法字符并限制长度；返回替换后的值（bindinput 返回值会写回输入框）
  sanitizeInput: function (field, raw) {
    let value = String(raw == null ? '' : raw);
    if (field === 'kg') {
      value = value.replace(/[^\d.]/g, '');
      const firstDot = value.indexOf('.');
      if (firstDot >= 0) {
        value = value.slice(0, firstDot + 1) + value.slice(firstDot + 1).replace(/\./g, '');
        value = value.slice(0, firstDot + 1) + value.slice(firstDot + 1, firstDot + 3);
      }
      const parts = value.split('.');
      parts[0] = parts[0].slice(0, 4);
      value = parts.length > 1 ? parts[0] + '.' + parts[1] : parts[0];
    } else {
      value = value.replace(/\D/g, '').slice(0, 3);
    }
    return value;
  },

  onSetInput: function (e) {
    const ei = Number(e.currentTarget.dataset.ei);
    const si = Number(e.currentTarget.dataset.si);
    const field = e.currentTarget.dataset.field;
    if (!this.draft || !this.draft.exercises[ei] || !this.draft.exercises[ei].sets[si]) return '';
    if (field !== 'kg' && field !== 'reps') return '';
    const value = this.sanitizeInput(field, e.detail.value);
    this.draft.exercises[ei].sets[si][field] = value;
    this.syncSummary();
    this.scheduleSaveDraft();
    return value;
  },

  onToggleDone: function (e) {
    const ei = Number(e.currentTarget.dataset.ei);
    const si = Number(e.currentTarget.dataset.si);
    const ex = this.draft && this.draft.exercises[ei];
    const set = ex && ex.sets[si];
    if (!set) return;

    if (set.done) {
      set.done = false;
      this.syncView();
      this.saveDraftNow();
      return;
    }

    const kgText = set.kg === null || set.kg === undefined ? '' : String(set.kg);
    const repsText = set.reps === null || set.reps === undefined ? '' : String(set.reps);
    if (kgText === '') {
      wx.showToast({ title: '请先填写重量（自重填 0）', icon: 'none' });
      return;
    }
    const kg = Number(kgText);
    if (!Number.isFinite(kg) || kg < 0 || kg > 2000) {
      wx.showToast({ title: '重量应在 0–2000 kg 之间', icon: 'none' });
      return;
    }
    if (repsText === '' || !/^\d+$/.test(repsText)) {
      wx.showToast({ title: '请先填写次数', icon: 'none' });
      return;
    }
    const reps = parseInt(repsText, 10);
    if (reps < 1 || reps > 500) {
      wx.showToast({ title: '次数应为 1–500 的整数', icon: 'none' });
      return;
    }

    set.kg = String(Math.round(kg * 100) / 100);
    set.reps = String(reps);
    set.done = true;
    this.syncView();
    this.saveDraftNow();
    this.startRest(ei);
  },

  startRest: function (ei) {
    const restSec = this.data.restSec || DEFAULT_REST_SEC;
    if (!restSec || restSec <= 0) return;
    this.restEndAt = Date.now() + restSec * 1000;
    this.setData({
      restShow: true,
      restExerciseIndex: ei,
      restText: format.formatRestClock(restSec)
    });
  },

  stopRest: function () {
    this.restEndAt = 0;
    this.setData({ restShow: false, restExerciseIndex: -1 });
  },

  onSkipRest: function () {
    this.stopRest();
  },

  onAddSet: function (e) {
    const ei = Number(e.currentTarget.dataset.ei);
    const ex = this.draft && this.draft.exercises[ei];
    if (!ex) return;
    if (ex.sets.length >= MAX_SETS_PER_EXERCISE) {
      wx.showToast({ title: '每个动作最多 ' + MAX_SETS_PER_EXERCISE + ' 组', icon: 'none' });
      return;
    }
    ex.sets.push({ kg: '', reps: '', done: false });
    this.syncView();
    this.saveDraftNow();
  },

  onAskDeleteExercise: function (e) {
    const ei = Number(e.currentTarget.dataset.ei);
    const ex = this.draft && this.draft.exercises[ei];
    if (!ex) return;
    this.setData({
      deleteExercise: {
        show: true,
        index: ei,
        body: '删除「' + ex.name + '」？该动作已记录的组数将一并删除，此操作不可恢复。'
      }
    });
  },

  onCancelDeleteExercise: function () {
    this.setData({ 'deleteExercise.show': false });
  },

  onConfirmDeleteExercise: function () {
    const idx = this.data.deleteExercise.index;
    if (!this.draft || !this.draft.exercises[idx]) {
      this.setData({ 'deleteExercise.show': false });
      return;
    }
    this.draft.exercises.splice(idx, 1);
    this.setData({ deleteExercise: { show: false, index: -1, body: '' } });

    if (this.data.restShow) {
      if (this.data.restExerciseIndex === idx) {
        this.stopRest();
      } else if (this.data.restExerciseIndex > idx) {
        this.setData({ restExerciseIndex: this.data.restExerciseIndex - 1 });
      }
    }

    if (this.draft.exercises.length === 0) {
      // 动作全部删除后没有可保存的内容，直接清空草稿回到空状态
      draftUtil.clearDraft();
      this.draft = null;
      this.restEndAt = 0;
      this.stopTimers();
      this.setData({
        status: 'empty',
        showRestoreBar: false,
        exercises: [],
        doneSets: 0,
        volumeText: '0',
        saving: false,
        saveError: false,
        restShow: false,
        restExerciseIndex: -1
      });
      tabbar.syncTabBar(this, tabbar.TAB_INDEX.record);
      wx.showToast({ title: '动作已全部删除，草稿已清空', icon: 'none' });
      return;
    }

    this.syncView();
    this.saveDraftNow();
  },

  onShowTip: function (e) {
    const ei = Number(e.currentTarget.dataset.ei);
    const ex = this.draft && this.draft.exercises[ei];
    if (!ex) return;
    let tip = ex.tip || '';
    if (!tip) {
      const plan = plans.findPlan(this.draft.planId);
      if (plan) {
        for (let i = 0; i < plan.exercises.length; i += 1) {
          if (plan.exercises[i].name === ex.name) {
            tip = plan.exercises[i].tip || '';
            break;
          }
        }
      }
    }
    if (!tip) tip = '动作放慢，保持呼吸，量力而行。';
    this.setData({ sheet: { show: true, name: ex.name, tip: tip } });
  },

  onCloseSheet: function () {
    this.setData({ 'sheet.show': false });
  },

  onAskEnd: function () {
    this.setData({ showEndConfirm: true });
  },

  onCancelEnd: function () {
    this.setData({ showEndConfirm: false });
  },

  onConfirmEnd: function () {
    this.setData({ showEndConfirm: false });
    this.saveDraftNow();
    this.stopTimers();
    wx.switchTab({ url: '/pages/home/home' });
  },

  onAskAbandon: function () {
    this.setData({ showAbandonConfirm: true });
  },

  onCancelAbandon: function () {
    this.setData({ showAbandonConfirm: false });
  },

  onConfirmAbandon: function () {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    draftUtil.clearDraft();
    this.draft = null;
    this.restEndAt = 0;
    this.stopTimers();
    this.setData({
      showAbandonConfirm: false,
      showRestoreBar: false,
      status: 'empty',
      exercises: [],
      doneSets: 0,
      volumeText: '0',
      saving: false,
      saveError: false,
      restShow: false,
      restExerciseIndex: -1
    });
    tabbar.syncTabBar(this, tabbar.TAB_INDEX.record);
    wx.showToast({ title: '已放弃本次训练', icon: 'none' });
  },

  validateBeforeSave: function () {
    if (!this.draft) return '没有可保存的训练';
    const summary = statsUtil.summarizeExercises(this.draft.exercises);
    if (summary.doneSets < 1) return '至少完成一组再保存';
    for (let i = 0; i < this.draft.exercises.length; i += 1) {
      const ex = this.draft.exercises[i];
      for (let j = 0; j < ex.sets.length; j += 1) {
        const s = ex.sets[j];
        if (!s.done) continue;
        const where = '「' + ex.name + '」第 ' + (j + 1) + ' 组：';
        const kgText = s.kg === null || s.kg === undefined ? '' : String(s.kg);
        const repsText = s.reps === null || s.reps === undefined ? '' : String(s.reps);
        if (kgText === '') return where + '请填写重量（自重填 0）';
        const kg = Number(kgText);
        if (!Number.isFinite(kg) || kg < 0 || kg > 2000) return where + '重量应在 0–2000 kg 之间';
        if (repsText === '' || !/^\d+$/.test(repsText)) return where + '请填写次数';
        const reps = parseInt(repsText, 10);
        if (reps < 1 || reps > 500) return where + '次数应为 1–500 的整数';
      }
    }
    return '';
  },

  buildPayload: function () {
    const exercises = this.draft.exercises.map(function (ex) {
      return {
        name: ex.name,
        target: ex.target || '',
        tip: ex.tip || '',
        sets: ex.sets.map(function (s) {
          const kgText = s.kg === null || s.kg === undefined ? '' : String(s.kg);
          const repsText = s.reps === null || s.reps === undefined ? '' : String(s.reps);
          return {
            kg: kgText === '' ? null : Number(kgText),
            reps: repsText === '' ? null : Number(repsText),
            done: !!s.done
          };
        })
      };
    });
    return {
      clientId: this.draft.clientId,
      planId: this.draft.planId,
      planName: this.draft.planName,
      startedAt: this.draft.startedAt,
      endedAt: Date.now(),
      exercises: exercises
    };
  },

  onSave: function () {
    if (this.data.saving) return;
    const msg = this.validateBeforeSave();
    if (msg) {
      wx.showToast({ title: msg, icon: 'none' });
      return;
    }
    this.doSave();
  },

  doSave: function () {
    const that = this;
    if (this.data.saving || !this.draft) return;
    this.setData({ saving: true, saveError: false });
    const payload = this.buildPayload();
    api.saveWorkout(payload).then(function (res) {
      // 保存期间草稿已被放弃或页面已重置：忽略本次结果
      if (!that.draft) return;
      if (!res || res.error) {
        that.setData({ saving: false, saveError: true });
        wx.showToast({ title: (res && res.error && res.error.message) || '保存失败，请重试', icon: 'none' });
        return;
      }
      // 成功：清草稿（含待写入的定时保存），停表后跳统计页
      if (that.saveTimer) {
        clearTimeout(that.saveTimer);
        that.saveTimer = null;
      }
      that.restEndAt = 0;
      that.stopTimers();
      draftUtil.clearDraft();
      that.draft = null;
      that.setData({
        saving: false,
        saveError: false,
        showRestoreBar: false,
        restShow: false,
        restExerciseIndex: -1
      });
      wx.showToast({ title: '已保存，统计已更新', icon: 'none', duration: 1500 });
      wx.switchTab({ url: '/pages/stats/stats' });
    });
  },

  onRetrySave: function () {
    this.doSave();
  },

  onGoHome: function () {
    wx.switchTab({ url: '/pages/home/home' });
  }
});
