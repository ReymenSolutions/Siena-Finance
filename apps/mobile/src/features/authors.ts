import { useEffect, useState } from 'react';
import { useSession } from '../data/session';

/**
 * «Who registered it» for rows of a shared space. Names are cached per user id
 * (they come from the local copy of the space, no network).
 */
const cache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

export function useAuthorName(createdBy: string): string | null {
  const session = useSession();
  const relevant = session.workspace?.kind === 'SHARED' && createdBy !== session.ctx?.userId;
  const [name, setName] = useState<string | null>(relevant ? (cache.get(createdBy) ?? null) : null);
  useEffect(() => {
    if (!relevant || cache.has(createdBy)) return;
    let alive = true;
    let job = pending.get(createdBy);
    if (!job) {
      job = session.authorName(createdBy).then((n) => {
        cache.set(createdBy, n);
        pending.delete(createdBy);
        return n;
      });
      pending.set(createdBy, job);
    }
    void job.then((n) => alive && setName(n));
    return () => {
      alive = false;
    };
  }, [createdBy, relevant, session]);
  return relevant ? (name ?? cache.get(createdBy) ?? null) : null;
}
