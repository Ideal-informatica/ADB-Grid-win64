'use strict';
const path = require('path');
const { app } = require('electron');

const base = app.isPackaged
  ? path.join(process.resourcesPath, 'resources', 'scrcpy')
  : path.join(__dirname, '..', 'resources', 'scrcpy');
const exe = (n) => path.join(base, n + (process.platform === 'win32' ? '.exe' : ''));

module.exports = {
  ADB: exe('adb'),
  SCRCPY: exe('scrcpy'),
  SERVER: path.join(base, 'scrcpy-server'),
  SERVER_VERSION: '5.0.1', // precisa ser idêntica à versão do scrcpy-server
};
