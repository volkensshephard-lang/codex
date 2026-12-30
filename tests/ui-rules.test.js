'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

test('Issue #4 页面范围：app.json 为 4 个页面且不配置 tabBar', function () {
  const app = JSON.parse(read('miniprogram/app.json'));
  assert.deepEqual(app.pages, [
    'pages/home/home',
    'pages/training/training',
    'pages/progress/progress',
    'pages/complete/complete'
  ]);
  assert.equal(app.tabBar, undefined);
  assert.equal(app.window.navigationBarBackgroundColor, '#FFFFFF');
  assert.equal(app.window.navigationBarTextStyle, 'black');
});

test('视觉令牌：暖橙 #FF6B35 + 活力蓝 #0055FF + 白底 #FFFFFF', function () {
  const wxss = read('miniprogram/app.wxss');
  assert.ok(wxss.indexOf('#FF6B35') >= 0);
  assert.ok(wxss.indexOf('#0055FF') >= 0);
  assert.ok(wxss.indexOf('#FFFFFF') >= 0);
  // 主按钮用暖橙、连续指标用活力蓝
  assert.match(wxss, /\.btn-primary\s*\{[^}]*background-color:\s*#FF6B35/);
  assert.match(wxss, /\.metric-num-blue\s*\{[^}]*color:\s*#0055FF/);
});

test('文案：「7天·动起来」与 slogan 每天动一点，七天点亮运动新习惯', function () {
  const content = read('cloudfunctions/challengeService/lib/content.js');
  assert.ok(content.indexOf("title: '7天·动起来'") >= 0);
  assert.ok(content.indexOf("slogan: '每天动一点，七天点亮运动新习惯'") >= 0);
  assert.ok(read('miniprogram/pages/home/home.wxml').indexOf('{{challenge.title}}') >= 0);
  assert.ok(read('miniprogram/pages/home/home.wxml').indexOf('{{challenge.slogan}}') >= 0);
  assert.ok(read('miniprogram/pages/complete/complete.wxml').indexOf('{{slogan}}') >= 0);
});

test('按钮文案 6–8 字：四页所有主按钮 / 次按钮文案均在范围内', function () {
  const expected = {
    'miniprogram/pages/home/home.wxml': ['立即重试加载', '开启每日提醒', '查看挑战进度'],
    'miniprogram/pages/home/home.js': ['立即加入挑战', '开始今日训练', '查看今日训练', '查看挑战结果'],
    'miniprogram/pages/home/home.wxml#dynamic': ['正在请求授权'],
    'miniprogram/pages/training/training.wxml': ['立即重试加载', '返回挑战首页', '完成今日打卡', '正在提交打卡', '正在提交补卡'],
    'miniprogram/pages/training/training.js': ['补卡次数已用完', '确认提交补卡'],
    'miniprogram/pages/progress/progress.wxml': ['立即重试加载', '返回挑战首页'],
    'miniprogram/pages/progress/progress.js': ['查看挑战结果', '查看当天训练'],
    'miniprogram/pages/complete/complete.wxml': ['立即重试加载', '重新开始挑战', '返回挑战首页'],
    'miniprogram/pages/complete/complete.wxml#dynamic': ['正在重新开始']
  };
  Object.keys(expected).forEach(function (key) {
    const file = key.replace('#dynamic', '');
    const text = read(file);
    expected[key].forEach(function (label) {
      assert.ok(label.length >= 6 && label.length <= 8, '按钮文案「' + label + '」应为 6–8 字，实际 ' + label.length);
      assert.ok(text.indexOf(label) >= 0, file + ' 缺少按钮文案「' + label + '」');
    });
  });
  // 动态拼接的「正在提交打卡 / 正在提交补卡」等也在 6–8 字范围
  ['正在提交打卡', '正在提交补卡', '正在请求授权', '正在重新开始', '补卡次数已用完'].forEach(function (label) {
    assert.ok(label.length >= 6 && label.length <= 8);
  });
});

test('提醒配置：定时触发器每日 18:00 与 21:00，模板 ID 走环境变量', function () {
  const cfg = JSON.parse(read('cloudfunctions/reminderService/config.json'));
  assert.equal(cfg.triggers.length, 1);
  assert.equal(cfg.triggers[0].type, 'timer');
  assert.equal(cfg.triggers[0].config, '0 0 18,21 * * * *');
  const index = read('cloudfunctions/reminderService/index.js');
  assert.ok(index.indexOf('process.env.SUBSCRIBE_TEMPLATE_ID') >= 0);
  const service = read('cloudfunctions/reminderService/service.js');
  assert.ok(service.indexOf("hour === PREVIEW_HOUR") >= 0);
  assert.ok(service.indexOf('URGE_HOUR') >= 0);
});

test('数据口径：四个集合、客户端直写拒绝、补卡上限与双指标字段拆分', function () {
  const db = JSON.parse(read('database/collections.json'));
  const byName = {};
  db.collections.forEach(function (c) { byName[c.name] = c; });
  assert.deepEqual(Object.keys(byName).sort(), ['challengeDays', 'challenges', 'userProgress', 'workoutLogs']);
  assert.equal(byName.challenges.securityRule.write, false);
  assert.equal(byName.challengeDays.securityRule.write, false);
  assert.equal(byName.userProgress.securityRule.read, false);
  assert.equal(byName.userProgress.securityRule.write, false);
  assert.equal(byName.workoutLogs.securityRule.read, false);
  assert.equal(byName.workoutLogs.securityRule.write, false);
  const userFields = JSON.stringify(byName.userProgress.fields);
  assert.ok(userFields.indexOf('checkinDates') >= 0);
  assert.ok(userFields.indexOf('makeupDates') >= 0);
  const logFields = JSON.stringify(byName.workoutLogs.fields);
  assert.ok(logFields.indexOf('isMakeup') >= 0);
  assert.ok(logFields.indexOf('dayIndex') >= 0);
});

test('种子数据：1 个挑战 + 7 天内容，动作字段齐全', function () {
  const challenges = JSON.parse(read('database/seeds/challenges.json'));
  const days = JSON.parse(read('database/seeds/challengeDays.json'));
  assert.equal(challenges.length, 1);
  assert.equal(challenges[0]._id, 'c_7day_newbie');
  assert.equal(challenges[0].title, '7天·动起来');
  assert.equal(challenges[0].days, 7);
  assert.equal(challenges[0].makeupLimit, 3);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map(function (d) { return d.dayIndex; }), [1, 2, 3, 4, 5, 6, 7]);
  days.forEach(function (d) {
    assert.equal(d.challengeId, 'c_7day_newbie');
    assert.ok(d.title && d.focus && d.tip);
    assert.ok(Number.isInteger(d.durationMin) && d.durationMin > 0);
    assert.ok(Array.isArray(d.exercises) && d.exercises.length >= 3);
    d.exercises.forEach(function (ex) {
      assert.ok(ex.name && Number.isInteger(ex.sets) && ex.reps && ex.tip);
    });
  });
});
