import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Board } from '../src/board.js';
import { wrap } from '../src/card.js';
import { createDeck } from '../src/deck.js';
import { navigate, runOwn } from '../src/navigate.js';
import { rows } from '../src/sessions.js';

const session = (n, state = 'working', more = {}) => ({
  target: { kind: 'claude-terminal', id: `s${n}` },
  title: `Thread ${n}`,
  project: `project-${n}`,
  directory: null,
  running: true,
  live: true,
  updated_at_ms: n,
  work_status: state && { state, stale: false, source: 'test', observed_at_ms: n, revision: 1 },
  ...more,
});
const list = (...numbers) => numbers.map((n) => session(n));

/** A watcher like the SDK's, driven by the test, and a deck of two rows of four. */
async function setup({ saved, places } = {}) {
  const listeners = { sessions: [], core: [] };
  const watcher = {
    core: { state: 'starting' },
    sessions: undefined,
    onSessions: (listener) => listeners.sessions.push(listener),
    onCore: (listener) => listeners.core.push(listener),
    surfaces: async (target) => ((watcher.asked = target), { surfaces: [], running: null }),
  };
  const d = { sent: [], saves: [], watcher };
  d.core = (state) => ((watcher.core = { state }), listeners.core.forEach((listener) => listener(watcher.core)));
  d.list = (sessions) => ((watcher.sessions = sessions), listeners.sessions.forEach((listener) => listener(sessions)));
  d.deck = createDeck({
    watcher,
    send: (message) => d.sent.push(message),
    save: (boards) => d.saves.push(boards),
    navigate: async () => d.refusal,
  });
  d.places = places ?? [1, 2].flatMap((row) => [0, 1, 2, 3].map((column) => ({ row, column })));
  d.show = async (event, which = d.places) => {
    for (const { row, column } of which)
      d.deck.event({ event, context: `${row},${column}`, device: 'deck', payload: { coordinates: { row, column } } });
    await sleep(90);
  };
  d.image = (place) => {
    const last = d.sent.filter((m) => m.event === 'setImage' && m.context === place).at(-1);
    return Buffer.from(last.payload.image.split(',')[1], 'base64').toString();
  };
  // The app shows the last page first, whatever order its buttons come in.
  await d.show('willAppear', [...d.places].reverse());
  d.deck.restore(saved);
  return d;
}

