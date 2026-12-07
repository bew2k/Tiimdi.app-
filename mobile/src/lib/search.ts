/**
 * Search with autocorrection, ported from the web app: Kazakh letters folded to Russian ones, synonym groups,
 * typos (Levenshtein distance) and a wrong keyboard layout ("ljyth" -> "донер").
 */
import type { Deal, MenuItem, Venue } from '@/api/types';

const FOLD: Record<string, string> = { ё: 'е', ә: 'а', ө: 'о', ү: 'у', ұ: 'у', қ: 'к', ғ: 'г', ң: 'н', һ: 'х', і: 'и', ӊ: 'н' };
export const fold = (s: string) =>
  String(s)
    .toLowerCase()
    .replace(/[ёәөүұқғңһіӊ]/g, (c) => FOLD[c])
    .replace(/[^a-zа-я0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const GROUPS = [
  ['донер', 'донэр', 'дунер', 'донар', 'doner', 'kebab', 'кебаб'], ['шаурма', 'шаверма', 'шаварма', 'shawarma'],
  ['чай', 'чаи', 'chai', 'tea', 'шай'], ['кофе', 'кофэ', 'coffee', 'капучино', 'каппучино', 'латте', 'американо', 'эспрессо', 'кофейня'],
  ['плов', 'палов', 'plov', 'palov'], ['пицца', 'пица', 'pizza'], ['бургер', 'бюргер', 'гамбургер', 'burger'],
  ['борщ', 'борш'], ['самса', 'самсы', 'samsa'], ['манты', 'манти', 'manty', 'мантый'], ['лагман', 'lagman'],
  ['выпечка', 'булочка', 'булка', 'круассан', 'хлеб', 'пекарня', 'bakery'], ['обед', 'ланч', 'lunch'], ['суп', 'сорпа', 'soup'],
  ['йогурт', 'кефир', 'айран', 'ayran'], ['сэндвич', 'сендвич', 'sandwich'], ['картошка', 'фри', 'картофель'],
].map((g) => g.map(fold));
const ALIAS: [string, number][] = [];
GROUPS.forEach((g, gi) => g.forEach((w) => ALIAS.push([w, gi])));

const EN2RU: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ', a: 'ф', s: 'ы', d: 'в', f: 'а',
  g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э', z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю',
};
const fixLayout = (s: string) => s.toLowerCase().split('').map((c) => EN2RU[c] || c).join('');

function lev(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

const maxDist = (len: number) => (len <= 2 ? 0 : len <= 5 ? 1 : 2);

function nearest(tok: string, words: string[]): string | null {
  let best: string | null = null;
  let bd = 99;
  const lim = maxDist(tok.length);
  for (const w of words) {
    if (Math.abs(w.length - tok.length) > lim) continue;
    if (tok.length <= 3 && w[0] !== tok[0]) continue;
    const d = lev(tok, w);
    if (d <= lim && d < bd) {
      best = w;
      bd = d;
    }
  }
  return best;
}

interface Token {
  alts: string[];
  canon: string | null;
  word: string;
  prefix?: boolean;
}

function resolveToken(raw: string): Token {
  const cands = [fold(raw)];
  if (/^[a-z[\];',.]+$/i.test(raw)) cands.push(fold(fixLayout(raw)));
  const words = ALIAS.map((a) => a[0]);
  for (const c of cands) {
    if (!c) continue;
    const ex = ALIAS.find((a) => a[0] === c);
    if (ex) return { alts: GROUPS[ex[1]], canon: GROUPS[ex[1]][0], word: c };
    if (c.length >= 3) {
      const pf = ALIAS.find((a) => a[0].startsWith(c));
      if (pf) return { alts: GROUPS[pf[1]], canon: GROUPS[pf[1]][0], word: c, prefix: true };
    }
    const nn = nearest(c, words);
    if (nn) {
      const g = ALIAS.find((a) => a[0] === nn)![1];
      return { alts: GROUPS[g], canon: GROUPS[g][0], word: c };
    }
  }
  return { alts: [cands[cands.length - 1] || ''], canon: null, word: cands[0] };
}

export interface SearchResult {
  /** deals that match by title, venue, category or a dish in the venue menu */
  deals: (Deal & { dishHits: MenuItem[] })[];
  /** venues without a matching deal but with a matching dish */
  menuVenues: { venue: Venue; dishHits: MenuItem[] }[];
  /** corrected words to show as "Ищем: донер" */
  hint: string[];
  active: boolean;
}

/**
 * Filters the loaded deals and venues by the query.
 * `categoryLabel` gives the localized category name so "кофе" also finds coffee shops.
 */
export function search(
  q: string,
  deals: Deal[],
  venues: Venue[],
  opts: { maxPrice: number | null; category: string; dealType: string; categoryLabel: (c: string) => string },
): SearchResult {
  const raws = q.trim().split(/\s+/).filter((x) => fold(x).length > 0);
  if (!raws.length) return { deals: deals.map((d) => ({ ...d, dishHits: [] })), menuVenues: [], hint: [], active: false };

  const menuOf = new Map(venues.map((v) => [v.id, v.menu_items || []] as const));
  const vocab = [
    ...new Set(
      [...deals.map((d) => `${d.title} ${d.venue_name}`), ...venues.flatMap((v) => (v.menu_items || []).map((m) => m.name))]
        .flatMap((s) => fold(s).split(' '))
        .filter((w) => w.length > 2),
    ),
  ];
  const toks = raws.map((r) => {
    const tk = resolveToken(r);
    if (!tk.canon && tk.word.length > 2) {
      const nn = nearest(tk.word, vocab);
      if (nn && nn !== tk.word) {
        tk.alts = [nn];
        tk.canon = nn;
      }
    }
    return tk;
  });
  const hint = toks.filter((x) => x.canon && !x.prefix && x.canon !== x.word).map((x) => x.canon as string);
  const matches = (hay: string) => toks.every((tk) => tk.alts.some((a) => a && hay.includes(a)));
  const dishes = (venueId: number) =>
    (menuOf.get(venueId) || []).filter((m) => (opts.maxPrice == null || m.price <= opts.maxPrice) && matches(fold(m.name)));

  const found = deals
    .map((d) => ({ ...d, dishHits: dishes(d.venue_id) }))
    .filter((d) => matches(fold(`${d.title} ${d.venue_name} ${opts.categoryLabel(d.category)}`)) || d.dishHits.length > 0);
  const seen = new Set(found.map((d) => d.venue_id));
  const menuVenues = opts.dealType
    ? []
    : venues
        .filter((v) => !seen.has(v.id) && (!opts.category || v.category === opts.category))
        .map((v) => ({ venue: v, dishHits: dishes(v.id) }))
        .filter((x) => x.dishHits.length > 0);
  return { deals: found, menuVenues, hint, active: true };
}
