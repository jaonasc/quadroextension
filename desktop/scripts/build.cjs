'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const prepared = spawnSync(process.execPath, [path.join(__dirname, 'prepare-engine.cjs')], { cwd: root, stdio: 'inherit' });
if (prepared.status !== 0) process.exit(prepared.status ?? 1);
for (const file of ['app/index.html', 'engine/manifest.json']) {
  if (!fs.existsSync(path.join(root, file))) throw new Error(`Arquivo obrigatório ausente: ${file}. Prepare a interface e o snapshot do motor antes do build.`);
}
const cli = require.resolve('electron-builder/cli.js');
const result = spawnSync(process.execPath, [cli, '--win', 'portable', '--x64', '--publish', 'never'], {
  cwd: root, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
});
process.exit(result.status ?? 1);