test('eight buttons show eight sessions in reading order, and count the rest', async () => {
  const d = await setup();
  assert.match(d.image('1,0'), /STARTING/);
  d.core('connected');
  d.list(list(1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
  d.places.forEach(({ row, column }, i) => assert.match(d.image(`${row},${column}`), new RegExp(`>Thread ${i + 1}<`)));
  assert.match(d.image('2,3'), />\+2</);
});

test('a session keeps its button, and only a freed one is given away', async () => {
  const d = await setup();
  d.core('connected');
  d.list(list(1, 2, 3, 4, 5, 6, 7, 8, 9));
  d.list(list(1, 2, 4, 5, 6, 7, 8, 9).map((s) => ({ ...s, updated_at_ms: 100 - s.updated_at_ms })));
  assert.match(d.image('1,0'), />Thread 1</);
  assert.match(d.image('1,2'), />Thread 9</);
  assert.match(d.image('1,3'), />Thread 4</);
  assert.doesNotMatch(d.image('2,3'), />\+/);
});

test('places survive a restart and another page', async () => {
  const d = await setup({ saved: { deck: { '2,1': 'claude-terminal:s1' } } });
  d.core('connected');
  d.list(list(1, 2));
  assert.match(d.image('2,1'), />Thread 1</);
  assert.match(d.image('1,0'), />Thread 2</);
  assert.deepEqual(d.saves.at(-1), { deck: { '1,0': 'claude-terminal:s2', '2,1': 'claude-terminal:s1' } });
  await d.show('willDisappear');
  d.list(list(1, 2, 3));
  await d.show('willAppear');
  assert.match(d.image('2,1'), />Thread 1</);
  assert.match(d.image('1,0'), />Thread 2</);
  assert.match(d.image('1,1'), />Thread 3</);
});

test('without Relay every button stays, with an unknown state', async () => {
  const d = await setup();
  d.core('connected');
  d.list(list(1));
  assert.match(d.image('1,0'), /WORKING/);
  d.core('unavailable');
  assert.match(d.image('1,0'), /Thread 1.*UNKNOWN/);
  assert.match(d.image('2,3'), />!</);
  d.core('connected');
  assert.match(d.image('1,0'), /WORKING/);
  assert.doesNotMatch(d.image('2,3'), />!</);
});

test('a press asks Relay about exactly that session and shows a refusal', async () => {
  const d = await setup();
  d.core('connected');
  d.list(list(1, 2));
  d.refusal = 'No window';
  await d.deck.event({ event: 'keyDown', context: '1,1' });
  assert.equal(d.watcher.asked, undefined, 'its session only just appeared');
  await sleep(460);
  await d.deck.event({ event: 'keyDown', context: '1,1' });
  assert.deepEqual(d.watcher.asked, { kind: 'claude-terminal', id: 's2' });
  assert.match(d.image('1,1'), /NO WINDOW/);
  d.watcher.surfaces = async () => Promise.reject(new Error('gone'));
  await d.deck.event({ event: 'keyDown', context: '1,1' });
  assert.deepEqual(d.sent.at(-1), { event: 'showAlert', context: '1,1' });
});

test('one board for each Stream Deck', () => {
  const board = new Board();
  board.update(['10,0', '2,1', '2,0'], ['a', 'b', 'c', 'd']);
  assert.deepEqual(Object.fromEntries(board.assigned), { '2,0': 'a', '2,1': 'b', '10,0': 'c' });
  assert.deepEqual(board.waiting, ['d']);
});

test('which sessions get a button, and their state', () => {
  const keys = (sessions, shown) => rows(sessions, shown).map((row) => row.key);
  const loaded = session(1, 'unknown', { live: false });
  const old = session(1, 'idle', { live: false });
  old.work_status.stale = true;
  assert.deepEqual(keys([loaded, session(2, 'idle', { running: false }), session(3, null)]), ['claude-terminal:s3']);
  assert.deepEqual(keys([session(1, 'idle', { running: undefined })]), ['claude-terminal:s1'], 'an older core');
  const thread = (running) => session(4, 'unknown', { target: { kind: 'codex', id: 'c' }, live: false, running });
  assert.deepEqual(keys([thread(true), thread(false)]), [], 'an old Codex thread, from an older core and a current one');
  assert.deepEqual(keys([{ ...old, running: false }], () => true), [], 'one that ended gives up its button');
  assert.deepEqual(keys([old]), []);
  assert.deepEqual(keys([old], () => true), ['claude-terminal:s1']);
  assert.equal(rows([session(1, 'needs_input')])[0].status, 'Needs input');
  assert.equal(rows([session(1, 'a_new_state')])[0].status, 'Unknown');
  assert.equal(rows([session(1, 'idle', { target: { kind: 'open-code', id: 'x' } })])[0].tool, 'Open code');
});

test('titles fit on two lines', () => {
  assert.deepEqual(wrap('ping'), ['ping']);
  assert.deepEqual(wrap('Stream Deck app with Agent Relay'), ['Stream Deck', 'app with Age…']);
  assert.deepEqual(wrap('Supercalifragilistic'), ['Supercalifrag', 'ilistic']);
  assert.deepEqual(wrap('a\u202eb\nc'), ['a b c']);
});

/** Presses a button for session `s1`, whose surfaces are these. */
async function press(kind, surfaces, claudeProcess = async () => undefined) {
  const did = { opened: [], focused: [] };
  did.notice = await navigate({ kind, id: 's1' }, { surfaces, running: null }, {
    open: async (app, url) => did.opened.push([app, url]),
    focus: async (args) => (did.focused.push(args), 'Focused'),
    claudeProcess,
  });
  return did;
}
const surface = (kind, more) => ({ kind, label: kind, available: true, ...more });
const refused = (kind, reason) => surface(kind, { available: false, reason, detail: 'A sentence.' });

test('only a link to exactly the session is opened', async () => {
  const CODEX = 'com.openai.codex';
  const CLAUDE = 'com.anthropic.claudefordesktop';
  for (const kind of ['focus', 'app']) {
    const link = async (session, url) => press(session, [surface(kind, { url })]);
    for (const [app, session, url] of [
      [CODEX, 'codex', 'codex://threads/s1'],
      [CLAUDE, 'claude-terminal', 'claude://code/continue?session=local_a-1'],
      [CLAUDE, 'claude-terminal', 'claude://resume?session=s1'],
    ])
      assert.deepEqual(await link(session, url), { opened: [[app, url]], focused: [], notice: undefined });
    for (const [session, url] of [
      ['codex', 'codex://threads/s2'],
      ['claude-terminal', 'claude://resume?session=s2'],
      ['claude-terminal', 'https://example.com'],
      ['grok', 'codex://threads/s1'],
    ])
      assert.deepEqual(await link(session, url), { opened: [], focused: [], notice: 'Unavailable' });
  }
});

test('the open window comes before the app, and the app only when there is no window', async () => {
  const app = surface('app', { url: 'codex://threads/s1' });
  const inTerminal = surface('focus', { focus: { runtime: 'codex-terminal', pid: 9, process_start: 1, tty: null } });
  assert.deepEqual(await press('codex', [app, inTerminal]), { opened: [], focused: [], notice: 'In terminal' });
  assert.equal((await press('codex', [refused('focus', 'unknown'), app])).opened.length, 1);
});

test('when nothing can open, the button says why', async () => {
  const notice = async (...surfaces) => (await press('codex', surfaces)).notice;
  assert.equal(await notice(refused('focus', 'unknown'), refused('app', 'in_use')), 'No window');
  assert.equal(await notice(refused('app', 'in_use'), refused('terminal', 'in_use')), 'In use');
  assert.equal(await notice(refused('app', 'ended'), refused('terminal', 'ended')), 'Ended');
  assert.equal(await notice(refused('terminal', 'remote'), surface('web', { url: 'https://example.com' })), 'In the cloud');
  assert.equal(await notice(refused('terminal', 'other_computer')), 'Elsewhere');
  assert.equal(await notice(refused('terminal', 'not_installed')), 'Not installed');
  assert.equal(await notice(refused('terminal', 'no_resume')), 'No app');
  assert.equal(await notice(refused('app', 'no_resume'), surface('terminal', { command: {} })), 'In terminal');
  assert.equal(await notice(refused('app', 'a_new_reason')), 'Unavailable');
  assert.equal(await notice(), 'Unavailable');
});

test('a Claude terminal is focused only while it is the process Relay named', async () => {
  const started = Date.UTC(2026, 11, 28, 19, 26, 41) * 1000;
  const claude = { sessionId: 's1', pid: 9, startedAt: 5, procStart: 'Mon Dec 28 19:26:41 2026' };
  const go = (more, record = claude) =>
    press(
      'claude-terminal',
      [
        surface('focus', {
          focus: { runtime: 'claude-terminal', pid: 9, process_start: started + 90_285, tty: '/dev/ttys004', ...more },
        }),
        refused('app', 'in_use'),
      ],
      async () => record
    );
  assert.deepEqual(await go(), { opened: [], focused: [['s1', '9', '5', '/dev/ttys004']], notice: undefined });
  assert.deepEqual((await go({ tty: null })).focused, [['s1', '9', '5', '']]);
  assert.deepEqual(await go({ process_start: started + 2e6 }), { opened: [], focused: [], notice: 'Stale' });
  assert.equal((await go({}, { ...claude, sessionId: 's2' })).notice, 'Stale');
  assert.equal((await press('claude-terminal', [surface('focus')])).notice, 'Unavailable');
});

test('the focus helper runs even when unpacked without its permission', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-'));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const helper = path.join(folder, 'helper');
  fs.writeFileSync(helper, '#!/bin/sh\necho "$1"\n', { mode: 0o644 });
  assert.equal(await runOwn(helper, ['Focused']), 'Focused');
});

test('the plugin and the package have the same version', () => {
  const read = (file) => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  const manifest = read('com.agentrelay.sessions.sdPlugin/manifest.json');
  assert.equal(manifest.Version, `${read('package.json').version}.0`);
});
