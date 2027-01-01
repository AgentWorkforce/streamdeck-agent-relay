// Opens a session where Relay says it can be reached, for this press: its open
// window, else its desktop app. Never starts a terminal, and never falls back to
// another session's window.
import { execFile } from 'node:child_process';
import { chmod, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = async (file, args) =>
  (await promisify(execFile)(file, args, { cwd: os.homedir(), timeout: 10_000 })).stdout.trim();

/** Runs a program of ours, which may have lost its permission to run when the plugin was unpacked. */
export async function runOwn(file, args) {
  await chmod(file, 0o755);
  return run(file, args);
}

const HELPER = fileURLToPath(new URL('./focus-terminal', import.meta.url));
/** What the helper answers when it does not focus the tab. */
const REFUSALS = ['No terminal', 'No match', 'Ambiguous', 'Stale', 'No access', 'No window', 'No tabs'];

const system = {
  open: (app, url) => run('/usr/bin/open', ['-b', app, url]),
  focus: (args) => runOwn(HELPER, ['--focus', ...args]),
  claudeProcess: async (pid) =>
    JSON.parse(await readFile(path.join(os.homedir(), '.claude/sessions', `${Number(pid)}.json`), 'utf8')),
};

/** Why a surface cannot be used, in words that fit a button. */
const REASONS = new Map([
  ['remote', 'In the cloud'],
  ['other_computer', 'Elsewhere'],
  ['not_installed', 'Not installed'],
  ['no_resume', 'No app'],
  ['ended', 'Ended'],
  ['in_use', 'In use'],
]);

/** The app a link belongs to, if it is a link to exactly this session. */
function appFor({ kind, id }, url) {
  if (kind === 'codex' && url === `codex://threads/${id}`) return 'com.openai.codex';
  // `continue` names the app's own record of the session, `resume` the session itself.
  if (
    kind.startsWith('claude') &&
    (/^claude:\/\/code\/continue\?session=[\w-]+$/.test(url) || url === `claude://resume?session=${id}`)
  )
    return 'com.anthropic.claudefordesktop';
  return undefined;
}

/**
 * @param {import('@agent-relay/core-bridge').SessionTarget} target
 * @param {import('@agent-relay/core-bridge').SessionSurfaces} answer
 * @returns {Promise<string | undefined>} Why not, in a word or two; nothing when it is in front
 */
export async function navigate(target, { surfaces }, { open, focus, claudeProcess } = system) {
  const available = (kind) => surfaces.find((surface) => surface.kind === kind && surface.available);
  const window = available('focus');
  // A session in a terminal is open there, so its app is no second choice.
  if (window && !window.url) return focusTerminal(target, window.focus, { focus, claudeProcess });
  const surface = window ?? available('app');
  if (!surface) return refusal(surfaces);
  const app = appFor(target, surface.url ?? '');
  if (!app) return 'Unavailable';
  await open(app, surface.url);
  return undefined;
}

/** Why none of the surfaces is one we can open. */
function refusal(surfaces) {
  const window = surfaces.find(({ kind }) => kind === 'focus');
  if (window) return REASONS.get(window.reason) ?? 'No window';
  if (surfaces.some(({ kind, available }) => kind === 'terminal' && available)) return 'In terminal';
  const known = surfaces.find(({ available, reason }) => !available && REASONS.has(reason));
  return REASONS.get(known?.reason) ?? 'Unavailable';
}

/**
 * Relay says which process it is; finding its tab is up to us.
 * @param {import('@agent-relay/core-bridge').SessionTarget} target
 * @param {import('@agent-relay/core-bridge').SessionFocus | undefined} process
 */
async function focusTerminal(target, process, { focus, claudeProcess }) {
  if ((process?.runtime ?? target.kind) !== 'claude-terminal') return 'In terminal';
  if (!process) return 'Unavailable';
  // The helper checks the process again, then selects its one Terminal tab.
  const session = await claudeProcess(process.pid).catch(() => undefined);
  if (
    session?.sessionId !== target.id ||
    session.pid !== process.pid ||
    !Number.isSafeInteger(session.startedAt) ||
    Date.parse(`${session.procStart} UTC`) / 1000 !== Math.floor(process.process_start / 1e6)
  )
    return 'Stale';
  const answer = await focus([target.id, String(session.pid), String(session.startedAt), process.tty ?? '']);
  if (answer === 'Focused') return undefined;
  return REFUSALS.includes(answer) ? answer : 'Unavailable';
}
