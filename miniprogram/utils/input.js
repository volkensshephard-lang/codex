'use strict';

// 重量/次数输入清洗：只保留合法字符并限制长度。
// 返回值直接作为 input bindinput 的返回值写回输入框；记录页与历史详情编辑态共用同一套规则。
function sanitizeInput(field, raw) {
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
    return parts.length > 1 ? parts[0] + '.' + parts[1] : parts[0];
  }
  if (field === 'reps') {
    return value.replace(/\D/g, '').slice(0, 3);
  }
  return '';
}

module.exports = {
  sanitizeInput: sanitizeInput
};
