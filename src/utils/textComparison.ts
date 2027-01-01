import { decodeText } from './filesystemTools';

// A bounded comparison even for large uploads. For text, highlight the range between
// the first and last change without building a quadratic line/character diff table.
export function compareFiles(before: Uint8Array, after: Uint8Array) {
  const offset = before.findIndex((byte, i) => byte !== after[i]);
  const difference = offset >= 0 ? offset : before.length === after.length ? null : before.length;
  const left = decodeText(before);
  const right = decodeText(after);

  let start = 0;
  let suffix = 0;
  if (left !== undefined && right !== undefined && difference !== null) {
    const limit = Math.min(left.length, right.length);
    while (start < limit && left[start] === right[start]) start++;
    // Never split a surrogate pair across separate DOM text nodes.
    if (start && /[\ud800-\udbff]/.test(left[start - 1])) start--;
    while (suffix < limit - start && left.at(-suffix - 1) === right.at(-suffix - 1)) suffix++;
    if (suffix && /[\udc00-\udfff]/.test(left[left.length - suffix])) suffix--;
  }
  const side = (bytes: Uint8Array, text?: string) => {
    if (text === undefined) return { size: bytes.length };
    const end = text.length - suffix;
    const comparable = left !== undefined && right !== undefined && difference !== null;
    return {
      size: bytes.length,
      prefix: comparable ? text.slice(0, start) : text,
      changed: comparable ? text.slice(start, end) : '',
      suffix: comparable ? text.slice(end) : '',
    };
  };
  return { difference, sides: [side(before, left), side(after, right)] };
}
