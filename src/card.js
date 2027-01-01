// A button's picture: the agent's logo with a badge for its state, the time since its
// last update, the title, and an edge that fills up like a clock or moves while it works.
//
// The Stream Deck app draws it with Qt, which knows only part of SVG. Keep to shapes,
// single fonts and `g`; look at any change in the app itself, not only in a browser.
import { logo } from './logos.js';
import { FONT, clean, wrap } from './text.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DARK = '#0b0e13';
const LIGHT = { text: '#ffffff', soft: '#dbe3ee', mark: DARK };
const BLUE = { ...LIGHT, back: '#0a2136', front: '#58b9ff' };
const GREEN = { ...LIGHT, back: '#0a2a1e', front: '#5ee6a0' };
const RED = { ...LIGHT, back: '#3d0c14', front: '#ff6b70' };
const GREY = { ...LIGHT, back: '#161b24', front: '#a9b6ca' };
/** For whatever waits for the person: the only keys that are not dark. */
const COPPER = { back: '#74452a', front: '#ff9a52', text: '#ffffff', soft: '#ffdcc2', mark: '#33190a', large: true };
/** It stopped in the middle of its work and cannot go on alone. */
const BLOCKED = { ...COPPER, pulses: true };
const EMPTY = '#3c4758';

const line = (path, width = 9) => (color) =>
  `<path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (y, r) => (color) => `<circle cx="0" cy="${y}" r="${r}" fill="${color}"/>`;
const both = (a, b) => (color) => a(color) + b(color);
/** A speech bubble: the agent has finished its turn, so the next word is the person's. */
const bubble = (color) =>
  `<path d="M-12 -18H12A8 8 0 0 1 20 -10V4A8 8 0 0 1 12 12H1L-10 21V12H-12A8 8 0 0 1 -20 4V-10A8 8 0 0 1 -12 -18Z" fill="${color}"/>`;

/** Each state has its own mark as well as a color. They are drawn around 0,0 and 48 high. */
const LOOKS = {
  // No badge: the moving edge says it.
  Working: { ...BLUE, moves: true },
  // Also moves, but it may be waiting for something Relay cannot see.
  'In progress': {
    ...BLUE,
    moves: true,
    badge: both(
      (color) => `<circle cx="0" cy="0" r="18" fill="none" stroke="${color}" stroke-width="6"/>`,
      (color) => `<path d="M0 -12A12 12 0 0 1 0 12Z" fill="${color}"/>`
    ),
  },
  Approval: { ...BLOCKED, badge: both(line('M0 -19V4', 11), dot(19, 6.5)) },
  'Needs input': { ...BLOCKED, badge: line('M-18 -13L-4 0L-18 13M3 15H19', 8) },
  Question: { ...BLOCKED, badge: both(line('M-11 -9A11.5 11.5 0 1 1 5 1.5Q0 4 0 7', 8.5), dot(20, 5.8)) },
  // Relay cannot tell whether a finished turn ended with a question, so any may have.
  'Your turn': { ...COPPER, badge: bubble },
  Idle: { ...GREY, badge: bubble },
  Done: { ...GREEN, badge: line('M-17 1L-5 13L17 -12') },
  Failed: { ...RED, badge: line('M-13 -13L13 13M13 -13L-13 13') },
  Interrupted: { ...RED, badge: (color) => `<rect x="-14" y="-14" width="28" height="28" rx="4" fill="${color}"/>` },
  Unknown: { ...GREY, badge: line('M-13 0H13') },
};

/** The person's turn, until they open the session or an hour has passed. */
const isTheirTurn = (row, now) => row.status === 'Idle' && !row.seen && now - row.updated < HOUR;
const lookOf = (row, now) => LOOKS[row.question ? 'Question' : isTheirTurn(row, now) ? 'Your turn' : row.status];

/** Whether the picture changes with every step. */
export const moves = (row) => Boolean(lookOf(row).moves || lookOf(row).pulses);

const escape = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const text = (x, y, size, color, words, { anchor = 'start', weight = 600 } = {}) =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" ` +
  `font-family="${FONT}" text-anchor="${anchor}">${escape(words)}</text>`;

const PARTS = 12;
const EDGE = 'M72 6H120A18 18 0 0 1 138 24V120A18 18 0 0 1 120 138H24A18 18 0 0 1 6 120V24A18 18 0 0 1 24 6Z';
const PART = (4 * 96 + 2 * Math.PI * 18) / PARTS;
const GAP = 7;

/** Twelve parts, clockwise from the top. */
const edge = (color, brightness) =>
  Array.from(
    { length: PARTS },
    (_, i) =>
      `<path d="${EDGE}" fill="none" stroke="${color}" stroke-opacity="${brightness(i)}" stroke-width="7" ` +
      `stroke-dasharray="${(PART - GAP).toFixed(2)} ${(PART * (PARTS - 1) + GAP).toFixed(2)}" ` +
      `stroke-dashoffset="${(-i * PART - GAP / 2).toFixed(2)}"/>`
  ).join('');

