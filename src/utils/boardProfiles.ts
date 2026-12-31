export interface BoardProfile {
  id: string;
  name: string;
  baud: number;
  manual: boolean;
}

const key = 'espconnect.board-profiles.v1';
const validId = /^[A-Za-z0-9-]+\/[0-9a-f]{12}$/;

export function boardId(chip: string, mac?: string | null) {
  const id = chip + '/' + mac?.replace(/[:-]/g, '').toLowerCase();
  return validId.test(id) && !/\/(?:0{12}|f{12})$/.test(id) ? id : '';
}

export function profilesFor(accepted: readonly number[]) {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(data)) return [];
    return data.filter((p): p is BoardProfile => !!p && typeof p.id === 'string' && validId.test(p.id) &&
      typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 40 &&
      accepted.includes(p.baud) && typeof p.manual === 'boolean');
  } catch { return []; }
}

export function storeProfiles(profiles: BoardProfile[]) {
  try {
    if (!profiles.length) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(profiles));
    return true;
  } catch { return false; }
}
