// A button's picture.

const BLUE = ['#08284b', '#60c8ff'];
const AMBER = ['#402403', '#ffca52'];
const RED = ['#430d1a', '#ff6675'];
const GREEN = ['#06342b', '#61f2b0'];
const GREY = ['#212637', '#c2cbe1'];
const EMPTY = ['#0b111e', '#586983'];
const COLORS = {
  Working: BLUE,
  'In progress': BLUE,
  'Needs input': AMBER,
  Approval: AMBER,
  Failed: RED,
  Interrupted: RED,
  Idle: GREEN,
  Done: GREEN,
  Unknown: GREY,
};

const escape = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Without control and direction characters, which are not allowed in XML or reorder text. */
const clean = (text) =>
  text
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufffe\uffff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cut = (text, length) => {
  const letters = Array.from(text);
  return letters.length > length ? `${letters.slice(0, length - 1).join('').trimEnd()}…` : text;
};

/** At most two lines, broken between words where possible. */
export function wrap(title, width = 13) {
  const text = clean(title);
  if (Array.from(text).length <= width) return [text];
  const start = Array.from(text).slice(0, width + 1).join('');
  const space = start.lastIndexOf(' ');
  const first = space > 3 ? start.slice(0, space) : Array.from(text).slice(0, width).join('');
  return [first, cut(text.slice(first.length).trim(), width)];
}

const line = (y, size, color, text, { x = 72, anchor = 'middle' } = {}) =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="700" ` +
  `font-family="Arial, sans-serif" text-anchor="${anchor}">${escape(text)}</text>`;

/**
 * @param {object} button
 * @param {ReturnType<import('./sessions.js').rows>[number]} [button.row] The session, if any
 * @param {number} button.number The button's number, from 1
 * @param {string} [button.badge] A short note in the corner
 * @param {string} [button.notice] Shown for a moment in place of the status
 * @param {string} [button.waiting] Why there are no sessions yet
 * @returns {string} An SVG
 */
export function card({ row, number, badge = '', notice, waiting }) {
  const [back, front] = row ? COLORS[row.status] : EMPTY;
  const parts = [`<rect width="144" height="144" fill="${back}"/>`];
  const corner = (text) => line(25, 18, '#ffd06d', text, { x: 136, anchor: 'end' });
  if (row) {
    const title = wrap(row.title || row.project || 'Untitled');
    const status = (notice ?? row.status).toUpperCase();
    parts.push(
      line(25, 18, front, cut(row.tool.toUpperCase(), badge ? 8 : 11), { x: 8, anchor: 'start' }),
      ...title.map((text, i) => line((title.length === 1 ? 62 : 51) + i * 21, 19, '#ffffff', text)),
      row.question
        ? line(93, 15, '#ffd06d', 'ASKED YOU')
        : line(93, 15, front, cut(clean(row.project), 16)),
      `<rect x="4" y="103" width="136" height="37" rx="10" fill="${front}"/>`,
      line(129, status.length > 10 ? 16 : status.length > 8 ? 18 : 22, back, status)
    );
  } else {
    parts.push(
      line(25, 18, front, `SLOT ${number}`, { x: 8, anchor: 'start' }),
      waiting ? line(86, 17, front, waiting) : line(88, 42, front, '—')
    );
  }
  if (badge) parts.push(corner(badge));
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">' +
    `${parts.join('')}</svg>`
  );
}
