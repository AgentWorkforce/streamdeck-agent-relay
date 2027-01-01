// Fills the .sdPlugin folder: our code, the Relay SDK and the focus helper.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const plugin = path.join(root, 'com.agentrelay.sessions.sdPlugin');
const bin = path.join(plugin, 'bin');
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });

fs.rmSync(bin, { recursive: true, force: true });
fs.mkdirSync(bin);
for (const name of fs.readdirSync(path.join(root, 'src'))) {
  if (name.endsWith('.js')) fs.copyFileSync(path.join(root, 'src', name), path.join(bin, name));
}
fs.cpSync(path.join(root, 'src/logos'), path.join(bin, 'logos'), { recursive: true });

// As its own package, not bundled: it downloads the Relay release its own package.json names.
const sdk = 'node_modules/@agent-relay/core-bridge';
fs.rmSync(path.join(plugin, 'node_modules'), { recursive: true, force: true });
fs.cpSync(path.join(root, sdk), path.join(plugin, sdk), {
  recursive: true,
  filter: (file) => !/\.(map|d\.ts|md)$/.test(file),
});
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(plugin, 'LICENSE'));
fs.writeFileSync(path.join(plugin, 'package.json'), '{ "private": true, "type": "module" }\n');

const source = path.join(root, 'src/focus-terminal.swift');
const helper = path.join(bin, 'focus-terminal');
const parts = ['arm64', 'x86_64'].map((arch) => {
  run('/usr/bin/swiftc', ['-O', '-target', `${arch}-apple-macos13`, source, '-o', `${helper}-${arch}`]);
  return `${helper}-${arch}`;
});
run('/usr/bin/lipo', ['-create', ...parts, '-output', helper]);
for (const part of parts) fs.rmSync(part);
