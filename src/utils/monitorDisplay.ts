// Times describe the first character received on each line, including partial
// lines. Trimming the display must never shift one line's timestamp to another.
export class MonitorBuffer {
  text = '';
  times: number[] = [];

  constructor(private limit: number) {}

  append(chunk: string, now = Date.now()) {
    if (!chunk) return;
    if (chunk.length >= this.limit) {
      this.clear();
      chunk = chunk.slice(-this.limit);
    }
    if (!this.text || this.text.endsWith('\n')) this.times.push(now);
    for (let i = 0; i < chunk.length - 1; i++) {
      if (chunk[i] === '\n') this.times.push(now);
    }
    this.text += chunk;
    const excess = this.text.length - this.limit;
    if (excess > 0) {
      let dropped = 0;
      for (let i = 0; i < excess; i++) if (this.text[i] === '\n') dropped++;
      if (dropped) this.times.splice(0, dropped);
      this.text = this.text.slice(excess);
    }
  }

  clear() {
    this.text = '';
    this.times = [];
  }
}

export function monitorFilter(input: string) {
  const terms = input.split('|', 4).map(term => term.trim()).filter(Boolean);
  if (!terms.length) return null;
  // Literal terms only. Match against the full decoded line, so a change
  // of ANSI color in the middle of a word cannot break the highlight.
  const pattern = terms.map(term => '(' + term.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&') + ')').join('|');
  const re = new RegExp(pattern, 'giu');
  return (line: string) => Array.from(line.matchAll(re), match => ({
    start: match.index!,
    end: match.index! + match[0].length,
    color: match.slice(1).findIndex(group => group !== undefined),
  }));
}

const numberField = /^(?:([\p{L}_][\p{L}\p{N}_.-]{0,31})\s*[:=]\s*)?([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)$/iu;

// Accept complete numeric rows or named CSV columns, never arbitrary digits
// buried in a diagnostic. Bound rendering even if the device outputs rapidly.
export function monitorPlot(lines: { plain: string }[]) {
  const rows: Map<string, number>[] = [];
  const names = new Set<string>();
  for (let i = lines.length - 1; i >= 0 && rows.length < 120; i--) {
    const line = lines[i].plain.trim();
    if (!line || line.length > 256) continue;
    const fields = line.split(/[,\t]/);
    if (fields.length > 4) continue;
    const row = new Map<string, number>();
    for (const [index, field] of fields.entries()) {
      const match = numberField.exec(field.trim());
      if (!match || !Number.isFinite(Number(match[2]))) break;
      row.set(match[1] ?? '#' + (index + 1), Number(match[2]));
    }
    if (row.size !== fields.length) continue;
    for (const name of row.keys()) if (names.size < 4) names.add(name);
    for (const name of row.keys()) if (!names.has(name)) row.delete(name);
    if (row.size) rows.push(row);
  }
  if (!rows.length) return null;
  rows.reverse();
  const values = rows.flatMap(row => [...row.values()]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const series = Array.from(names, name => {
    let path = '';
    let latest = 0;
    let move = true;
    rows.forEach((row, index) => {
      const value = row.get(name);
      if (value === undefined) {
        move = true;
        return;
      }
      latest = value;
      const x = rows.length === 1 ? 50 : index * 100 / (rows.length - 1);
      const y = min === max ? 50 : 95 - (value / scale - min / scale) / (max / scale - min / scale) * 90;
      path += (move ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2) + (move ? 'h0' : '');
      move = false;
    });
    return { name, latest, path };
  });
  return { min, max, series, count: rows.length };
}
