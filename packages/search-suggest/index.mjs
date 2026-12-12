/* Folds case, accents and whitespace, and records where each folded character came from, so match ranges map back to the original text even when folding changes its length. */
function fold(text) {
  let folded = '';
  const starts = [];
  const ends = [];
  let i = 0;
  for (const ch of String(text)) {
    const next = /\s/.test(ch) ? (folded === '' || folded.endsWith(' ') ? '' : ' ') : ch.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
    for (const c of next) {
      folded += c;
      starts.push(i);
      ends.push(i + ch.length);
    }
    i += ch.length;
  }
  if (folded.endsWith(' ')) {
    folded = folded.slice(0, -1);
    starts.pop();
    ends.pop();
  }
  return { folded, starts, ends };
}

export function normalize(text) {
  return fold(text).folded;
}

/* Levenshtein that gives up past `max`, so a long label cannot cost O(n*m) when it is already a bad match. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

function match(q, l, maxDistance) {
  if (l.startsWith(q)) return { score: 100 - (l.length - q.length) / 100, range: [0, q.length] };
  const word = l.indexOf(' ' + q);
  if (word >= 0) return { score: 80, range: [word + 1, word + 1 + q.length] };
  const inner = l.indexOf(q);
  if (inner >= 0) return { score: 60, range: [inner, inner + q.length] };
  let offset = 0;
  for (const w of l.split(' ')) {
    const d = editDistance(q, w.slice(0, q.length + 1), maxDistance);
    if (d <= maxDistance && q.length > d * 2) return { score: 40 - d * 10, range: [offset, offset + w.length] };
    offset += w.length + 1;
  }
  return { score: 0 };
}

/* Higher is better; 0 means no match. `range` indexes the original label, ready for highlight(). */
export function score(query, label, maxDistance = 2) {
  const q = normalize(query);
  if (!q) return { score: 0 };
  const { folded, starts, ends } = fold(label);
  const result = match(q, folded, maxDistance);
  if (!result.range) return result;
  const [s, e] = result.range;
  return { score: result.score, range: [starts[s], ends[e - 1]] };
}

export function suggest(query, items, { limit = 8, label = (item) => item.label, maxDistance = 2, minQueryLength = 1 } = {}) {
  const q = normalize(query);
  if (q.length < minQueryLength) return [];
  return items
    .map((item) => ({ item, ...score(query, label(item), maxDistance) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function groupBy(results, key = (r) => r.item.kind) {
  const groups = new Map();
  for (const r of results) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return groups;
}

export function highlight(text, range) {
  if (!range) return [{ text, match: false }];
  const [start, end] = range;
  return [
    { text: text.slice(0, start), match: false },
    { text: text.slice(start, end), match: true },
    { text: text.slice(end), match: false },
  ].filter((part) => part.text);
}
