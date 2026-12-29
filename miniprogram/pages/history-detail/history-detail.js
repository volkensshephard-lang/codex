'use strict';

const api = require('../../utils/api');
const format = require('../../utils/format');
const inputUtil = require('../../utils/input');

Page({
  data: {
    status: 'loading',
    errorMsg: '',
    workout: null,
    editing: false,
    editExercises: [],
    focusKey: '',
    saving: false,
    showDelete: false,
    deleteBody: ''
  },

  onLoad: function (options) {
    this.workoutId = (options && options.id) || '';
  },

  onShow: function () {
    if (!this.data.editing) this.load();
  },

  load: function () {
    const that = this;
    if (!this.workoutId) {
      this.setData({ status: 'missing' });
      return;
    }
    this.setData({ status: 'loading', errorMsg: '' });
    api.getWorkout(this.workoutId).then(function (res) {
      if (res.error) {
        if (res.error.code === 'NOT_FOUND') {
          that.setData({ status: 'missing' });
          return;
        }
        that.setData({ status: 'error', errorMsg: res.error.message || '加载失败，请重试' });
        return;
      }
      that.workout = res.data.workout;
      that.applyWorkout();
    });
  },

  applyWorkout: function () {
    const w = this.workout;
    const dateText = format.formatDateFull(w.startedAt);
    const volumeText = format.formatNumber(w.volume) + ' kg';
    const exercises = (w.exercises || []).map(function (ex, ei) {
      return {
        key: 'e' + ei,
        name: ex.name,
        target: ex.target || '',
        sets: (ex.sets || []).map(function (s, i) {
          const hasKg = s.kg !== null && s.kg !== undefined;
          const hasReps = s.reps !== null && s.reps !== undefined;
          return {
            idx: i,
            label: '第' + (i + 1) + '组',
            line: (hasKg ? s.kg + ' kg' : '—') + ' × ' + (hasReps ? s.reps + ' 次' : '—'),
            done: !!s.done
          };
        })
      };
    });
    this.setData({
      status: 'ready',
      workout: {
        id: w.id,
        dateText: dateText,
        planName: w.planName || '训练',
        metaText: w.doneSets + ' 组 · ' + format.formatDuration(w.durationMin),
        volumeText: volumeText,
        exercises: exercises
      },
      deleteBody: '将删除 ' + dateText + ' 的训练记录（' + volumeText + '），删除后统计将同步更新，此操作不可恢复。'
    });
  },

  onStartEdit: function () {
    const w = this.workout;
    this.editModel = (w.exercises || []).map(function (ex) {
      return {
        name: ex.name,
        target: ex.target || '',
        tip: ex.tip || '',
        sets: (ex.sets || []).map(function (s) {
          return {
            kg: s.kg === null || s.kg === undefined ? '' : String(s.kg),
            reps: s.reps === null || s.reps === undefined ? '' : String(s.reps),
            done: !!s.done
          };
        })
      };
    });
    const view = this.editModel.map(function (ex, ei) {
      return {
        key: 'e' + ei,
        name: ex.name,
        sets: ex.sets.map(function (s, si) {
          return {
            key: 's' + ei + '_' + si,
            ei: ei,
            si: si,
            label: '第' + (si + 1) + '组',
            kg: s.kg,
            reps: s.reps,
            done: s.done,
            kgKey: 'e' + ei + 's' + si + 'kg',
            repsKey: 'e' + ei + 's' + si + 'reps'
          };
        })
      };
    });
    this.setData({ editing: true, editExercises: view, focusKey: '' });
  },

  // 与记录页共用清洗规则：非法字符即时剔除，返回值写回输入框
  onEditInput: function (e) {
    const ei = Number(e.currentTarget.dataset.ei);
    const si = Number(e.currentTarget.dataset.si);
    const field = e.currentTarget.dataset.field;
    const ex = this.editModel && this.editModel[ei];
    if (!ex || !ex.sets[si]) return '';
    if (field !== 'kg' && field !== 'reps') return '';
    const value = inputUtil.sanitizeInput(field, e.detail.value);
    ex.sets[si][field] = value;
    const viewEx = this.data.editExercises[ei];
    if (viewEx && viewEx.sets[si]) viewEx.sets[si][field] = value;
    return value;
  },

  onEditFocus: function (e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.fkey) || '';
    if (key && key !== this.data.focusKey) this.setData({ focusKey: key });
  },

  onEditBlur: function () {
    if (this.data.focusKey) this.setData({ focusKey: '' });
  },

  onCancelEdit: function () {
    this.editModel = null;
    this.setData({ editing: false, editExercises: [], focusKey: '' });
  },

  onSaveEdit: function () {
    const that = this;
    if (this.data.saving || !this.editModel) return;
    this.setData({ saving: true });
    const payload = this.editModel.map(function (ex) {
      return {
        name: ex.name,
        target: ex.target,
        tip: ex.tip,
        sets: ex.sets.map(function (s) {
          const kg = s.kg === '' || s.kg === null || s.kg === undefined ? null : Number(s.kg);
          const reps = s.reps === '' || s.reps === null || s.reps === undefined ? null : Number(s.reps);
          return {
            kg: Number.isFinite(kg) ? kg : null,
            reps: Number.isFinite(reps) ? reps : null,
            done: !!s.done
          };
        })
      };
    });
    api.updateWorkout(this.workoutId, payload).then(function (res) {
      that.setData({ saving: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '保存失败，请重试', icon: 'none' });
        return;
      }
      that.workout = res.data.workout;
      that.editModel = null;
      that.setData({ editing: false, editExercises: [], focusKey: '' });
      that.applyWorkout();
      wx.showToast({ title: '已修改，统计已更新', icon: 'none' });
    });
  },

  onAskDelete: function () {
    this.setData({ showDelete: true });
  },

  onCancelDelete: function () {
    this.setData({ showDelete: false });
  },

  onConfirmDelete: function () {
    const that = this;
    api.deleteWorkout(this.workoutId).then(function (res) {
      that.setData({ showDelete: false });
      if (res.error) {
        wx.showToast({ title: res.error.message || '删除失败，请重试', icon: 'none' });
        return;
      }
      wx.showToast({ title: '已删除，统计已更新', icon: 'none' });
      setTimeout(function () {
        that.goBack();
      }, 400);
    });
  },

  goBack: function () {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
    } else {
      wx.switchTab({ url: '/pages/stats/stats' });
    }
  },

  onBack: function () {
    this.goBack();
  },

  onRetry: function () {
    this.load();
  }
});
