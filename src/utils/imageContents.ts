export type VolumeKind = 'littlefs' | 'spiffs' | 'fatfs' | 'fat32' | 'nvs';
export type ResourceKind = 'html' | 'css' | 'js' | 'png' | 'jpeg' | 'gif' | 'svg' | 'json' | 'gzip' | 'zip' | 'certificate';

export interface ContentItem {
  kind: VolumeKind | ResourceKind;
  offset: number;
  /** Zero if the scanner can identify only the start. */
  length: number;
  confidence: 'verified' | 'probable' | 'possible';
  detail?: string;
}

export type ScanResult = { items: ContentItem[]; limited: boolean };
export type ScanUpdate = { progress: number } | { result: ScanResult } | { failed: true };

export function scanContents(bytes: Uint8Array, signal: AbortSignal, progress: (fraction: number) => void) {
  return new Promise<ScanResult>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./imageContents.worker.ts', import.meta.url), { type: 'module' });
    function close() {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
    function abort() {
      close();
      reject(signal.reason);
    }
    function fail() {
      close();
      reject(Error('Image scan failed'));
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<ScanUpdate>) => {
      if ('failed' in data) fail();
      else if ('progress' in data) progress(data.progress);
      else {
        close();
        resolve(data.result);
      }
    };
    try {
      // Transfer only the copy, even if bytes is a view into a larger backup.
      const copy = new Uint8Array(bytes);
      worker.postMessage(copy, [copy.buffer]);
    } catch { fail(); }
  });
}
