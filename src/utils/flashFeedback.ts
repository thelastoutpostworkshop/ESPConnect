import type { FlashPartitionOption } from '../types/flash-firmware';

export function affectedFlash(partitions: readonly FlashPartitionOption[], offset: number, length: number) {
  const hex = (n: number) => '0x' + n.toString(16).toUpperCase();
  const end = offset + length;
  return {
    range: hex(offset) + ' – ' + hex(end - 1),
    names: partitions.filter(part => part.offset < end && part.offset + part.size > offset)
      .map(part => part.baseLabel.replace(/[\x00-\x1f]/g, ' ') + ' (' + hex(part.offset) + ')'),
  };
}

// Estimate from actual transferred bytes, excluding port setup. A retry can
// rewind the counter, in which case the previous sample is no longer valid.
export function transferMeter() {
  let start = 0;
  let baseline = -1;
  let previous = 0;
  return (completed: number, total: number, now = performance.now()) => {
    if (baseline < 0 || completed < previous) {
      start = now;
      baseline = completed;
    }
    previous = completed;
    const elapsed = (now - start) / 1000;
    if (elapsed < 0.5 || completed <= baseline || completed >= total) return;
    const rate = (completed - baseline) / elapsed;
    return { speed: (rate / 1024).toFixed(1), seconds: Math.ceil((total - completed) / rate) };
  };
}
