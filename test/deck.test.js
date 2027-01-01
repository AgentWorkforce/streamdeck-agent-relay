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
    navigation: async (target) => ((watcher.asked = target), { action: 'unavailable' }),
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
  d.watcher.navigation = async () => Promise.reject(new Error('gone'));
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

test('only a link to exactly the session is opened', async () => {
  const opened = [];
  const go = (kind, plan, claudeProcess = async () => undefined) =>
    navigate({ kind, id: 's1' }, plan, {
      open: async (app, url) => opened.push(url),
      focus: async (args) => args.join(' '),
      claudeProcess,
    });
  const link = (url) => ({ action: 'open_link', url });
  assert.equal(await go('codex', link('codex://threads/s1')), undefined);
  assert.equal(await go('codex', link('codex://threads/s2')), 'Unavailable');
  assert.equal(await go('claude-desktop', link('claude://code/continue?session=local_a-1')), undefined);
  assert.equal(await go('claude-desktop', link('https://example.com')), 'Unavailable');
  assert.equal(opened.length, 2);
  assert.equal(await go('codex', { action: 'focus_terminal' }), 'In terminal');
  assert.equal(await go('claude-terminal', { action: 'unavailable' }), 'No window');

  const started = Date.UTC(2026, 11, 28, 19, 26, 41) * 1000;
  const claude = { sessionId: 's1', pid: 9, startedAt: 5, procStart: 'Mon Dec 28 19:26:41 2026' };
  const terminal = (process_start) => ({ action: 'focus_terminal', pid: 9, process_start });
  assert.equal(await go('claude-terminal', terminal(started + 90_285), async () => claude), 'Unavailable');
  assert.equal(await go('claude-terminal', terminal(started + 2e6), async () => claude), 'Stale');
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
