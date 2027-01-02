import type { ContentItem, ResourceKind } from './imageContents';
import { gif, gzipLength, inflateResource, jpeg, png, resourceLimit, zipLength } from './imageResourceFormats';

export { inflateResource };
const textLimit = 256 * 1024;
const chunkSize = 256 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });
// ASCII markers must have byte offsets even when surrounded by binary data.
const latin = new TextDecoder('latin1');

function binaryKind(b: Uint8Array, i: number) {
  switch (b[i]) {
    case 0x89:
      if (b[i + 1] === 80 && b[i + 2] === 78 && b[i + 3] === 71 &&
          b[i + 4] === 13 && b[i + 5] === 10 && b[i + 6] === 26 && b[i + 7] === 10) return 'png';
      break;
    case 0xff:
      if (b[i + 1] === 0xd8 && b[i + 2] === 0xff && b[i + 3] >= 0xc0 && b[i + 3] !== 0xff) return 'jpeg';
      break;
    case 71:
      if (b[i + 1] === 73 && b[i + 2] === 70 && b[i + 3] === 56 &&
          (b[i + 4] === 55 || b[i + 4] === 57) && b[i + 5] === 97) return 'gif';
      break;
    case 0x1f:
      if (b[i + 1] === 0x8b && b[i + 2] === 8 && !(b[i + 3] & 0xe0)) return 'gzip';
      break;
    case 80:
      if (b[i + 1] === 75 && b[i + 2] === 3 && b[i + 3] === 4) return 'zip';
  }
}

// An embedded JSON value can be followed immediately by unrelated bytes.
function jsonEnd(text: string) {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === '\\') i++;
    else if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '{' || ch === '[')) {
      if (++depth > 128) break;
    } else if (!quoted && (ch === '}' || ch === ']') && --depth === 0) return i + 1;
  }
  return 0;
}

// Accept only PEM certificates. Check DER framing, without interpreting the
// subject, asserting trust or extending the region to adjacent PEM blocks.
function certificateLength(text: string): number {
  const pem = /^-----BEGIN CERTIFICATE-----\r?\n([a-zA-Z0-9+/=\r\n]+)-----END CERTIFICATE-----/.exec(text);
  if (!pem) return 0;
  const der = atob(pem[1]);
  let at = 0;
  function field(tag: number) {
    if (der.charCodeAt(at++) !== tag) throw Error('certificate');
    let length = der.charCodeAt(at++);
    if (length >= 128) {
      const n = length & 127;
      if (!n || n > 3) throw Error('certificate');
      length = 0;
      for (let i = 0; i < n; i++) length = length * 256 + der.charCodeAt(at++);
    }
    if (!length || at + length > der.length) throw Error('certificate');
    return at + length;
  }
  if (field(0x30) !== der.length) return 0;
  at = field(0x30); // TBSCertificate
  at = field(0x30); // AlgorithmIdentifier
  return field(0x03) === der.length ? pem[0].length : 0;
}

