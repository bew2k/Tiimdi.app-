import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '@/api/client';
import type { Deal } from '@/api/types';
import { track } from '@/lib/events';
import { isEnded } from '@/lib/format';
import { KEYS, getJSON, setJSON } from '@/lib/storage';

import { useAuth } from './auth';

export type SavedDeal = Deal & { savedAt: number; ended?: boolean; endedAt?: number };
type SavedMap = Record<string, SavedDeal>;

const THREE_DAYS = 3 * 86400000;

interface SavedValue {
  saved: SavedMap;
  list: SavedDeal[];
  isSaved: (id: number) => boolean;
  /** returns true when the deal is now saved */
  toggle: (deal: Deal) => boolean;
  remove: (id: number) => void;
  clearEnded: () => void;
  clearAll: () => void;
  /** re-checks every saved deal: ended ones turn grey and disappear after 3 days */
  check: () => Promise<void>;
}

const Ctx = createContext<SavedValue | null>(null);

/**
 * Saved deals live on the device; when signed in they are also kept on the server (/favorites),
 * so they follow the account to another phone or the web app.
 */
export function SavedProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [saved, setSaved] = useState<SavedMap>({});
  const savedRef = useRef(saved);
  savedRef.current = saved;

  const commit = useCallback((next: SavedMap) => {
    setSaved(next);
    setJSON(KEYS.saved, next);
  }, []);

  useEffect(() => {
    getJSON<SavedMap>(KEYS.saved, {}).then(setSaved);
  }, []);

  // after signing in: merge the server list with this device's list and upload the device-only deals
  const userId = user?.id ?? null;
  useEffect(() => {
    if (userId == null) return;
    let alive = true;
    (async () => {
      const r = await api<{ items: Deal[] }>('/favorites');
      if (!alive || !r.ok || !r.data) return;
      const local = savedRef.current;
      const next: SavedMap = {};
      for (const d of r.data.items) {
        next[d.id] = { ...d, savedAt: d.saved_at ? new Date(d.saved_at).getTime() : Date.now(), ended: isEnded(d) };
      }
      for (const [id, d] of Object.entries(local)) {
        if (!next[id]) {
          next[id] = d;
          api(`/favorites/${id}`, { method: 'POST' }).catch(() => {});
        }
      }
      commit(next);
    })();
    return () => {
      alive = false;
    };
  }, [userId, commit]);

  const toggle = useCallback(
    (deal: Deal) => {
      const cur = { ...savedRef.current };
      const was = !!cur[deal.id];
      if (was) delete cur[deal.id];
      else {
        cur[deal.id] = { ...deal, savedAt: Date.now() };
        track('save', deal);
      }
      commit(cur);
      if (userId != null) api(`/favorites/${deal.id}`, { method: was ? 'DELETE' : 'POST' }).catch(() => {});
      return !was;
    },
    [commit, userId],
  );

  const remove = useCallback(
    (id: number) => {
      const cur = { ...savedRef.current };
      delete cur[id];
      commit(cur);
      if (userId != null) api(`/favorites/${id}`, { method: 'DELETE' }).catch(() => {});
    },
    [commit, userId],
  );

  const clearEnded = useCallback(() => {
    const cur = { ...savedRef.current };
    for (const [id, d] of Object.entries(cur)) {
      if (d.ended) {
        delete cur[id];
        if (userId != null) api(`/favorites/${id}`, { method: 'DELETE' }).catch(() => {});
      }
    }
    commit(cur);
  }, [commit, userId]);

  const clearAll = useCallback(() => commit({}), [commit]);

  const check = useCallback(async () => {
    const ids = Object.keys(savedRef.current).slice(0, 40);
    const status: Record<string, boolean> = {};
    await Promise.all(
      ids.map(async (id) => {
        const r = await api<Deal>(`/deals/${id}`);
        if (r.status === 404) status[id] = true;
        else if (r.ok && r.data) status[id] = isEnded(r.data);
      }),
    );
    const cur = { ...savedRef.current };
    const now = Date.now();
    for (const [id, ended] of Object.entries(status)) {
      const d = cur[id];
      if (!d) continue;
      cur[id] = { ...d, ended, endedAt: ended ? d.endedAt ?? now : undefined };
    }
    for (const [id, d] of Object.entries(cur)) if (d.endedAt && now - d.endedAt > THREE_DAYS) delete cur[id];
    commit(cur);
  }, [commit]);

  const value = useMemo<SavedValue>(() => {
    const list = Object.values(saved).sort((a, b) => (a.ended ? 1 : 0) - (b.ended ? 1 : 0) || (b.savedAt || 0) - (a.savedAt || 0));
    return { saved, list, isSaved: (id) => !!saved[id], toggle, remove, clearEnded, clearAll, check };
  }, [saved, toggle, remove, clearEnded, clearAll, check]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSaved(): SavedValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSaved outside SavedProvider');
  return v;
}
