'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REMOVE = [
  path.join('resources', 'default_app.asar')
];

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function removeWithRetry(target) {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      fs.rmSync(target, { force: true, recursive: true });
      return;
    } catch (error) {
      if (attempt === 9) throw error;
      await sleep(200);
    }
  }
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const removed = [];
  for (const rel of REMOVE) {
    const target = path.join(context.appOutDir, rel);
    if (!fs.existsSync(target)) continue;
    await removeWithRetry(target);
    removed.push(rel);
  }
  console.log('[afterPack] trim removed:', removed.length ? removed.join(', ') : 'none');
};
