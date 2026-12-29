'use strict';

const { call } = require('./cloud');

function getProfile() {
  return call('getProfile');
}

function updateProfile(patch) {
  return call('updateProfile', patch);
}

function listWorkouts() {
  return call('listWorkouts');
}

function getWorkout(id) {
  return call('getWorkout', { id: id });
}

function saveWorkout(payload) {
  return call('saveWorkout', payload);
}

function updateWorkout(id, exercises) {
  return call('updateWorkout', { id: id, exercises: exercises });
}

function deleteWorkout(id) {
  return call('deleteWorkout', { id: id });
}

function deleteAllWorkouts() {
  return call('deleteAllWorkouts');
}

module.exports = {
  getProfile: getProfile,
  updateProfile: updateProfile,
  listWorkouts: listWorkouts,
  getWorkout: getWorkout,
  saveWorkout: saveWorkout,
  updateWorkout: updateWorkout,
  deleteWorkout: deleteWorkout,
  deleteAllWorkouts: deleteAllWorkouts
};
