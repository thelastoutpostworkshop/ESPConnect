import { espCrc32 } from '../../ESPStub/client/src/crc32';
import { fatVolume } from '../../ESPStub/client/src/fs-signatures';
import { blockSize } from '../../ESPStub/client/src/fs-types';
import { parseNvs } from '../../ESPStub/client/src/nvs';
import type { ContentItem, VolumeKind } from '../src/utils/imageContents';
import { littlefsSize } from '../src/utils/imageRecovery';
import { standaloneVolume } from './espstubVolume';

const maxBytes = 64 * 1024 * 1024;
const maxVolume = 16 * 1024 * 1024;
const maxProbes = 128;
const pages = [256, 512, 1024];

type Probe = Pick<ContentItem, 'offset' | 'length' | 'detail'> & {
  kind: VolumeKind;
  weak?: boolean;
  wearLevelled?: boolean;
};

// The signature is in the lookup page, not at the beginning of the disk.
// Either a constant or a descending block count is XORed with the page size.
// Three matching blocks reduce chance matches in code and lookup tables.
function spiffs(view: DataView, at: number) {
  const raw = view.getUint16(at, true);
  const second = view.getUint16(at + blockSize, true);
  if (raw === second) {
    if (raw !== 0x429 && raw !== 0x729 && raw !== 0x129) return;
  } else if ((raw ^ second) % 2 === 0) return;

  let best: { probe: Probe; next: number; blocks: number } | undefined;
  for (const page of pages) {
    const offset = at + 4 - page;
    if (offset < 0) continue;
    const magic = 0x529 ^ page;
    const code = (i: number) => view.getUint16(at + i * blockSize, true) ^ magic;
    const blocks = raw ^ magic;
    if (blocks > maxVolume / blockSize || (blocks > 0 && blocks < 3)) continue;
    if (code(1) !== (blocks ? blocks - 1 : 0) || code(2) !== (blocks ? blocks - 2 : 0)) continue;
    if (offset >= blockSize && code(-1) === (blocks ? blocks + 1 : 0)) continue;
    // A prefix of a long disk can also match the entire countdown of a
    // shorter disk with another page size. Even if the larger disk is cut
    // short, never verify the smaller alias when its run continues.
    let matched = 3;
    while ((!blocks || matched < blocks) && at + matched * blockSize + 2 <= view.byteLength &&
        code(matched) === (blocks ? blocks - matched : 0)) matched++;
    const next = at + matched * blockSize;
    const length = matched * blockSize;
    const complete = (!blocks || blocks === matched) && offset + length <= view.byteLength;
    if (!best || next > best.next || (next === best.next && complete)) {
      best = { probe: { kind: 'spiffs', offset, length: complete ? length : 0 }, next, blocks };
    } else if (next === best.next && !best.probe.length) {
      // With two equally plausible truncated runs the exact start is uncertain.
      best.probe.weak = true;
      if (blocks < best.blocks) {
        best.blocks = blocks;
        best.probe.offset = offset;
      }
    }
  }
  return best;
}

function fat(view: DataView, offset: number): Probe | undefined {
  // Validate the boot record independently of the available length so a
  // truncated image can still be reported without making it exportable.
  const disk = fatVolume(view, offset, Number.MAX_SAFE_INTEGER);
  if (!disk) return;
  const sectors = view.getUint16(offset + 19, true) || view.getUint32(offset + 32, true);
  const length = sectors * disk.sectorBytes;
  if (disk.bits !== 32) return { kind: 'fatfs', offset, length, detail: 'FAT' + disk.bits };

  const { fatStart, media } = disk;
  const root = view.getUint32(offset + 44, true);
  const rootEntry = fatStart + root * 4;
  const masked = (at: number) => view.getUint32(at, true) & 0x0fffffff;
  // FAT32 detection only. Geometry and reserved FAT values are insufficient
  // to validate directory trees and file chains with the FAT12/16 reader.
  const allocated = rootEntry + 4 <= view.byteLength && masked(fatStart) === (0x0fffff00 | media)
    && (masked(fatStart + 4) & 0x03ffffff) === 0x03ffffff && masked(rootEntry) >= 2;
  return { kind: 'fat32', offset, length, weak: !allocated };
}

function wearLevelled(view: DataView, at: number): Probe | undefined {
  const word = (pos: number) => view.getUint32(pos, true);
  if (word(at + 8) !== blockSize || word(at + 12) !== blockSize || word(at + 20) !== 16) return;
  const declared = word(at + 4);
  if (declared % blockSize || declared < 5 * blockSize || declared > maxVolume + 2 * blockSize) return;
  // ESP-IDF's pristine safe-mode generator can omit the last two logical
  // blocks. Recover the physical extent from a checksummed journal header.
  const span = Math.ceil((64 + 16 * (declared / blockSize)) / blockSize);
  let length = declared;
  for (const copy of [1, 2]) {
    const state = at - copy * span * blockSize;
    if (state < 0 || word(state) || word(state + 20) !== blockSize || word(state + 24) !== 2) continue;
    const header = new Uint8Array(view.buffer, view.byteOffset + state, 60);
    if (espCrc32(header) !== word(state + 60)) continue;
    if ((word(state + 4) + 2 * span + 3) * blockSize === declared) length -= 2 * blockSize;
    break;
  }
  const offset = at + blockSize - length;
  if (offset >= 0) return { kind: 'fatfs', offset, length, wearLevelled: true, detail: 'WL' };
}

