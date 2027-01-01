// Makes the file people install, dist/com.agentrelay.sessions.streamDeckPlugin.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const plugin = 'com.agentrelay.sessions.sdPlugin';
const file = 'dist/com.agentrelay.sessions.streamDeckPlugin';
const run = (program, args) => execFileSync(program, args, { cwd: root, stdio: 'inherit' });

run(process.execPath, [
  'node_modules/@elgato/cli/bin/streamdeck.mjs',
  ...['pack', plugin, '--output', 'dist', '--force', '--no-update-check'],
]);
// Elgato's tool stores every file as not executable; store the helper again as it is.
run('/usr/bin/zip', ['-qX', file, `${plugin}/bin/focus-terminal`]);
