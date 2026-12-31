import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { MONITOR_RECORDING_LIMIT, useMonitorRecording } from '../composables/useMonitorRecording';

function setup() {
  const active = ref(false);
  const download = vi.fn();
  const recording = useMonitorRecording(active, download);
  return { recording, active, download };
}

describe('serial monitor recording', () => {
  it('records only opted-in raw bytes and isolates disconnects from future sessions', () => {
    const { recording, active, download } = setup();
    recording.start();
    active.value = true;
    recording.append(Uint8Array.of(99));
    recording.save();
    expect(download).not.toHaveBeenCalled();
    recording.start();
    const firstChunk = Uint8Array.of(0, 0xff, 0xe2);
    recording.append(firstChunk);
    firstChunk.fill(0);
    recording.append(Uint8Array.of(0x98, 0x83, 0x0d, 0x0a));
    active.value = false;
    expect(recording.state.value).toEqual({ active: false, size: 7 });
    active.value = true;
    recording.start();
    recording.append(Uint8Array.of(99));
    recording.save();
    expect(download).toHaveBeenCalledWith(expect.stringMatching(/^serial-.*\.log$/),
      Uint8Array.of(0, 0xff, 0xe2, 0x98, 0x83, 0x0d, 0x0a));
    recording.discard();
    recording.start();
    recording.append(Uint8Array.of(42));
    recording.stop();
    recording.save();
    expect(download).toHaveBeenLastCalledWith(expect.any(String), Uint8Array.of(42));
  });

  it('stops at the byte limit, preserving the beginning of the recording', () => {
    const { recording, active, download } = setup();
    active.value = true;
    recording.start();
    recording.append(Uint8Array.of(1, 2, 3));
    recording.append(new Uint8Array(MONITOR_RECORDING_LIMIT).fill(4));
    recording.append(Uint8Array.of(5));
    expect(recording.state.value).toEqual({ active: false, size: MONITOR_RECORDING_LIMIT });
    expect(download).not.toHaveBeenCalled();
    recording.save();
    const bytes = download.mock.calls[0][1];
    expect(bytes.length).toBe(MONITOR_RECORDING_LIMIT);
    expect([...bytes.slice(0, 4)]).toEqual([1, 2, 3, 4]);
    expect(bytes.at(-1)).toBe(4);
  });

  it('skips empty downloads and can restart without an explicit discard', () => {
    const { recording, active, download } = setup();
    active.value = true;
    recording.start();
    recording.stop();
    recording.save();
    expect(download).not.toHaveBeenCalled();
    recording.start();
    expect(recording.state.value.active).toBe(true);
  });
});
