'use strict';

Component({
  options: {
    addGlobalClass: true
  },
  properties: {
    show: { type: Boolean, value: false },
    title: { type: String, value: '' },
    options: { type: Array, value: [] },
    multi: { type: Boolean, value: false },
    confirmText: { type: String, value: '确定' }
  },
  data: {
    list: []
  },
  observers: {
    'show, options': function (show, options) {
      if (!show) return;
      const list = (options || []).map(function (item) {
        return { value: item.value, label: item.label, checked: !!item.checked };
      });
      this.setData({ list: list });
    }
  },
  methods: {
    onPick: function (e) {
      const idx = Number(e.currentTarget.dataset.index);
      const list = this.data.list.slice();
      if (this.data.multi) {
        list[idx] = Object.assign({}, list[idx], { checked: !list[idx].checked });
        this.setData({ list: list });
        return;
      }
      const next = list.map(function (item, i) {
        return Object.assign({}, item, { checked: i === idx });
      });
      this.setData({ list: next });
      this.triggerEvent('confirm', { values: [next[idx].value] });
    },
    onConfirm: function () {
      const values = [];
      this.data.list.forEach(function (item) {
        if (item.checked) values.push(item.value);
      });
      this.triggerEvent('confirm', { values: values });
    },
    onCancel: function () {
      this.triggerEvent('cancel');
    },
    noop: function () {}
  }
});
