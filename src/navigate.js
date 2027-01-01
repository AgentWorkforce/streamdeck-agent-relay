// Brings a session to the front, as Relay says for this press. Never starts or
// resumes a session, and never falls back to another window.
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

/** The app a link belongs to, if it is a link to exactly this session. */
function appFor({ kind, id }, url) {
  if (kind === 'codex' && url === `codex://threads/${id}`) return 'com.openai.codex';
  if (kind.startsWith('claude') && /^claude:\/\/code\/continue\?session=[\w-]+$/.test(url))
    return 'com.anthropic.claudefordesktop';
  return undefined;
}

/**
 * @param {import('@agent-relay/core-bridge').SessionTarget} target
 * @param {import('@agent-relay/core-bridge').SessionNavigation} plan
 * @returns {Promise<string | undefined>} Why not, in a word or two; nothing when it is in front
 */
export async function navigate(target, plan, { open, focus, claudeProcess } = system) {
  if (plan.action === 'open_link') {
    const app = appFor(target, plan.url ?? '');
    if (!app) return 'Unavailable';
    await open(app, plan.url);
    return undefined;
  }
  if (plan.action !== 'focus_terminal') return 'No window';
  if (target.kind !== 'claude-terminal') return 'In terminal';
  // The helper checks the process again, then selects its one Terminal tab.
  const session = await claudeProcess(plan.pid).catch(() => undefined);
  if (
    session?.sessionId !== target.id ||
    session.pid !== plan.pid ||
    !Number.isSafeInteger(session.startedAt) ||
    Date.parse(`${session.procStart} UTC`) / 1000 !== Math.floor(plan.process_start / 1e6)
  )
    return 'Stale';
  const answer = await focus([target.id, String(session.pid), String(session.startedAt)]);
  if (answer === 'Focused') return undefined;
  return REFUSALS.includes(answer) ? answer : 'Unavailable';
}
