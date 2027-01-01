import type { OfflineImage } from '../services/deviceBackend';
import { inspectEspBinary } from './espBinary';

// Use only ranges from a validated table. A short slot may still contain a
// complete, checksummed application (common for merged firmware downloads).
export async function imageHealth(image: OfflineImage) {
  const { bytes, table, boot } = image;
  const { ota } = await image.reader.readApplications();
  const slots = table.entries.filter(p => p.type === 0);
  const expected = ota.status === 'selected' ? slots.find(p => p.offset === ota.offset)
    : ota.status === 'unavailable' ? undefined
    : slots.find(p => p.subtype === 0) ?? slots.find(p => p.subtype === 0x10);
  const loader = boot && await inspectEspBinary(bytes.subarray(boot.offset, table.tableOffset));
  const apps = [];
  for (const p of slots) {
    const part = bytes.subarray(p.offset, p.offset + p.size);
    const binary = p.encrypted ? undefined : await inspectEspBinary(part);
    const status = !part.length ? 'imageLab.missing' : p.encrypted ? 'imageLab.encrypted'
      : binary?.role === 'bootloader' ? 'imageLab.wrongRole'
      : binary ? 'binaryUx.' + binary.integrity
      : part.length < p.size ? 'imageLab.partial'
      : part.every(b => b === 255) ? 'imageLab.erased' : 'binaryUx.incomplete';
    apps.push({ p, binary, status });
  }
  const targets = new Set(apps.flatMap(a => a.binary ? [a.binary.id] : []));
  if (loader) targets.add(loader.id);
  const bootStatus = !boot ? 'imageUx.noBoot' : !loader ? 'binaryUx.incomplete'
    : loader.role === 'application' ? 'imageLab.wrongRole' : 'binaryUx.' + loader.integrity;
  return { expected, ota, apps, loader, bootStatus, conflict: targets.size > 1 };
}
