import type { ContentItem } from './imageContents';
import type { LocalImage } from '../services/deviceBackend';
import { hex } from './firmware';
import { segmentRegion } from './segmentMemory';
import { readTransferVolume } from './imageTransfer';
import { gif, jpeg, png, inflateResource, zipLength } from './imageResourceFormats';

const labels: Record<ContentItem['kind'], string> = {
  littlefs: 'LittleFS', spiffs: 'SPIFFS', fatfs: 'FATFS', fat32: 'FAT32', nvs: 'NVS',
  html: 'HTML', css: 'CSS', js: 'JavaScript', json: 'JSON', png: 'PNG', gif: 'GIF',
  jpeg: 'JPEG', svg: 'SVG', gzip: 'GZIP', zip: 'ZIP', certificate: 'X.509 PEM',
};

export function contentTitle(item: ContentItem) {
  return [labels[item.kind], item.detail].filter(Boolean).join(' · ');
}

export function isVolume(item: ContentItem) {
  return ['littlefs', 'spiffs', 'fatfs', 'fat32', 'nvs'].includes(item.kind);
}

export function contentLocation(image: LocalImage | undefined, item: ContentItem) {
  const inside = (base: number, size: number) => item.offset >= base &&
    item.offset + Math.max(1, item.length) <= base + size;
  if (image?.kind === 'executable') {
    const { id, segments } = image.binary;
    const index = segments.findIndex(s => inside(s.offset, s.length));
    if (index < 0) return '';
    const region = segmentRegion(id, segments[index]);
    const memory = region === 'unknown' || region === 'padding' ? '' : region.replace('_', ' ') + ' · ';
    return memory + '#' + index;
  }
  if (image?.kind === 'backup') return image.table.entries.find(p => inside(p.offset, p.size))?.label ?? '';
  return '';
}

export function contentName(item: ContentItem) {
  // Keep active web formats inert by default even when opened after download.
  const ext = isVolume(item) ? 'bin' : item.kind === 'certificate' ? 'pem' : item.kind === 'gzip' ? 'gz'
    : ['html', 'svg', 'css', 'js'].includes(item.kind) ? item.kind + '.txt' : item.kind;
  return item.kind + '-' + hex(item.offset) + '.' + ext;
}

export function hasBytes(item: ContentItem, size: number) {
  return item.confidence !== 'possible' && item.length > 0 && item.offset >= 0 && item.offset + item.length <= size;
}

export function contentBytes(item: ContentItem, bytes: Uint8Array) {
  if (!hasBytes(item, bytes.length)) throw Error('Incomplete content');
  return bytes.subarray(item.offset, item.offset + item.length);
}

type Listing = { name: string; size?: number; data?: Uint8Array; type?: string };
export type ContentView =
  | { type: 'list'; entries: Listing[] }
  | { type: 'text'; text: string; clipped: boolean }
  | { type: 'raster'; blob: Blob }
  | { type: 'binary'; bytes: Uint8Array };

// Interpret raster formats only after container and pixel bounds checks.
// Text (including HTML, scripts and SVG) is displayed only via interpolation.
export function previewData(bytes: Uint8Array): ContentView {
  const signature = String.fromCharCode(...bytes.subarray(0, 8));
  const kind = signature === '\x89PNG\r\n\x1a\n' ? 'png' : /^GIF8[79]a/.test(signature) ? 'gif'
    : signature.startsWith('\xff\xd8\xff') ? 'jpeg' : undefined;
  if (kind) {
    if (bytes.length > 4 * 1024 * 1024) throw Error('Image too large');
    const info = { png, gif, jpeg }[kind](bytes);
    if (info.length !== bytes.length || info.width * info.height > 8192 * 1024 ||
        info.width > 8192 || info.height > 8192) throw Error('Image bounds');
    return { type: 'raster', blob: new Blob([new Uint8Array(bytes)], { type: 'image/' + kind }) };
  }
  const limit = 128 * 1024;
  const clipped = bytes.length > limit;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, limit), { stream: clipped });
    if (!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) return { type: 'text', text, clipped };
  } catch { /* Offer local hexadecimal inspection for non-UTF-8 files. */ }
  return { type: 'binary', bytes };
}

export async function openContent(item: ContentItem, source: Uint8Array,
  openImage: (file: File) => Promise<LocalImage>, signal: AbortSignal): Promise<ContentView> {
  signal.throwIfAborted();
  const bytes = contentBytes(item, source);
  if (isVolume(item)) {
    if (item.confidence !== 'verified') throw Error('Unverified filesystem');
    const image = await openImage(new File([new Uint8Array(bytes)], 'embedded.bin'));
    try {
      signal.throwIfAborted();
      if (image.kind === 'nvs' && item.kind === 'nvs') {
        const entries = (image.nvsKeys ?? []).map(({ namespace, key, type }) => ({ name: namespace + ' / ' + key, type }));
        return { type: 'list', entries };
      }
      if (image.kind !== 'filesystem' || image.format !== item.kind) throw Error('Unexpected format');
      const result = await readTransferVolume(image, 0, signal);
      const entries = Array.from(result.cachedFiles, ([name, data]) => ({ name, data, size: data.length }));
      return { type: 'list', entries };
    } finally {
      if ('reader' in image) await image.reader.close();
    }
  }
  if (item.kind === 'zip') {
    const entries: Listing[] = [];
    const length = await zipLength(bytes, signal, () => {}, (name, size) => entries.push({ name, size }));
    if (length !== bytes.length) throw Error('Archive boundary');
    return { type: 'list', entries };
  }
  return previewData(item.kind === 'gzip' ? await inflateResource(bytes, signal) : bytes);
}
