// The agents' logos, for use inside a button's picture.
import fs from 'node:fs';

const FOLDER = new URL('./logos/', import.meta.url);

const attributes = (text) => Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

/**
 * An SVG as a group: the Stream Deck app leaves out an <svg> inside an <svg>.
 * Each file's color is written out, because `currentColor` would be lost.
 */
function group(text, { x, y, size }) {
  const colors = ['#000'];
  let outermost = true;
  return text
    .replace(/<title>.*?<\/title>/g, '')
    .replace(/<svg\b([^>]*)>|<\/svg>|currentColor/g, (tag, inside) => {
      if (tag === 'currentColor') return colors.at(-1);
      if (tag === '</svg>') return colors.pop() && '</g>';
      const own = attributes(inside);
      const [left, top, width, height] = own.viewBox.split(/\s+/).map(Number);
      const box = outermost ? { x, y, width: size, height: size } : { x: 0, y: 0, ...own };
      outermost = false;
      colors.push(own.color ?? colors.at(-1));
      const scale = Math.min(box.width / width, box.height / height);
      const move = (at, room, length, start) => Number(at) + (room - length * scale) / 2 - start * scale;
      const fill = own.fill ? ` fill="${own.fill === 'currentColor' ? colors.at(-1) : own.fill}"` : '';
      const rule = own['fill-rule'] ? ` fill-rule="${own['fill-rule']}"` : '';
      const place = [move(box.x, box.width, width, left), move(box.y, box.height, height, top)];
      return `<g transform="translate(${place.map((n) => +n.toFixed(3)).join(' ')}) scale(${+scale.toPrecision(6)})"${fill}${rule}>`;
    })
    .trim();
}

const files = new Map(
  fs
    .readdirSync(FOLDER)
    .filter((name) => name.endsWith('.svg'))
    .map((name) => [name.slice(0, -4), fs.readFileSync(new URL(name, FOLDER), 'utf8')])
);

/**
 * @param {string} kind A session's kind, such as `claude-terminal`, or `agent-relay`
 * @param {{ x: number, y: number, size: number }} place
 * @returns {string | undefined} Nothing for an agent without a logo
 */
export function logo(kind, place) {
  const text = files.get(kind) ?? files.get(kind.split(/[-_]/)[0]);
  return text && group(text, place);
}
