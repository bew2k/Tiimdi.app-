/**
 * Support contacts: Telegram and WhatsApp links set by the operator on the server (GET /app-config).
 * There is no in-app support form; a contact that is not set is simply not shown.
 */
import { useEffect, useState } from 'react';

import { api } from '@/api/client';
import type { Key } from '@/i18n/strings';

export interface SupportLink {
  key: 'tg' | 'wa';
  label: Key;
  icon: 'telegram' | 'whatsapp';
  url: string;
}

let cache: SupportLink[] | null = null;
let pending: Promise<SupportLink[]> | null = null;

function fetchLinks(): Promise<SupportLink[]> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = api<{ support?: { telegram?: string; whatsapp?: string } }>('/app-config').then((r) => {
      pending = null;
      if (!r.ok) return [];
      const tg = (r.data?.support?.telegram ?? '').replace(/^@/, '').trim();
      const wa = (r.data?.support?.whatsapp ?? '').replace(/\D+/g, '');
      const links: SupportLink[] = [];
      if (tg) links.push({ key: 'tg', label: 'm_tg', icon: 'telegram', url: `https://t.me/${encodeURIComponent(tg)}` });
      if (wa) links.push({ key: 'wa', label: 'm_wa', icon: 'whatsapp', url: `https://wa.me/${wa}` });
      cache = links;
      return links;
    });
  }
  return pending;
}

export function useSupportLinks(): SupportLink[] {
  const [links, setLinks] = useState<SupportLink[]>(cache ?? []);
  useEffect(() => {
    let alive = true;
    fetchLinks().then((l) => alive && setLinks(l));
    return () => {
      alive = false;
    };
  }, []);
  return links;
}
