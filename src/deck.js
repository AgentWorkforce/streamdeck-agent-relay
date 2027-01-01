// Keeps the buttons of every connected Stream Deck up to date.
import { Board, readingOrder } from './board.js';
import { card, moves } from './card.js';
import { navigate as bringToFront } from './navigate.js';
import { keyOf, rows } from './sessions.js';

const NOTICE_MS = 2_600;
/** A button whose session just changed ignores presses meant for the last one. */
const SETTLE_MS = 450;
/** Buttons come and go one by one when a page opens. */
const PAGE_MS = 60;
/** How often the edge moves on around a session that works or needs the person. */
const STEP_MS = 500;
/** How often the times are checked; a button is sent only when its picture changes. */
const TIME_MS = 10_000;

/**
 * @param {object} options
 * @param {import('@agent-relay/core-bridge').SessionWatcher} options.watcher
 * @param {(message: object) => void} options.send To the Stream Deck app
 * @param {(boards: Record<string, Record<string, string>>) => void} options.save
 * @param {typeof bringToFront} [options.navigate]
 */
export function createDeck({ watcher, send, save, navigate: open = bringToFront }) {
  /** Buttons shown now, by Stream Deck context. */
  const buttons = new Map();
  /** One board for each Stream Deck. */
  const boards = new Map();
  /** Sessions the person has opened since their last turn. */
  const seen = new Set();
  let restored = false;
  let pageTimer;
  let saved = '';

  const isShown = (key) => [...boards.values()].some((board) => [...board.assigned.values()].includes(key));

  function update() {
    if (!restored) return;
    const connected = watcher.core.state === 'connected';
    const current = rows(watcher.sessions ?? [], isShown);
    for (const { key, status } of current) if (status !== 'Idle' && status !== 'Unknown') seen.delete(key);
    // Keep every button while Relay is away, but claim nothing about its state.
    const known = new Map(
      current.map((row) => [row.key, connected ? row : { ...row, status: 'Unknown', question: false }])
    );
    for (const device of new Set([...buttons.values()].map((button) => button.device))) {
      if (!boards.has(device)) boards.set(device, new Board());
      const own = [...buttons.values()].filter((button) => button.device === device);
      const board = boards.get(device);
      // Before the first list, every session would look like it ended.
      const places = readingOrder(own.map((button) => button.place));
      if (watcher.sessions) board.update(places, [...known.keys()]);
      for (const button of own) draw(button, board, places, known, connected);
    }
    store();
  }

  /** Why there are no sessions yet. */
  function waiting() {
    if (watcher.sessions) return undefined;
    const { state } = watcher.core;
    return state === 'unavailable' ? 'NO RELAY' : state === 'installing' ? 'INSTALLING' : 'STARTING';
  }

  function draw(button, board, places, known, connected) {
    const row = known.get(board.assigned.get(button.place));
    if (button.key !== row?.key) {
      button.key = row?.key;
      button.target = row?.target;
      button.changed = Date.now();
      button.notice = undefined;
    }
    const last = places.at(-1) === button.place;
    button.content = {
      row: row && { ...row, seen: seen.has(row.key) },
      badge: !last ? '' : !connected ? '!' : board.waiting.length ? `+${Math.min(board.waiting.length, 99)}` : '',
      notice: button.notice,
      waiting: waiting(),
    };
    paint(button);
  }

  function paint(button) {
    if (!button.content) return;
    const image = card({ ...button.content, step: Math.floor(Date.now() / STEP_MS) });
    if (image === button.image) return;
    button.image = image;
    send({
      event: 'setImage',
      context: button.context,
      payload: { target: 0, image: `data:image/svg+xml;base64,${Buffer.from(image).toString('base64')}` },
    });
  }

  function store() {
    const all = Object.fromEntries([...boards].map(([device, board]) => [device, Object.fromEntries(board.assigned)]));
    const text = JSON.stringify(all);
    if (text === saved) return;
    saved = text;
    save(all);
  }

  async function navigate(target, where) {
    const refusal = await open(target, where);
    if (!refusal) {
      seen.add(keyOf(target));
      update();
    }
    return refusal;
  }

  async function press(button) {
    const { key, target } = button;
    if (!key || button.pressing || Date.now() - button.changed < SETTLE_MS) return;
    const same = () => buttons.get(button.context) === button && button.key === key;
    button.pressing = true;
    try {
      const plan = await watcher.navigation(target);
      if (!same()) return;
      const refusal = await navigate(target, plan);
      if (!refusal || !same()) return;
      button.notice = refusal;
      update();
      clearTimeout(button.noticeTimer);
      button.noticeTimer = setTimeout(() => {
        button.notice = undefined;
        update();
      }, NOTICE_MS);
    } catch {
      if (same()) send({ event: 'showAlert', context: button.context });
    } finally {
      button.pressing = false;
    }
  }

  const pageChanged = () => {
    clearTimeout(pageTimer);
    pageTimer = setTimeout(update, PAGE_MS);
  };

  // Neither keeps the plugin running.
  setInterval(() => {
    for (const button of buttons.values()) if (button.content?.row && moves(button.content.row)) paint(button);
  }, STEP_MS).unref();
  setInterval(() => buttons.forEach(paint), TIME_MS).unref();

  watcher.onSessions(update);
  watcher.onCore(update);

  return {
    /** The boards saved last time; nothing is placed before this. */
    restore(all) {
      if (restored) return;
      restored = true;
      for (const [device, assigned] of Object.entries(all ?? {})) boards.set(device, new Board(assigned));
      saved = JSON.stringify(all ?? {});
      update();
    },
    /** One event about one of our buttons. */
    event({ event, context, device, payload }) {
      if (event === 'willAppear' && payload?.coordinates) {
        const { row, column } = payload.coordinates;
        buttons.set(context, { context, device, place: `${row},${column}`, changed: 0 });
        pageChanged();
      } else if (event === 'willDisappear') {
        clearTimeout(buttons.get(context)?.noticeTimer);
        buttons.delete(context);
        pageChanged();
      } else if (event === 'keyDown' && buttons.has(context)) {
        return press(buttons.get(context));
      }
      return undefined;
    },
  };
}
