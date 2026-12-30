'use strict';

const { initCloud } = require('./utils/cloud');

App({
  onLaunch: function () {
    initCloud();
  }
});
