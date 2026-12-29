'use strict';

Component({
  options: {
    addGlobalClass: true
  },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    body: { type: String, value: '' },
    okText: { type: String, value: '确定' },
    cancelText: { type: String, value: '取消' },
    danger: { type: Boolean, value: true },
    requireInput: { type: Boolean, value: false },
    inputToken: { type: String, value: '' },
    inputPlaceholder: { type: String, value: '' }
  },
  data: {
    typed: '',
    canConfirm: true
  },
  observers: {
    'show, requireInput, inputToken, typed': function (show, requireInput, inputToken, typed) {
      const canConfirm = !requireInput || typed === inputToken;
      if (this.data.canConfirm !== canConfirm) {
        this.setData({ canConfirm: canConfirm });
      }
    },
    show: function (show) {
      if (show) {
        this.setData({ typed: '' });
      }
    }
  },
  methods: {
    onInput: function (e) {
      this.setData({ typed: e.detail.value });
    },
    onConfirm: function () {
      if (!this.data.canConfirm) return;
      this.triggerEvent('confirm');
    },
    onCancel: function () {
      this.triggerEvent('cancel');
    },
    noop: function () {}
  }
});