async function verify(probe: Probe, data: Uint8Array): Promise<ContentItem | undefined> {
  const { kind, offset, length } = probe;
  if (kind === 'nvs') {
    // A run of initialized pages can be identified without claiming the
    // surrounding erased space or retaining any keys and values.
    const { status } = parseNvs(data);
    if (status === 'ok' || status === 'empty') return { kind, offset, length, confidence: 'verified' };
    return;
  }
  // Use the same full tree and file-chain validation as Open Image.
  const volume = await standaloneVolume(data);
  if (!volume || volume.detectedFilesystem !== kind) return;
  const detail = volume.fatBits ? 'FAT' + volume.fatBits + (probe.wearLevelled ? ' · WL' : '') : volume.diskVersion;
  return { kind, offset, length, confidence: 'verified', ...(detail && { detail }) };
}

export async function scanVolumes(
  bytes: Uint8Array,
  signal: AbortSignal,
  onProgress?: (fraction: number) => void,
): Promise<{ items: ContentItem[]; limited: boolean }> {
  signal.throwIfAborted();
  if (bytes.length > maxBytes) throw RangeError('Image too large');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const probes: Probe[] = [];
  // A later block in a long SPIFFS disk can masquerade as a smaller disk
  // with different page geometry. Suppress only the same magic position.
  const spiffsEnd = new Uint32Array(blockSize);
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
  const little = (p: number) => p >= 0 && p + 16 <= bytes.length &&
    view.getUint32(p + 4) === 0xf00ffff7 && view.getUint32(p + 8) === 0x6c697474 && view.getUint32(p + 12) === 0x6c656673;
  const nvs = (p: number) => p >= 0 && p + 32 <= bytes.length &&
    (bytes[p] === 0xfe || bytes[p] === 0xfc || bytes[p] === 0xf8) &&
    (view.getUint32(p, true) >>> 8) === 0xffffff && bytes[p + 8] >= 0xfe &&
    espCrc32(bytes.subarray(p + 4, p + 28)) === view.getUint32(p + 28, true);

  // Examine every byte, including unaligned resources inside an app segment.
  // Record candidates first, since the authoritative WL config follows the FAT.
  for (let at = 0; at < bytes.length; at++) {
    if ((at & 0x7ffff) === 0) await progress(0.75 * at / bytes.length);
    const b = bytes[at];
    let probe: Probe | undefined;
    if (b === 0x6c && little(at - 8) && !little(at - 8 - blockSize)) {
      const offset = at - 8;
      const pair = little(offset + blockSize);
      const size = (p: number) => p + blockSize <= bytes.length ? littlefsSize(view, p) : undefined;
      const length = size(offset) ?? (pair ? size(offset + blockSize) : undefined);
      probe = { kind: 'littlefs', offset, length: length ?? 0, weak: !pair || !length };
    } else if ((b === 0xfe || b === 0xfc || b === 0xf8) && nvs(at) && !nvs(at - blockSize)) {
      let end = at + blockSize;
      while (nvs(end)) end += blockSize;
      probe = { kind: 'nvs', offset: at, length: end - at };
    } else if ((b === 0xe8 || b === 0xe9 || b === 0xeb) && at + 512 <= bytes.length) {
      probe = fat(view, at);
    } else if (b === 0x10 && at >= 9 && at + 27 <= bytes.length) {
      probe = wearLevelled(view, at - 9);
    }
    // SPIFFS leaves a gap of erased bytes between the object lookup
    // entries and magic. Repeated code words alone can match the count.
    if (!probe && at >= 252 && at + 2 * blockSize + 2 <= bytes.length &&
        bytes[at + 1] <= 0x17 && at >= spiffsEnd[at % blockSize] &&
        view.getUint32(at - 4) === 0xffffffff && view.getUint32(at + blockSize - 4) === 0xffffffff) {
      const run = spiffs(view, at);
      if (run) {
        probe = run.probe;
        spiffsEnd[at % blockSize] = run.next;
      }
    }
    if (!probe) continue;
    if (probes.length === maxProbes) {
      limited = true;
      break;
    }
    probes.push(probe);
  }

  let budget = 2 * maxBytes;
  probes.sort((a, b) => a.offset - b.offset || b.length - a.length);
  for (const [i, probe] of probes.entries()) {
    await progress(0.75 + 0.25 * i / probes.length);
    const { kind, offset, length, detail } = probe;
    // A spare block can retain a stale FAT, even if the WL journal is corrupt.
    if ((kind === 'fatfs' || kind === 'fat32') && !probe.wearLevelled &&
        probes.some(p => p.wearLevelled && p.offset <= offset && offset < p.offset + p.length)) continue;
    if (kind === 'fat32' && items.some(p => p.kind === kind && p.offset +
        view.getUint16(p.offset + 50, true) * view.getUint16(p.offset + 11, true) === offset)) continue;
    const complete = offset + length <= bytes.length;
    let result: ContentItem | undefined;
    if (length && !probe.weak && kind !== 'fat32' && complete && length % blockSize === 0) {
      if (length > maxVolume || length > budget) limited = true;
      else {
        budget -= length;
        try {
          result = await verify(probe, bytes.subarray(offset, offset + length));
        } catch {
          // A malformed volume must not prevent inspection of later candidates.
          signal.throwIfAborted();
        }
      }
    }
    items.push(result ?? {
      kind, offset, length: complete && !probe.weak ? length : 0,
      confidence: probe.weak ? 'possible' : 'probable', ...(detail && { detail }),
    });
  }
  await progress(1);
  return { items, limited };
}
