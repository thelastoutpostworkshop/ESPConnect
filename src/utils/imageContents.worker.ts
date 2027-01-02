import { scanVolumes } from '../../tools/espstubContents';
import { scanResources } from './imageResources';
import type { ScanUpdate } from './imageContents';

// Each scan owns its worker. Terminating it also interrupts synchronous
// filesystem parsing. The caller keeps its original image buffer.
function send(message: ScanUpdate) {
  self.postMessage(message);
}

self.onmessage = async ({ data: bytes }: MessageEvent<Uint8Array>) => {
  const { signal } = new AbortController();
  try {
    const volumes = await scanVolumes(bytes, signal, value => send({ progress: value / 2 }));
    const assets = await scanResources(bytes, signal, value => send({ progress: (1 + value) / 2 }));
    // Values in NVS may themselves look like JSON documents or web resources.
    // Only offer the NVS key inventory for those ranges.
    // A CRC-valid NVS header with a truncated last page protects the
    // remaining bytes even though no complete range is exportable.
    const protectedRanges = volumes.items.filter(i => i.kind === 'nvs');
    const items = assets.items.filter(i => !protectedRanges.some(p =>
      i.offset < (p.length ? p.offset + p.length : bytes.length) && i.offset + Math.max(i.length, 1) > p.offset));
    items.push(...volumes.items);
    items.sort((a, b) => a.offset - b.offset || b.length - a.length);
    send({ result: { items, limited: volumes.limited || assets.limited } });
  } catch {
    send({ failed: true });
  }
};