const script = /^(?:(?:export\s+)?(?:async\s+)?function\b|(?:let|const|var)\s+[\w$]+\s*=|(?:window|document|console)\.[\w$]+|\(?(?:!function|\(\)\s*=>|\(function\b)|['"]use strict['"];)/;
const style = /^(?:@(?:media|charset|font-face|import|keyframes)\b|[.#:*a-zA-Z-][\w.#:*,>~ \t-]{0,100}\s*\{)/;
// Only consider plain JS or CSS at the start of a standalone string. These
// formats have no magic or intrinsic length and always remain probable.
function textItem(bytes: Uint8Array, offset: number, budget: { left: number; limited: boolean }): ContentItem | undefined {
  const ceiling = Math.min(bytes.length, offset + textLimit, offset + budget.left);
  let end = offset;
  while (end < ceiling) {
    const b = bytes[end];
    if (b === 255 || b === 127 || (b < 32 && b !== 9 && b !== 10 && b !== 13)) break;
    end++;
  }
  budget.left -= end - offset;
  if (end - offset < 5) return;
  const text = latin.decode(bytes.subarray(offset, end));
  let length: number;
  let kind: ResourceKind;
  if (/^<(?:!doctype\s+html|html)\b/i.test(text)) {
    kind = 'html';
    const closing = /<\/html\s*>/i.exec(text);
    length = closing ? closing.index + closing[0].length : 0;
  } else if (/^(?:<\?xml[^>]*>\s*)?<svg\b/i.test(text)) {
    kind = 'svg';
    const opening = /<svg\b[^>]*>/i.exec(text);
    const closing = /<\/svg\s*>/i.exec(text);
    length = opening?.[0].endsWith('/>') ? opening.index + opening[0].length
      : closing ? closing.index + closing[0].length : 0;
  } else if (text.startsWith('-----BEGIN CERTIFICATE-----')) {
    kind = 'certificate';
    length = certificateLength(text);
  } else if (text[0] === '{' || text[0] === '[') {
    kind = 'json';
    length = jsonEnd(text);
    if (!length && end === ceiling && ceiling < bytes.length) budget.limited = true;
    // Reject e.g. array subscripts embedded in a longer expression.
    if (length < 5 || (text[0] === '[' && offset && /[a-z0-9_$]/i.test(String.fromCharCode(bytes[offset - 1])))) return;
    JSON.parse(utf8.decode(bytes.subarray(offset, offset + length)));
    return { offset, length, kind, confidence: 'verified' };
  } else if (end === ceiling && ceiling < bytes.length) {
    budget.limited = true;
    return;
  } else if (script.test(text) && /[;)}]\s*$/.test(text)) {
    if (!/[=(]/.test(text)) return;
    kind = 'js';
    length = text.length;
  } else if (style.test(text) && /{[^{}:]+:[^{}]+}/.test(text) && /}\s*$/.test(text)) {
    kind = 'css';
    length = text.length;
  } else return;
  if (!length) {
    if (end === ceiling && ceiling < bytes.length) budget.limited = true;
    return;
  }
  utf8.decode(bytes.subarray(offset, offset + length)); // require a complete UTF-8 range
  return { offset, length, kind, confidence: 'probable' };
}

function compressedType(bytes: Uint8Array) {
  const kind = binaryKind(bytes, 0);
  if (kind) return kind.toUpperCase();
  const head = latin.decode(bytes.subarray(0, 256)).trimStart();
  if (/^<(?:!doctype\s+html|html)\b/i.test(head)) return 'HTML';
  if (/^<svg\b/i.test(head)) return 'SVG';
  if (script.test(head)) return 'JS';
  if (style.test(head)) return 'CSS';
}

// Scan byte-aligned signatures first so text inside a ZIP or a raster image
// cannot masquerade as a separate file. All offsets refer to the input view.
export async function scanResources(
  bytes: Uint8Array, signal: AbortSignal, onProgress?: (fraction: number) => void,
): Promise<{ items: ContentItem[]; limited: boolean }> {
  signal.throwIfAborted();
  if (bytes.length > 64 * 1024 * 1024) throw RangeError('image');
  const items: ContentItem[] = [];
  let limited = false;
  let lastYield = performance.now();
  async function progress(fraction: number) {
    onProgress?.(fraction);
    if (performance.now() - lastYield >= 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
    signal.throwIfAborted();
  }

  // A stream of individually small ZIPs must not trigger unbounded work.
  let archiveEntries = 256;
  let archiveBytes = 16 * 1024 * 1024;
  function charge(size: number) {
    archiveBytes -= size;
    if (--archiveEntries < 0 || archiveBytes < 0) throw RangeError('resource');
  }
  let next = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (i >= next) {
      await progress(i / (2 * bytes.length));
      next = i + chunkSize;
    }
    const kind = binaryKind(bytes, i);
    if (!kind) continue;
    if (items.length >= 128) { limited = true; break; }
    const source = bytes.subarray(i, i + resourceLimit);
    try {
      let length: number;
      let detail: string | undefined;
      if (kind === 'gzip') {
        length = gzipLength(source);
        charge(new DataView(source.buffer, source.byteOffset, length).getUint32(length - 4, true));
        detail = compressedType(await inflateResource(source.subarray(0, length), signal));
      } else if (kind === 'zip') length = await zipLength(source, signal, charge);
      else ({ length, detail } = kind === 'png' ? png(source) : kind === 'gif' ? gif(source) : jpeg(source));
      items.push({ kind, offset: i, length, detail, confidence: 'verified' });
      i += length - 1;
    } catch (error) {
      signal.throwIfAborted();
      if ((error instanceof RangeError && error.message === 'resource') || source.length === resourceLimit) limited = true;
      items.push({ kind, offset: i, length: 0, confidence: 'possible' });
    }
  }

  const binary = items.filter(item => item.length);
  const budget = { left: 16 * 1024 * 1024, limited: false };
  let index = 0;
  let covered = 0;
  // The overlap accommodates markers at a chunk boundary. For CSS and JS,
  // anchor on a non-text byte and preserve the original string boundaries.
  const signature = /<(?:!doctype\s{1,8}html|html|svg|\?xml)\b|-----BEGIN CERTIFICATE-----|\{\s{0,8}"|\[\s{0,8}["{0-9tfn-]/;
  const strings = [script, style].map(pattern => pattern.source.slice(1)).join('|');
  const marker = new RegExp(signature.source + '|(?:^|[^\\x20-\\x7e])(' + strings + ')', 'gi');
  for (let start = 0; start < bytes.length; start += chunkSize) {
    await progress(0.5 + start / (2 * bytes.length));
    const base = Math.max(0, start - 1);
    const text = latin.decode(bytes.subarray(base, start + chunkSize + 160));
    for (const match of text.matchAll(marker)) {
      const offset = base + match.index + match[0].length - (match[1] ?? match[0]).length;
      if (offset < start || offset < covered || offset >= start + chunkSize) continue;
      while (index < binary.length && binary[index].offset + binary[index].length <= offset) index++;
      if (index < binary.length && binary[index].offset <= offset) continue;
      if (items.length >= 128 || budget.left <= 0) { limited = true; break; }
      try {
        const item = textItem(bytes, offset, budget);
        if (!item || (index < binary.length && offset + item.length > binary[index].offset)) continue;
        items.push(item);
        covered = offset + item.length;
      } catch { /* Invalid UTF-8, JSON or certificate. Continue at the next marker. */ }
    }
    if (items.length >= 128 || budget.left <= 0) {
      if (start + chunkSize < bytes.length) limited = true;
      break;
    }
  }
  await progress(1);
  return { items: items.sort((a, b) => a.offset - b.offset), limited: limited || budget.limited };
}
