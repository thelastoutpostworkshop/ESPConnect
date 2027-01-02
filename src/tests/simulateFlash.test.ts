import { expect, it } from 'vitest';
import { simulateFlash } from '../utils/simulateFlash';

const parts = ['nvs', 'factory', 'data'].map((baseLabel,i) => ({ baseLabel, offset: i * 4096, size: 4096 }));
const writes = [{ offset: 4096, length: 250 }, { offset: 4346, length: 3846 }];
it('distinguishes batch writes, preserved bytes and partial overwrites', () => {
  expect(simulateFlash(parts, writes, writes)).toEqual([
    { status: 'preserved', names: ['nvs','data'] }, { status: 'replaced', names: ['factory'] },
  ]);
  const edge = [{ offset: 4094, length: 3 }];
  expect(simulateFlash(parts, edge, edge)[0]).toEqual({ status: 'partial', names: ['nvs','factory'] });
  expect(simulateFlash(parts, edge, [])[0].status).toBe('partialErase');
});
it('shows full erase, erase-first, and restore separately', () => {
  const full = [{ offset: 0, length: 12288 }];
  expect(simulateFlash(parts, full, writes)[0]).toEqual({ status: 'erased', names: ['nvs','data'] });
  expect(simulateFlash(parts, full, [])[0].names).toHaveLength(3);
  expect(simulateFlash(parts, full, full)[0].status).toBe('replaced');
});
