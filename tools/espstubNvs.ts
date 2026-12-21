import type { NvsEntry, NvsPartition } from '../../ESPStub/client/src/assembly';
import { ENTRY_STATE_LABELS, hexPreview, stringifyPreview, type NvsEntryInfo } from '../src/lib/nvs/nvsParser';
import type { NvsReadResult } from '../src/services/deviceBackend';

function displayEntry({ namespace, key, type, value, length, location }: NvsEntry): NvsEntryInfo {
  if (value === undefined || !location) throw new Error('Incomplete NVS entry');
  const valuePreview = value instanceof Uint8Array
    ? `blob[${length}] ${hexPreview(value)}`
    : type === 'string' ? stringifyPreview(String(value)) : String(value);

  // ESPStub only releases entries after verifying the entire partition. Keep
  // previews and locations in the view, without retaining the full payloads.
  return { namespace, key, type, length, valuePreview, location, crcOk: true };
}

export function nvsDetails(partition: NvsPartition): NvsReadResult {
  const { status } = partition;
  if (status !== 'ok' && status !== 'empty') {
    return { status: status === 'corrupt' || status === 'unsupported' ? status : 'unavailable' };
  }

  const versions = new Set(partition.pages.map(page => page.version).filter(v => v !== undefined));
  const [version] = versions;
  const pages = partition.pages.map(page => {
    if (page.entryStates?.length !== 126) throw new Error('Incomplete NVS page layout');
    return {
      index: page.index,
      state: page.state === 'blank' ? 'UNINITIALIZED' : page.state.toUpperCase(),
      seq: page.sequence ?? null,
      valid: true,
      errors: [],
      entryStates: page.entryStates.map(state => ENTRY_STATE_LABELS[state]),
      entryCounts: { written: page.written, erased: page.erased, empty: page.empty, illegal: page.illegal },
    };
  });
  const entries = partition.entries.map(displayEntry).sort((a, b) =>
    a.namespace.localeCompare(b.namespace) || a.key.localeCompare(b.key) || a.type.localeCompare(b.type),
  );
  return {
    status: 'ok',
    result: {
      version: versions.size === 1 && (version === 1 || version === 2) ? version : null,
      namespaces: partition.namespaces,
      entries,
      pages,
      warnings: [],
      errors: [],
    },
  };
}
