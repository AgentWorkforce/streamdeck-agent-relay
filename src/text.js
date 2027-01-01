// Fits text on a button. The Stream Deck app cannot measure it for us.

/** On every Mac. Only one: the app does not understand a list of fonts. */
export const FONT = 'Avenir Next Condensed';

/** How wide the characters from space to ~ are, in hundredths of the font size (demi bold). */
const WIDTHS = (
  '20 31 37 40 50 67 57 23 27 27 45 67 25 24 25 26 50 50 50 50 50 50 50 50 50 50 28 28 67 67 67 40 ' +
  '64 51 52 50 57 44 42 55 59 26 42 53 39 75 59 59 50 60 51 45 38 57 51 77 50 46 43 27 26 27 67 50 ' +
  '25 44 50 35 50 45 27 49 50 25 25 45 25 76 51 47 50 50 31 37 28 51 43 64 42 43 37 27 22 27 67'
)
  .split(' ')
  .map(Number);
/** For other scripts and emoji; rather too wide than cut off. */
const WIDEST = 100;

const letters = (text) => Array.from(text);
const width = (text, size) =>
  (letters(text).reduce((sum, letter) => {
    const plain = letter.normalize('NFD').charCodeAt(0);
    return sum + (WIDTHS[plain - 32] ?? WIDEST);
  }, 0) *
    size) /
  100;

/** Without control and direction characters, which are not allowed in XML or reorder text. */
export const clean = (text) =>
  text
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufffe\uffff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** As many letters as fit with `end` after them, at least one. */
function start(text, size, room, end) {
  const all = letters(text);
  let count = all.length;
  while (count > 1 && width(all.slice(0, count).join('') + end, size) > room) count--;
  return count;
}

/** At most `lines` lines, broken between words where possible. */
export function wrap(title, { size = 20, room = 110, lines = 2 } = {}) {
  const fits = (text) => width(text, size) <= room;
  const words = clean(title).split(' ');
  const result = [];
  while (words.length) {
    const rest = words.join(' ');
    if (fits(rest)) return [...result, rest];
    if (result.length === lines - 1)
      return [...result, `${letters(rest).slice(0, start(rest, size, room, '…')).join('').trimEnd()}…`];
    let line = words.shift();
    if (fits(line)) {
      while (fits(`${line} ${words[0]}`)) line += ` ${words.shift()}`;
    } else {
      // Leave more than a letter or two for the next line.
      const all = letters(line);
      const count = Math.max(1, Math.min(start(line, size, room, '-'), all.length - 3));
      words.unshift(all.slice(count).join(''));
      // Scripts without spaces, such as Japanese, break without a hyphen.
      line = all.slice(0, count).join('') + (/[a-z]/i.test(all[count - 1]) ? '-' : '');
    }
    result.push(line);
  }
  return result;
}
