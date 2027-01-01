import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { readFilesystem } from '../../ESPStub/client/src/filesystem';
import { filesystemEditor, filesystemView } from './espstubFilesystem';
import { createFatfs } from './espstubFatfs';
import { createSpiffs } from './espstubSpiffs';
import { createLittlefs } from './espstubLittlefs';
import { planVolumeOperation } from '../src/utils/volumeTools';

const size = 0x20000;
for (const [label, format, image] of [
  ['LittleFS 2.0', 'littlefs', createLittlefs(size, '2.0')], ['LittleFS 2.1', 'littlefs', createLittlefs(size, '2.1')],
  ['FAT12', 'fatfs', createFatfs(size, 12)], ['SPIFFS', 'spiffs', createSpiffs(size)],
] as const) {
  it('stages creation, recursive copy and move on ' + label, async () => {
    vi.stubGlobal('fetch', async (source: string | URL) => {
      const wasm = new URL('../src/wasm/littlefs/littlefs.wasm', import.meta.url);
      if (new URL(source).href !== wasm.href) throw new Error('Unexpected WASM asset');
      return new Response(readFileSync(wasm), { headers: { 'Content-Type': 'application/wasm' } });
    });
    try {
      const volume = await readFilesystem(size,
        async i => image.slice(i * 4096, (i + 1) * 4096), [], format, true);
      const initial = filesystemView(volume, size);
      const commit = vi.fn<Parameters<typeof filesystemEditor>[4]>();
      const editor = filesystemEditor(format, 0x10000, image, initial, commit);
      const seed = { kind: 'write', path: '/a/sub/data.bin', bytes: Uint8Array.of(255, 0, 200) } as const;
      let view = await editor.stage(format === 'spiffs' ? [seed] : [
        { kind: 'mkdir', path: '/a' }, { kind: 'mkdir', path: '/a/sub' }, seed,
      ]);
      const cfg = '{"test":1}';
      view = await editor.stage(planVolumeOperation(view.entries, view.cachedFiles, format,
        { kind: 'newFile', folder: '/a', name: 'cfg.json', text: cfg }));
      view = await editor.stage(planVolumeOperation(view.entries, view.cachedFiles, format,
        { kind: 'copy', source: '/a', folder: '/', name: 'dup' }));
      view = await editor.stage(planVolumeOperation(view.entries, view.cachedFiles, format,
        { kind: 'move', source: '/dup', folder: '/a', name: 'other' }));
      expect(view.cachedFiles.get('/a/other/sub/data.bin')).toEqual(seed.bytes);
      expect(view.cachedFiles.get('/a/sub/data.bin')).toEqual(seed.bytes);
      expect(new TextDecoder().decode(view.cachedFiles.get('/a/other/cfg.json'))).toBe(cfg);
      expect(view.cachedFiles.size).toBe(4);
      expect(Buffer.from(editor.backup()).equals(image)).toBe(true);
      expect(commit).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
}
