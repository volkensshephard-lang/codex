'use strict';

const SAFETY_TEXT = '如出现疼痛、头晕等不适，请立即停止；本说明为一般健身提示，不构成医疗建议。';

Component({
  options: {
    addGlobalClass: true
  },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    body: { type: String, value: '' },
    safety: { type: Boolean, value: false },
    confirmText: { type: String, value: '知道了' }
  },
  data: {
    safetyText: SAFETY_TEXT
  },
  methods: {
    onClose: function () {
      this.triggerEvent('close');
    },
    onMask: function () {
      this.triggerEvent('close');
    },
    noop: function () {}
  }
});
