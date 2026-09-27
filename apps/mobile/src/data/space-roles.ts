import Storage from 'expo-sqlite/kv-store';

/**
 * Shared spaces where this device is a read-only member. Not a secret: the
 * server is what refuses a read-only member's uploads; this only makes the
 * app open the space read-only (and say so) instead of failing on sync.
 */
const KEY = 'siena.spaces.readonly';

export function readOnlySpaces(): string[] {
  try {
    return JSON.parse(Storage.getItemSync(KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export function setSpaceReadOnly(workspaceId: string, readOnly: boolean): boolean {
  const set = new Set(readOnlySpaces());
  const before = set.has(workspaceId);
  if (readOnly) set.add(workspaceId);
  else set.delete(workspaceId);
  Storage.setItemSync(KEY, JSON.stringify([...set]));
  return before !== readOnly;
}
