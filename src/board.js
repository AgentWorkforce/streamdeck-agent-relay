// Which session is on which button. A session keeps its button until it ends.

/** Places from the top row down, left to right, each once. */
export const readingOrder = (places) =>
  [...new Set(places)].sort((a, b) => {
    const [rowA, columnA] = a.split(',').map(Number);
    const [rowB, columnB] = b.split(',').map(Number);
    return rowA - rowB || columnA - columnB;
  });

/** The buttons of one Stream Deck. Places are "row,column". */
export class Board {
  /** @param {Record<string, string>} [assigned] Saved session keys by place. */
  constructor(assigned = {}) {
    this.assigned = new Map(Object.entries(assigned));
    /** Sessions without a button, longest waiting first. */
    this.waiting = [];
  }

  /**
   * Gives every free button the next waiting session.
   * @param {Iterable<string>} places The places shown now
   * @param {string[]} keys The sessions there are now, oldest first
   */
  update(places, keys) {
    const shown = readingOrder(places);
    const left = new Set(keys);
    const next = new Map();
    for (const place of shown) {
      const key = this.assigned.get(place);
      if (left.delete(key)) next.set(place, key);
    }
    this.waiting = [...this.waiting.filter((key) => left.delete(key)), ...left];
    for (const place of shown) {
      if (!this.waiting.length) break;
      if (!next.has(place)) next.set(place, this.waiting.shift());
    }
    this.assigned = next;
  }
}
