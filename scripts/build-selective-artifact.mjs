// deck.gl
// SPDX-License-Identifier: MIT
// Copyright (c) vis.gl contributors

import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const output = resolve(process.argv[2] || resolve(root, 'artifacts/selective-redraw'));
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
if (Number(process.versions.node.split('.')[0]) < 24) {
  throw new Error('Build with Node 24 or newer.');
}
execFileSync('yarn', ['build'], {cwd: root, stdio: 'inherit'});
mkdirSync(output, {recursive: true});
const bundle = readFileSync(resolve(root, 'modules/jupyter-widget/dist/index.js'));
if (!bundle.includes(Buffer.from('_selectiveRedraw'))) {
  throw new Error('Built bundle does not contain selective redraw source.');
}
const files = git('ls-files', '--cached', '--others', '--exclude-standard', 'modules', 'scripts', 'package.json', 'yarn.lock').split('\n').sort();
const sourceHash = createHash('sha256');
for (const file of files) {
  sourceHash.update(file + '\0');
  sourceHash.update(readFileSync(resolve(root, file)));
}
const name = 'deck-jupyter-9.4.2-selective.js';
writeFileSync(resolve(output, name), bundle);
copyFileSync(resolve(root, 'LICENSE'), resolve(output, 'LICENSE'));
const manifest = {
  upstreamVersion: '9.4.2',
  upstreamRevision: 'db4bbe3232f4e513c647b572fb4c209e27b6624f',
  sourceRevision: git('rev-parse', 'HEAD'),
  sourceDirty: Boolean(git('status', '--porcelain', '--untracked-files=normal')),
  sourceSha256: sourceHash.digest('hex'),
  lockfileSha256: sha256(readFileSync(resolve(root, 'yarn.lock'))),
  node: process.version,
  yarn: execFileSync('yarn', ['--version'], {encoding: 'utf8'}).trim(),
  bundle: {file: name, bytes: bundle.byteLength, sha256: sha256(bundle), sha384: createHash('sha384').update(bundle).digest('base64')},
  api: {_selectiveRedraw: true, _layerViewIds: 'Record<rootLayerId, viewId>'}
};
writeFileSync(resolve(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 2));
