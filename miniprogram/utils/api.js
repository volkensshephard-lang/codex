'use strict';

const { call } = require('./cloud');

function getChallenge() {
  return call('getChallenge');
}

function getProgress() {
  return call('getProgress');
}

function joinChallenge() {
  return call('joinChallenge');
}

function checkin(payload) {
  return call('checkin', payload || {});
}

function makeup(dayIndex) {
  return call('makeup', { dayIndex: dayIndex });
}

function restartChallenge() {
  return call('restartChallenge');
}

function recordSubscribe(count) {
  return call('recordSubscribe', { count: count || 1 });
}

module.exports = {
  getChallenge: getChallenge,
  getProgress: getProgress,
  joinChallenge: joinChallenge,
  checkin: checkin,
  makeup: makeup,
  restartChallenge: restartChallenge,
  recordSubscribe: recordSubscribe
};
