import { shallowRef, watch, type Ref } from 'vue';
import type { MonitorRecording } from '../types/serial-monitor';

export const MONITOR_RECORDING_LIMIT = 16 * 1024 * 1024;

// Capture incoming bytes before text decoding, display filtering and truncation.
// Keep the payload outside reactive state, logs and persistent browser storage.
export function useMonitorRecording(monitorActive: Ref<boolean>, download: (name: string, bytes: Uint8Array) => void) {
  const state = shallowRef<MonitorRecording>({ active: false, size: 0 });
  let buffer: Uint8Array | null = null;
  let length = 0;
  let fileName = '';

  function start() {
    if (!monitorActive.value || buffer) return;
    buffer = new Uint8Array(MONITOR_RECORDING_LIMIT);
    fileName = 'serial-' + new Date().toISOString().replace(/[:.]/g, '-') + '.log';
    state.value = { active: true, size: 0 };
  }

  function stop() {
    if (!state.value.active) return;
    if (!length) buffer = null;
    state.value = { active: false, size: length };
  }

  function append(chunk: Uint8Array) {
    if (!buffer || !state.value.active) return;
    const part = chunk.subarray(0, buffer.length - length);
    buffer.set(part, length);
    length += part.length;
    if (length === buffer.length) stop();
  }

  function save() {
    if (buffer && !state.value.active) download(fileName, buffer.subarray(0, length));
  }

  function discard() {
    if (state.value.active) return;
    buffer = null;
    length = 0;
    state.value = { active: false, size: 0 };
  }

  // Stop on EOF and disconnection as well as Stop. Keep the bytes available
  // for an explicit download without ever appending data from another board.
  watch(monitorActive, active => {
    if (!active) stop();
  }, { flush: 'sync' });

  return { state, start, stop, append, save, discard };
}