/** A part for every five minutes, all after an hour. */
const clock = (age) => (i) => (i < Math.ceil(age / (5 * MINUTE)) ? 1 : 0.2);
/** The clock, slowly a little dimmer and brighter again. Its lit parts always stand out. */
const PULSE = 8;
const pulse = (age, step) => {
  const dimmed = (1 - Math.cos((2 * Math.PI * step) / PULSE)) / 2;
  return (i) => (clock(age)(i) === 1 ? 1 - 0.35 * dimmed : 0.2 + 0.1 * dimmed).toFixed(2);
};
/** A light with a tail, one part further with each step. */
const light = (step) => (i) => [1, 0.7, 0.45][(((step - i) % PARTS) + PARTS) % PARTS] ?? 0.2;

function short(age) {
  const minutes = Math.floor(age / MINUTE);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.min(99, Math.floor(minutes / (24 * 60)))}d`;
}

/** The first two letters, in a tile like the logos' own. Higher up when a badge covers a corner. */
const initials = (tool, size, covered) =>
  `<rect x="18" y="18" width="${size - 2}" height="${size - 2}" rx="13" fill="#39424f" stroke="#8b949e" stroke-width="1.5"/>` +
  text(17 + size * (covered ? 0.36 : 0.5), 17 + size * (covered ? 0.5 : 0.67), covered ? 26 : 34, '#ffffff', tool, {
    anchor: 'middle',
    weight: 700,
  });

function session({ row, badge, notice, now, step }) {
  const look = lookOf(row, now);
  const size = look.badge ? 56 : 62;
  // Without a time of its own, a session would look decades old.
  const age = row.updated > 0 ? Math.max(0, now - row.updated) : undefined;
  const radius = look.large ? 23 : 20;
  const parts = [
    `<rect width="144" height="144" fill="${look.back}"/>`,
    edge(look.front, look.moves ? light(step) : look.pulses ? pulse(age ?? 0, step) : clock(age ?? 0)),
    logo(row.target.kind, { x: 17, y: 17, size }) ??
      initials(Array.from(clean(row.tool)).slice(0, 2).join(''), size, look.badge),
  ];
  if (look.badge) {
    parts.push(
      `<circle cx="74" cy="63" r="${radius + 4}" fill="${look.back}"/><circle cx="74" cy="63" r="${radius}" fill="${look.front}"/>`,
      `<g transform="translate(74 63) scale(${look.large ? 0.667 : 0.5625})">${look.badge(look.mark)}</g>`
    );
  }
  if (badge) {
    parts.push(
      `<rect x="92" y="18" width="36" height="26" rx="13" fill="#ffffff"/>`,
      text(110, 38, badge.length > 2 ? 17 : 19, '#111111', badge, { anchor: 'middle', weight: 700 })
    );
  } else if (age !== undefined) {
    parts.push(text(127, 37, 23, look.soft, short(age), { anchor: 'end', weight: 700 }));
  }
  const title = notice ? notice.toUpperCase() : clean(row.title) || clean(row.project) || 'Untitled';
  parts.push(...wrap(title).map((words, i) => text(17, 105 + i * 19, 20, look.text, words)));
  return parts;
}

/** A button without a session, and why there are none yet, if so. */
function free(waiting, badge) {
  const gone = waiting === 'NO RELAY';
  const parts = [`<rect width="144" height="144" fill="${DARK}"/>`, edge(EMPTY, () => 0.55)];
  if (!waiting) {
    parts.push(
      `<rect x="50" y="50" width="44" height="44" rx="10" fill="none" stroke="${EMPTY}" stroke-width="3" stroke-dasharray="7 6"/>`
    );
  } else {
    parts.push(
      `<g opacity="${gone ? 0.35 : 1}">${logo('agent-relay', { x: 44, y: 25, size: 56 })}</g>`,
      gone ? line('M46 82L98 26', 6)('#ffffff') : '',
      text(72, 112, 21, gone ? '#ffffff' : GREY.front, waiting, { anchor: 'middle', weight: 700 })
    );
  }
  if (badge) parts.push(text(122, 38, 22, '#ffffff', badge, { anchor: 'end', weight: 700 }));
  return parts;
}

/**
 * @param {object} button
 * @param {ReturnType<import('./sessions.js').rows>[number]} [button.row] The session, if any; `seen` when the person has opened it since its last turn
 * @param {string} [button.badge] A short note in the corner, in place of the time
 * @param {string} [button.notice] Shown for a moment in place of the title
 * @param {string} [button.waiting] Why there are no sessions yet
 * @param {number} [button.now]
 * @param {number} [button.step] Moves the light of a working session, and the pulse of one that needs the person
 * @returns {string} An SVG
 */
export function card({ row, badge = '', notice, waiting, now = Date.now(), step = 0 }) {
  const parts = row ? session({ row, badge, notice, now, step }) : free(waiting, badge);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">' +
    `${parts.join('')}</svg>`
  );
}
