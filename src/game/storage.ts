import { SavePayload, SaveSlotMeta } from './types';

export const SAVE_VERSION = 1;
export const SAVE_SLOTS = ['slot_1', 'slot_2', 'slot_3', 'autosave'] as const;
const PREFIX = 'project_eclipse_save_';
const BACKUP_SUFFIX = '_backup';

export function computeChecksum(raw: string): number {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function serializeSave(payload: Omit<SavePayload, 'checksum' | 'version'>): string {
  const body = JSON.stringify({ ...payload, version: SAVE_VERSION });
  const checksum = computeChecksum(body);
  return JSON.stringify({ body, checksum });
}

export function parseSave(raw: string | null): SavePayload | null {
  if (!raw) return null;
  try {
    const envelope = JSON.parse(raw) as { body?: string; checksum?: number };
    if (!envelope.body || typeof envelope.checksum !== 'number') return null;
    if (computeChecksum(envelope.body) !== envelope.checksum) return null;
    const parsed = JSON.parse(envelope.body) as Omit<SavePayload, 'checksum'>;
    if (parsed.version !== SAVE_VERSION || !parsed.player || !parsed.world) return null;
    return { ...parsed, checksum: envelope.checksum };
  } catch {
    return null;
  }
}

export function writeSaveSlot(
  slotId: string,
  payload: Omit<SavePayload, 'checksum' | 'version'>
): boolean {
  try {
    const key = PREFIX + slotId;
    const prev = localStorage.getItem(key);
    if (prev && parseSave(prev)) {
      localStorage.setItem(key + BACKUP_SUFFIX, prev);
    }
    localStorage.setItem(key, serializeSave(payload));
    return true;
  } catch {
    return false;
  }
}

export function readSaveSlot(slotId: string): SavePayload | null {
  try {
    const key = PREFIX + slotId;
    const primary = parseSave(localStorage.getItem(key));
    if (primary) return primary;

    // Automatic recovery from interrupted/corrupted save using verified backup
    const backup = parseSave(localStorage.getItem(key + BACKUP_SUFFIX));
    if (backup) {
      return {
        ...backup,
        meta: { ...backup.meta, recoveredFromBackup: true },
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function deleteSaveSlot(slotId: string): void {
  try {
    localStorage.removeItem(PREFIX + slotId);
    localStorage.removeItem(PREFIX + slotId + BACKUP_SUFFIX);
  } catch {
    // ignore storage errors
  }
}

export function listSaveSlotMetas(): Array<SaveSlotMeta | null> {
  return SAVE_SLOTS.map((slotId) => {
    const s = readSaveSlot(slotId);
    return s ? s.meta : null;
  });
}
