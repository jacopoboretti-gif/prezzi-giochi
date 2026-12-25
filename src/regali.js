// Giochi regalati: Epic Games Store (fonte ufficiale, anche quelli in arrivo), GamerPower
// (gamerpower.com/api: gratis, chiede un link a GamerPower.com) e i giochi PC di Amazon Prime da LootScraper
// (github.com/eikowagenknecht/lootscraper, MIT: Amazon non pubblica un elenco suo). Solo giochi interi, per PC o Switch.
import { scarica, UA } from './fonti.js';

const EPIC = 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=it&country=IT&allowCountries=IT';
const GAMERPOWER = 'https://www.gamerpower.com/api/giveaways?type=game&sort-by=value';
const AMAZON = 'https://feed.eikowagenknecht.com/lootscraper_amazon_game.xml';
const NEGOZI = {
  'epic games': 'Epic Games Store', 'epic games store': 'Epic Games Store', steam: 'Steam', gog: 'GOG',
  itchio: 'itch.io', 'itch.io': 'itch.io', indiegala: 'IndieGala', stove: 'Stove', ubisoft: 'Ubisoft Connect',
  'prime gaming': 'Amazon Prime', 'amazon prime': 'Amazon Prime', 'amazon luna': 'Amazon Prime', 'ea app': 'EA app', 'battle.net': 'Battle.net',
};
const NEGOZI_PRINCIPALI = new Set(['Epic Games Store', 'Steam', 'GOG', 'Amazon Prime', 'Ubisoft Connect', 'EA app']);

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

// Amazon Prime: il link di riscatto finisce col negozio dove va il codice (…/claims/unrailed-epic/dp/…).
const RISCATTO = { epic: 'Epic Games Store', gog: 'GOG', aga: 'Amazon Games' };
/** Dove si riscatta un regalo di Amazon Prime, se il link lo dice. */
export function riscatto(link) {
  const m = String(link || '').match(/\/claims\/[^/?#]*-([a-z]+)\/dp\//);
  return (m && RISCATTO[m[1]]) || null;
}

const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const testo = (s) => String(s || '').replace(/<[^>]+>/g, '')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (t, e) => (e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(1).replace(/^x/i, ''), /^#x/i.test(e) ? 16 : 10)) : ENTITA[e.toLowerCase()] ?? t))
  .replace(/\s+/g, ' ').trim();

export async function regaliAmazon() {
  let xml, ultimo;
  for (let i = 0; i < 2 && xml == null; i++) {
    try {
      const r = await fetch(AMAZON, { headers: { 'User-Agent': UA, Accept: 'application/atom+xml, application/xml' } });
      if (r.ok) xml = await r.text(); else ultimo = new Error(`LootScraper ${r.status}`);
    } catch (e) { ultimo = e; }
  }
  if (xml == null) throw ultimo;
  if (!/<feed[\s>]/.test(xml)) throw new Error('LootScraper: risposta inattesa');
  const oggi = new Date().toISOString().slice(0, 10);
  const fuori = [];
  for (const [, e] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    if (!/term="type:GAME"/.test(e) || !/term="platform:PC"/.test(e)) continue;
    const titolo = testo(e.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]).replace(/^Amazon Prime \([^)]*\)\s*-\s*/, '');
    const link = testo(e.match(/<link[^>]*href="([^"]+)"/)?.[1]);   // il link della voce (nel testo ci sono solo <a>)
    if (!titolo || !/^https:\/\/(luna|gaming)\.amazon\./.test(link)) continue;
    // Amazon dice solo il giorno ("Ends Jan 8") e LootScraper lo scrive come mezzanotte UTC: vale tutto quel giorno.
    // 21:59 senza fuso: la stessa data sia nella pagina (ora italiana) sia nel Worker (UTC); poi il regalo si toglie.
    const giorno = e.match(/Offer valid to:<\/b>\s*(\d{4}-\d\d-\d\d)/)?.[1];
    if (giorno && giorno < oggi) continue;
    const prezzo = e.match(/Recommended price \(Steam\):<\/b>\s*([\d.]+)\s*EUR/)?.[1];
    const dove = riscatto(link);
    const id = link.match(/amzn1\.pg\.item\.([0-9a-f-]{36})/)?.[1] || `ls${e.match(/<id>[^<]*\/(\d+)<\/id>/)?.[1] || ''}`;
    if (id === 'ls') continue;
    fuori.push({
      id: `amz-${id}`, fonte: 'amazon', titolo, negozio: 'Amazon Prime', piattaforma: 'pc',
      immagine: e.match(/<img src="(https:\/\/[^"]+)"/)?.[1] || null, link,
      valore: prezzo ? +prezzo : null, valuta: 'EUR',
      inizio: e.match(/Offer valid from:<\/b>\s*(\d{4}-\d\d-\d\d) (\d\d:\d\d)/)?.slice(1).join('T') || null,
      fine: giorno ? `${giorno}T21:59` : null, stato: 'ora',
      nota: dove ? `Serve Prime · si riscatta su ${dove}` : 'Serve Prime',
    });
  }
  return fuori;
}

/** Tutti i regali, senza doppioni (Epic e Amazon dalle loro fonti vincono su GamerPower). Una fonte giù non ferma le altre. */
export async function tuttiRegali() {
  const [e, g, a] = await Promise.allSettled([regaliEpic(), regaliGamerPower(), regaliAmazon()]);
  const epic = e.status === 'fulfilled' ? e.value : null;
  const gp = g.status === 'fulfilled' ? g.value : null;
  const amz = a.status === 'fulfilled' ? a.value : null;
  if (!epic) console.log('regali Epic non presi:', e.reason?.message);
  if (!gp) console.log('regali GamerPower non presi:', g.reason?.message);
  if (!amz) console.log('regali Amazon non presi:', a.reason?.message);
  const giaEpic = new Map((epic || []).map((r) => [normalizza(r.titolo), r]));
  const giaAmazon = new Set((amz || []).map((r) => normalizza(r.titolo)));
  const doppione = (r) => (r.negozio === 'Epic Games Store' && giaEpic.get(normalizza(r.titolo)))
    || (r.negozio === 'Amazon Prime' && giaAmazon.has(normalizza(r.titolo)));
  for (const r of gp || []) {   // Epic nasconde il prezzo dei giochi misteriosi: lo dà GamerPower
    const e = r.negozio === 'Epic Games Store' && giaEpic.get(normalizza(r.titolo));
    if (e && e.valore == null && r.valore) { e.valore = r.valore; e.valuta = r.valuta; }
  }
  const regali = [...(epic || []), ...(amz || []), ...(gp || []).filter((r) => !doppione(r))];
  return { regali, fonti: [epic && 'epic', gp && 'gamerpower', amz && 'amazon'].filter(Boolean) };
}
