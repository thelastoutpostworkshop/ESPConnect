import { scanVolumes } from '../../tools/espstubContents';
import type { ScanUpdate } from './imageContents';

// Each scan owns its worker. Terminating it also interrupts synchronous
// filesystem parsing. The caller keeps its original image buffer.
function send(message: ScanUpdate) {
  self.postMessage(message);
}

self.onmessage = async ({ data: bytes }: MessageEvent<Uint8Array>) => {
  const { signal } = new AbortController();
  try {
    const volumes = await scanVolumes(bytes, signal, progress => send({ progress }));
    send({ result: volumes });
  } catch {
    send({ failed: true });
  }
};
