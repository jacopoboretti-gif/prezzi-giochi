// Giochi regalati: Epic Games Store (fonte ufficiale, anche quelli in arrivo) e GamerPower
// (gamerpower.com/api: gratis, chiede un link a GamerPower.com). Solo giochi interi, per PC o Switch.
import { scarica } from './fonti.js';

const EPIC = 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=it&country=IT&allowCountries=IT';
const GAMERPOWER = 'https://www.gamerpower.com/api/giveaways?type=game&sort-by=value';
const NEGOZI = {
  'epic games': 'Epic Games Store', 'epic games store': 'Epic Games Store', steam: 'Steam', gog: 'GOG',
  itchio: 'itch.io', 'itch.io': 'itch.io', indiegala: 'IndieGala', stove: 'Stove', ubisoft: 'Ubisoft Connect',
  'prime gaming': 'Prime Gaming', 'amazon prime': 'Prime Gaming', 'ea app': 'EA app', 'battle.net': 'Battle.net',
};
const NEGOZI_PRINCIPALI = new Set(['Epic Games Store', 'Steam', 'GOG', 'Prime Gaming', 'Ubisoft Connect', 'EA app']);

/** Titolo confrontabile: senza accenti, simboli ed edizioni ("Deluxe Edition", "GOTY"…). */
export function normalizza(t) {
  return String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[™®©]/g, '')
    .replace(/\b(deluxe|standard|definitive|complete|ultimate|gold|goty|game of the year|digital|enhanced|remastered)\b|\bedition\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Un regalo "minore": negozi di nicchia (IndieGala, itch.io, Stove…), dove il "valore" dichiarato dice poco. */
export const minore = (r) => r.fonte !== 'epic' && !NEGOZI_PRINCIPALI.has(r.negozio);

export async function regaliEpic() {
  const d = await scarica(EPIC);
  const fuori = [];
  for (const e of d?.data?.Catalog?.searchStore?.elements || []) {
    const p = e.promotions || {};
    const gratis = (gruppi) => (gruppi || []).flatMap((x) => x.promotionalOffers || []).find((o) => o.discountSetting?.discountPercentage === 0);
    const ora = gratis(p.promotionalOffers), poi = gratis(p.upcomingPromotionalOffers);
    const o = ora || poi;
    if (!o) continue;
    if (ora && e.price?.totalPrice?.discountPrice !== 0) continue;   // in offerta ma non gratis
    const misterioso = /mystery game/i.test(e.title);
    const slug = [e.productSlug, e.catalogNs?.mappings?.[0]?.pageSlug, e.offerMappings?.[0]?.pageSlug]
      .find((s) => s && s !== '[]' && !/mystery/i.test(s));
    const imm = ['OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail'].map((t) => e.keyImages?.find((k) => k.type === t)).find(Boolean);
    const tp = e.price?.totalPrice;
    fuori.push({
      id: `epic-${e.id}`, fonte: 'epic', titolo: misterioso ? 'Gioco misterioso' : e.title,
      negozio: 'Epic Games Store', piattaforma: 'pc', immagine: misterioso ? null : imm?.url || null,
      link: slug ? `https://store.epicgames.com/it/p/${slug}` : 'https://store.epicgames.com/it/free-games',
      valore: tp?.originalPrice > 0 ? tp.originalPrice / 10 ** (tp.currencyInfo?.decimals ?? 2) : null,
      valuta: tp?.currencyCode || 'EUR', inizio: o.startDate, fine: o.endDate,
      stato: ora ? 'ora' : 'prossimo', nota: misterioso ? 'Epic svela il titolo il giorno stesso' : null,
    });
  }
  return fuori;
}

export async function regaliGamerPower() {
  const d = await scarica(GAMERPOWER);
  if (!Array.isArray(d)) return [];   // nessun regalo attivo: la risposta è un oggetto
  const data = (s) => (/^\d{4}-\d\d-\d\d/.test(s || '') ? s.replace(' ', 'T') : null);
  return d
    .filter((g) => /(^|, )(PC|Nintendo Switch|Switch)(,|$)/i.test(g.platforms || ''))
    .map((g) => {
      const m = String(g.title).match(/^(.*?)\s*\(([^)]+)\)\s*(Key\s+)?Giveaway\s*$/i);
      const titolo = (m ? m[1] : String(g.title).replace(/\s*(Key\s+)?Giveaway\s*$/i, '')).trim();
      const piatt = (g.platforms || '').split(', ');
      const negozio = m ? (NEGOZI[m[2].toLowerCase()] || m[2]) : (piatt.find((x) => x !== 'PC') || 'PC');
      const valore = parseFloat(String(g.worth).replace(/[^0-9.]/g, ''));
      return {
        id: `gp-${g.id}`, fonte: 'gamerpower', titolo, negozio,
        piattaforma: piatt.some((x) => /switch/i.test(x)) && !piatt.includes('PC') ? 'switch' : 'pc',
        immagine: g.image || g.thumbnail || null, link: g.open_giveaway_url || g.gamerpower_url || null,
        valore: valore > 0 ? valore : null, valuta: 'USD', inizio: data(g.published_date), fine: data(g.end_date),
        stato: 'ora', nota: m?.[3] ? 'chiavi in numero limitato' : null,
      };
    });
}

/** Tutti i regali, senza doppioni (Epic ufficiale vince su GamerPower). Una fonte giù non ferma l'altra. */
export async function tuttiRegali() {
  const [e, g] = await Promise.allSettled([regaliEpic(), regaliGamerPower()]);
  const epic = e.status === 'fulfilled' ? e.value : null;
  const gp = g.status === 'fulfilled' ? g.value : null;
  if (!epic) console.log('regali Epic non presi:', e.reason?.message);
  if (!gp) console.log('regali GamerPower non presi:', g.reason?.message);
  const giaEpic = new Map((epic || []).map((r) => [normalizza(r.titolo), r]));
  const doppione = (r) => r.negozio === 'Epic Games Store' && giaEpic.get(normalizza(r.titolo));
  for (const r of gp || []) {   // Epic nasconde il prezzo dei giochi misteriosi: lo dà GamerPower
    const e = doppione(r);
    if (e && e.valore == null && r.valore) { e.valore = r.valore; e.valuta = r.valuta; }
  }
  const regali = [...(epic || []), ...(gp || []).filter((r) => !doppione(r))];
  return { regali, fonti: [epic && 'epic', gp && 'gamerpower'].filter(Boolean) };
}
