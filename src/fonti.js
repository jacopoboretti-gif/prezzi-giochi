// Fonti dei prezzi e delle schede: Steam, Nintendo eShop e Xbox Italia (nessuna chiave).
// CheapShark non sta qui: lo interroga GitHub Actions (strumenti/cheapshark.mjs).

export const UA = 'PrezziGiochi/1.0 (+https://github.com)';

export async function scarica(url, tentativi = 2) {
  let ultimo;
  for (let i = 0; i < tentativi; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (r.ok) return await r.json();
      ultimo = new Error(`${new URL(url).host} ${r.status}`);
    } catch (e) { ultimo = e; }
    await new Promise((ok) => setTimeout(ok, 800 * (i + 1)));
  }
  throw ultimo;
}

export const aLotti = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

// ── Steam ──────────────────────────────────────────────────────────────
export async function prezziSteam(appids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(appids)], 40)) {
    const d = await scarica(`https://store.steampowered.com/api/appdetails?appids=${lotto.join(',')}&cc=it&l=italian&filters=price_overview`);
    for (const a of lotto) {
      const v = d?.[a];
      const po = v?.success && v.data && !Array.isArray(v.data) ? v.data.price_overview : null;
      fuori[a] = po && po.currency === 'EUR'
        ? { prezzo: po.final / 100, pieno: po.initial / 100, sconto: po.discount_percent || 0 }
        : null;
    }
  }
  return fuori;
}

export async function cercaSteam(q) {
  const d = await scarica(`https://store.steampowered.com/api/storesearch/?l=italian&cc=IT&term=${encodeURIComponent(q)}`);
  return (d?.items || []).filter((x) => x.type === 'app').map((x) => ({
    piattaforma: 'steam', codice: String(x.id), titolo: x.name, sistema: 'PC · Steam',
    immagine: x.tiny_image || null,
    prezzo: x.price ? x.price.final / 100 : null,
    pieno: x.price ? x.price.initial / 100 : null,
  }));
}

// Categorie Steam: 1 multigiocatore, 9 co-op, 38 co-op online, 39 co-op schermo condiviso,
// 48 co-op LAN, 24 schermo condiviso, 36 PvP online, 37 PvP schermo condiviso, 47 PvP LAN, 49 PvP.
function gruppoSteam(categorie = []) {
  const c = new Set(categorie.map((x) => x.id));
  const coopOnline = c.has(38) || c.has(48);
  const coopLocale = c.has(39);
  const coop = c.has(9) || coopOnline || coopLocale;
  const multi = coop || [1, 24, 36, 37, 47, 49].some((i) => c.has(i));
  if (!multi) return { multi: false };
  const etichetta = coop
    ? (coopOnline && coopLocale ? 'Co-op online e locale' : coopOnline ? 'Co-op online' : coopLocale ? 'Co-op locale' : 'Co-op')
    : 'Multigiocatore';
  return { multi: true, coop, etichetta };
}

// Italiano su Steam: l'elenco delle lingue (chiesto con l=italian) segna con un asterisco quelle
// con l'audio completo. "audio" = doppiato, "testi" = interfaccia e sottotitoli, "no" = niente italiano.
export function linguaSteam(elenco) {
  if (typeof elenco !== 'string' || !elenco.trim()) return null;
  const voci = elenco.split(/<br\s*\/?>/i)[0].split(',').map((x) => x.trim());
  const it = voci.find((x) => /^italiano\b/i.test(x.replace(/<[^>]+>/g, '')));
  if (!it) return 'no';
  return /<strong>\*<\/strong>|\*/.test(it) ? 'audio' : 'testi';
}

/** Lingua italiana di un gioco Steam (una richiesta). */
export async function linguaSteamDi(appid) {
  const d = await scarica(`https://store.steampowered.com/api/appdetails?appids=${appid}&cc=it&l=italian&filters=basic`);
  const v = d?.[appid];
  return v?.success ? linguaSteam(v.data?.supported_languages) || 'no' : null;
}

// Le copertine dei giochi recenti stanno in percorsi con un codice che non si ricava dall'appid:
// vale header_image della scheda. L'indirizzo fisso è solo il ripiego.
const copertinaFissa = (appid) => `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`;
// Il ripiego si marca con ?v=1: così un gioco già ricontrollato non si richiede a ogni giro.
const copertina = (appid, header) => (header && header !== copertinaFissa(appid) ? header : `${copertinaFissa(appid)}?v=1`);

/** Gioco salvato con l'indirizzo fisso di prima: la sua copertina va ricontrollata. */
export const copertinaDaRifare = (g) => g.piattaforma === 'steam' && g.immagine === copertinaFissa(g.codice);

/** Copertina di un gioco Steam (una richiesta). */
export async function copertinaSteam(appid) {
  const d = await scarica(`https://store.steampowered.com/api/appdetails?appids=${appid}&cc=it&l=italian&filters=basic`);
  if (!d?.[appid]) throw new Error('Steam: risposta senza dati');
  return copertina(appid, d[appid].data?.header_image);
}

// ── Nintendo ───────────────────────────────────────────────────────────
const SOLR = 'https://searching.nintendo-europe.com/it/select';
const CAMPI_SOLR = 'title,nsuid_txt,url,image_url_h2x1_s,price_regular_f,price_discounted_f,price_has_discount_b,'
  + 'system_names_txt,playable_on_txt,players_to,players_to_local_i,players_to_online_i,language_availability';
const FQ_SWITCH = 'type:GAME AND (playable_on_txt:HAC OR playable_on_txt:BEE) AND nsuid_txt:*';
// Codici eShop europei: 7001… = gioco singolo; 7007… = gioco venduto come pacchetto
// (746 giochi Switch esistono solo così, es. It Takes Two per Switch 1).
const nsuidEU = (lista) => (lista || []).find((n) => n.startsWith('7001')) || null;
export const NSUID_VALIDO = /^700[17]\d{10}$/;

// Per i giochi senza 7001 sceglie il 7007 col prezzo pieno più alto
// (scarta le versioni gratuite come i "Pass amici"). Una sola richiesta per tutti.
async function risolviNsuid(docs) {
  const fuori = new Map();
  const pacchetti = [];
  for (const d of docs) {
    const n = nsuidEU(d.nsuid_txt);
    if (n) fuori.set(d, n);
    else pacchetti.push(...(d.nsuid_txt || []).filter((x) => x.startsWith('7007')));
  }
  if (!pacchetti.length) return fuori;
  let prezzi = {};
  try {
    const r = await scarica(`https://api.ec.nintendo.com/v1/price?country=IT&lang=it&ids=${[...new Set(pacchetti)].slice(0, 50).join(',')}`);
    for (const p of r?.prices || []) prezzi[p.title_id] = p.sales_status === 'onsale' ? +(p.regular_price?.raw_value || 0) : 0;
  } catch { return fuori; }
  for (const d of docs) {
    if (fuori.has(d)) continue;
    const migliore = (d.nsuid_txt || []).filter((x) => prezzi[x] > 0).sort((a, b) => prezzi[b] - prezzi[a])[0];
    if (migliore) fuori.set(d, migliore);
  }
  return fuori;
}
// I giochi del primo Switch risultano giocabili anche su Switch 2 (HAC + BEE): sono "Switch".
// Solo BEE = gioco esclusivo Switch 2.
const sistema = (d) => {
  const p = d.playable_on_txt || [];
  return p.includes('BEE') && !p.includes('HAC') ? 'Nintendo Switch 2' : 'Nintendo Switch';
};
const pulisciSolr = (q) => q.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\s+/g, ' ').trim();

// Nintendo elenca le lingue senza dire se sono doppiaggio o testi: "si" = c'è l'italiano.
const linguaSwitch = (d) => (Array.isArray(d.language_availability)
  ? (d.language_availability.join(',').toLowerCase().split(/[,\s]+/).includes('italian') ? 'si' : 'no')
  : null);

/** nsuid → lingua italiana ('si' | 'no' | null), con una richiesta per lotto. */
export async function lingueSwitch(nsuids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(nsuids)].filter((n) => NSUID_VALIDO.test(n)), 30)) {
    const docs = await solr('*', `nsuid_txt:(${lotto.join(' OR ')})`, lotto.length * 2);
    for (const d of docs) for (const n of d.nsuid_txt || []) if (lotto.includes(n)) fuori[n] = linguaSwitch(d);
  }
  return fuori;
}

// Nintendo dice quanti giocano in locale e online, non se in cooperazione o in sfida.
function gruppoSwitch(d) {
  const online = (d.players_to_online_i || 0) >= 2;
  const locale = Math.max(d.players_to_local_i || 0, d.players_to || 0) >= 2;
  if (!online && !locale) return { multi: false };
  const max = Math.max(d.players_to_online_i || 0, d.players_to_local_i || 0, d.players_to || 0);
  return {
    multi: true, coop: false,
    etichetta: `${online && locale ? 'Multigiocatore online e locale' : online ? 'Multigiocatore online' : 'Multigiocatore locale'}${max > 1 ? ` · fino a ${max}` : ''}`,
  };
}

export async function prezziEshop(nsuids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(nsuids)], 50)) {
    const d = await scarica(`https://api.ec.nintendo.com/v1/price?country=IT&lang=it&ids=${lotto.join(',')}`);
    for (const p of d?.prices || []) {
      const pieno = p.regular_price && +p.regular_price.raw_value;
      if (p.sales_status !== 'onsale' || !pieno) { fuori[p.title_id] = null; continue; }
      const sc = p.discount_price;
      const prezzo = sc ? +sc.raw_value : pieno;
      fuori[p.title_id] = { prezzo, pieno, sconto: sc ? Math.round((1 - prezzo / pieno) * 100) : 0, fine: sc?.end_datetime || null };
    }
  }
  return fuori;
}

async function solr(q, fq, righe) {
  const d = await scarica(`${SOLR}?q=${encodeURIComponent(q)}&fq=${encodeURIComponent(fq)}&rows=${righe}&wt=json&fl=${CAMPI_SOLR}`);
  return d?.response?.docs || [];
}

export async function cercaSwitch(q) {
  const docs = await solr(pulisciSolr(q) || '*', FQ_SWITCH, 12);
  const codici = await risolviNsuid(docs);
  return docs.map((x) => ({
    piattaforma: 'switch', codice: codici.get(x) || null, titolo: x.title, sistema: sistema(x),
    immagine: x.image_url_h2x1_s || null,
    prezzo: x.price_has_discount_b ? x.price_discounted_f : (x.price_regular_f > 0 ? x.price_regular_f : null),
    pieno: x.price_regular_f > 0 ? x.price_regular_f : null,
  })).filter((x) => x.codice);
}

// ── Xbox ───────────────────────────────────────────────────────────────
// Catalogo del Microsoft Store (lo stesso che usa la console), mercato italiano, nessuna chiave.
// Non è un'API documentata per i prezzi: se cambia o non risponde, chi la usa tiene gli ultimi dati.
const MS = 'https://displaycatalog.mp.microsoft.com/v7.0';
export const XBOX_VALIDO = /^[A-Z0-9]{12}$/;
const linkXbox = (id) => `https://www.xbox.com/it-IT/games/store/x/${id}`;
const nuovaCV = () => `${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}.1`;
const prodottiXbox = async (ids, modello = '&fieldsTemplate=StoreSDK') =>
  (await scarica(`${MS}/products?market=IT&languages=it-IT&MS-CV=${nuovaCV()}&bigIds=${ids.join(',')}${modello}`))?.Products || [];

// Il prezzo che paga chiunque: si scartano le offerte riservate (RemediationRequired: abbonati Game Pass,
// possessori di altri giochi) e le versioni solo per PC Windows. null = gratis, non in vendita o solo PC.
function prezzoXbox(p) {
  let migliore = null;
  for (const s of p.DisplaySkuAvailabilities || []) {
    for (const a of s.Availabilities || []) {
      const pr = a.OrderManagementData?.Price;
      const dove = a.Conditions?.ClientConditions?.AllowedPlatforms;
      if (!a.Actions?.includes('Purchase') || a.RemediationRequired || pr?.CurrencyCode !== 'EUR' || !(pr.ListPrice > 0)) continue;
      if (dove?.length && !dove.some((x) => x.PlatformName === 'Windows.Xbox')) continue;
      if (migliore && migliore.prezzo <= pr.ListPrice) continue;
      const pieno = Math.max(pr.MSRP || 0, pr.ListPrice), sconto = Math.round((1 - pr.ListPrice / pieno) * 100);
      migliore = { prezzo: pr.ListPrice, pieno, sconto, fine: sconto > 0 ? a.Conditions?.EndDate || null : null };
    }
  }
  return migliore;
}

/** id prodotto → { prezzo, pieno, sconto, fine } o null. */
export async function prezziXbox(ids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(ids)], 20)) {
    for (const p of await prodottiXbox(lotto)) fuori[p.ProductId] = prezzoXbox(p);
  }
  return fuori;
}

function immagineXbox(p) {
  const im = p.LocalizedProperties?.[0]?.Images || [];
  const i = ['TitledHeroArt', 'SuperHeroArt', 'BoxArt', 'Poster'].map((t) => im.find((x) => x.ImagePurpose === t)).find(Boolean);
  return i?.Uri ? `${i.Uri.replace(/^(https?:)?\/\//, 'https://')}?w=460&h=215&mode=crop&q=80` : null;
}

// Giochi trovati nel negozio col loro prezzo (due richieste).
async function trovaXbox(q) {
  const d = await scarica(`${MS}/productFamilies/autosuggest?market=IT&languages=it-IT&productFamilyNames=Games&platformdependencyname=Windows.Xbox&query=${encodeURIComponent(q)}`);
  const ids = (d?.Results || []).flatMap((r) => r.Products || []).filter((p) => p.Type === 'Game' && XBOX_VALIDO.test(p.ProductId)).map((p) => p.ProductId);
  if (!ids.length) return [];
  const perId = new Map((await prodottiXbox(ids.slice(0, 12))).map((p) => [p.ProductId, p]));
  return ids.map((i) => perId.get(i)).filter(Boolean).map((p) => ({ p, titolo: p.LocalizedProperties?.[0]?.ProductTitle || '', prezzo: prezzoXbox(p) }));
}

export async function cercaXbox(q) {
  return (await trovaXbox(q)).map(({ p, titolo, prezzo }) => ({
    piattaforma: 'xbox', codice: p.ProductId, titolo, sistema: 'Xbox', immagine: immagineXbox(p),
    prezzo: prezzo?.prezzo ?? null, pieno: prezzo?.pieno ?? null,
  }));
}

function gruppoXbox(attributi) {
  const a = new Map((attributi || []).map((x) => [x.Name, x]));
  const coopOnline = a.has('XblOnlineCoop'), coopLocale = a.has('XblLocalCoop');
  const online = coopOnline || a.has('XblOnlineMultiPlayer'), locale = coopLocale || a.has('XblLocalMultiPlayer') || a.has('SharedSplitScreen');
  if (!online && !locale) return { multi: false };
  if (coopOnline || coopLocale) return { multi: true, coop: true, etichetta: coopOnline && coopLocale ? 'Co-op online e locale' : coopOnline ? 'Co-op online' : 'Co-op locale' };
  return { multi: true, coop: false, etichetta: `Multigiocatore ${online && locale ? 'online e locale' : online ? 'online' : 'locale'}` };
}

async function schedaXbox(codice) {
  if (!XBOX_VALIDO.test(codice)) return null;
  const [p] = await prodottiXbox([codice], '');
  if (p?.ProductType !== 'Game') return null;
  const gen = p.Properties?.XboxConsoleGenCompatible || [];
  // Le lingue stanno nei file del gioco e per alcuni (EA, Halo) mancano: si dice solo quando l'italiano c'è.
  const italiano = (p.DisplaySkuAvailabilities || []).some((s) => (s.Sku?.Properties?.Packages || []).some((k) => (k.Languages || []).some((l) => /^it\b/i.test(l))));
  return {
    titolo: p.LocalizedProperties[0].ProductTitle, link: linkXbox(codice), immagine: immagineXbox(p),
    sistema: gen.includes('ConsoleGen9') && !gen.includes('ConsoleGen8') ? 'Xbox Series X|S' : 'Xbox',
    gruppo: gruppoXbox(p.Properties?.Attributes), lingua: italiano ? 'si' : '',
  };
}

// Elenchi pubblici del sito Game Pass, mercato italiano (letti il 27/12/2026).
const GAME_PASS = { console: 'f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e', essential: '34031711-5a70-4196-bab7-45757dc2294e', ea: 'b8900d09-a491-44cc-916e-32b5acae621b' };

/** Funzione id prodotto → [{ nome, esce }] degli abbonamenti Xbox che includono il gioco (tre richieste). */
export async function abbonamentiXbox() {
  const [console_, essential, ea] = await Promise.all(Object.values(GAME_PASS).map(async (id) => {
    const r = await scarica(`https://catalog.gamepass.com/sigls/v2?id=${id}&language=it-it&market=IT`);
    const ids = new Set((r || []).map((x) => x.id).filter(Boolean));
    if (!ids.size) throw new Error('elenco Game Pass vuoto');
    return ids;
  }));
  return (id) => [
    essential.has(id) ? 'Game Pass (anche Essential)' : console_.has(id) ? 'Game Pass (non Essential)' : null,
    ea.has(id) ? 'EA Play' : null,
  ].filter(Boolean).map((nome) => ({ nome, esce: null }));
}

// ── Scheda di un gioco: presa dalla fonte, mai dal browser ─────────────
export async function scheda(piattaforma, codice) {
  if (piattaforma === 'steam') {
    if (!/^\d{1,9}$/.test(codice)) return null;
    const d = await scarica(`https://store.steampowered.com/api/appdetails?appids=${codice}&cc=it&l=italian&filters=basic,categories`);
    const v = d?.[codice];
    if (!v?.success) return null;
    return {
      titolo: v.data.name, sistema: null,
      immagine: copertina(codice, v.data.header_image),
      link: `https://store.steampowered.com/app/${codice}/`,
      gruppo: gruppoSteam(v.data.categories),
      lingua: linguaSteam(v.data.supported_languages) || 'no',
    };
  }
  if (piattaforma === 'xbox') return schedaXbox(codice);
  if (!NSUID_VALIDO.test(codice)) return null;
  const [x] = await solr('*', `nsuid_txt:${codice}`, 1);
  if (!x) return null;
  return {
    titolo: x.title, sistema: sistema(x), immagine: x.image_url_h2x1_s || null,
    link: x.url ? `https://www.nintendo.com${x.url}` : null,
    gruppo: gruppoSwitch(x),
    lingua: linguaSwitch(x),
  };
}

// ── Gemelli: lo stesso gioco sull'altra piattaforma ────────────────────
// Solo titoli identici dopo la pulizia: meglio un gemello in meno che uno sbagliato.
// L'utente può comunque nascondere un abbinamento dalla card.
export function normalizza(t) {
  return String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[™®©]/g, '')
    .replace(/\b(nintendo switch 2 edition|nintendo switch edition|for nintendo switch|switch edition)\b/g, ' ')
    .replace(/\b(versione digitale|edizione standard|standard edition|(for |per )?xbox (one|series x ?[|&e/] ?s))\b/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Cerca g sulla piattaforma "dove" (steam, switch o xbox). Al massimo due richieste. */
export async function cercaGemello(g, dove) {
  const chiave = normalizza(g.titolo);
  if (!chiave) return null;
  if (dove === 'xbox') {
    // Più prodotti con lo stesso nome (es. la parte gratuita di Halo Infinite): vale quello in vendita, al prezzo pieno più alto.
    const x = (await trovaXbox(g.titolo.replace(/[™®©]/g, ''))).filter((r) => r.prezzo && normalizza(r.titolo) === chiave)
      .sort((a, b) => b.prezzo.pieno - a.prezzo.pieno)[0];
    return x ? { piattaforma: 'xbox', codice: x.p.ProductId, titolo: x.titolo, sistema: 'Xbox', link: linkXbox(x.p.ProductId) } : null;
  }
  if (dove === 'switch') {
    const docs = await solr(pulisciSolr(g.titolo) || '*', FQ_SWITCH, 15);
    const uguali = docs.filter((d) => normalizza(d.title) === chiave
      && !/switch 2 edition/i.test(d.title));   // i "Switch 2 Edition" sono spesso pacchetti di aggiornamento
    const codici = await risolviNsuid(uguali);
    const validi = uguali.filter((d) => codici.get(d));
    const x = validi.find((d) => (d.playable_on_txt || []).includes('HAC')) || validi[0];
    return x ? {
      piattaforma: 'switch', codice: codici.get(x), titolo: x.title, sistema: sistema(x),
      link: x.url ? `https://www.nintendo.com${x.url}` : null,
    } : null;
  }
  const d = await scarica(`https://store.steampowered.com/api/storesearch/?l=italian&cc=IT&term=${encodeURIComponent(g.titolo)}`);
  const x = (d?.items || []).find((i) => i.type === 'app' && normalizza(i.name) === chiave);
  return x ? {
    piattaforma: 'steam', codice: String(x.id), titolo: x.name, sistema: 'PC · Steam',
    link: `https://store.steampowered.com/app/${x.id}/`,
  } : null;
}

// ── IsThereAnyDeal (chiave ITAD_KEY, docs.isthereanydeal.com) ───────────────
// Prezzi in euro dei negozi PC per l'Italia, minimo storico in euro, storico dei prezzi Steam.
// Regole d'uso dell'API: uso personale consentito, dati non modificati (link compresi), citare ITAD.
const ITAD = 'https://api.isthereanydeal.com';
export const ITAD_STEAM = 61;   // id del negozio Steam su ITAD (verificato con /service/shops/v1)

async function itad(chiave, percorso, corpo) {
  const r = await fetch(ITAD + percorso, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'ITAD-API-Key': chiave, 'User-Agent': UA, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 429) throw new Error(`ITAD: troppe richieste, riprovare dopo ${r.headers.get('Retry-After') || '?'} s`);
  if (!r.ok) throw new Error(`ITAD ${percorso.split('?')[0]} ${r.status}`);
  return r.json();
}

/** appid Steam → id ITAD (null se ITAD non lo conosce). */
export async function idItad(chiave, appids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(appids)], 200)) {
    const r = await itad(chiave, `/lookup/id/shop/${ITAD_STEAM}/v1`, lotto.map((a) => `app/${a}`));
    for (const a of lotto) fuori[a] = r[`app/${a}`] || null;
  }
  return fuori;
}

/** id ITAD → { migliore, minimo, valuta: 'EUR', fonte: 'itad' }, stessa forma dei dati CheapShark. */
export async function prezziItad(chiave, ids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(ids)], 200)) {
    const [prezzi, minimi] = await Promise.all([
      itad(chiave, '/games/prices/v3?country=IT&vouchers=false', lotto),
      itad(chiave, '/games/historylow/v1?country=IT', lotto),
    ]);
    const basso = new Map((minimi || []).map((m) => [m.id, m.low]));
    for (const p of prezzi || []) {
      const d = [...(p.deals || [])].sort((a, b) => a.price.amount - b.price.amount)[0];
      const low = basso.get(p.id);
      const minimo = low?.price ? { prezzo: low.price.amount, data: (low.timestamp || '').slice(0, 10), negozio: low.shop?.name || null }
        : p.historyLow?.all ? { prezzo: p.historyLow.all.amount, data: null, negozio: null } : null;
      fuori[p.id] = {
        migliore: d ? {
          prezzo: d.price.amount, pieno: d.regular?.amount ?? d.price.amount, sconto: d.cut || 0,
          negozio: d.shop?.name || 'negozio', link: d.url, scade: d.expiry || null,
        } : null,
        minimo, valuta: 'EUR', fonte: 'itad',
      };
    }
  }
  return fuori;
}

/** Storico dei prezzi Steam in Italia (cambi di prezzo) dal giorno indicato: [{ t, prezzo, pieno }]. */
export async function storicoSteamItad(chiave, id, dal = '2022-12-01T00:00:00Z') {
  const r = await itad(chiave, `/games/history/v2?id=${encodeURIComponent(id)}&country=IT&shops=${ITAD_STEAM}&since=${encodeURIComponent(dal)}`);
  return (r || []).filter((x) => x.deal?.price).map((x) => ({ t: x.timestamp, prezzo: x.deal.price.amount, pieno: x.deal.regular?.amount ?? null }));
}

/** Ultimo aumento del prezzo pieno nello storico: { data, da, a } o null. */
export function ultimoRialzo(punti) {
  const ordinati = [...punti].filter((p) => p.pieno > 0).sort((a, b) => a.t.localeCompare(b.t));
  let fuori = null;
  for (let i = 1; i < ordinati.length; i++) {
    const prima = ordinati[i - 1].pieno, dopo = ordinati[i].pieno;
    if (dopo > prima * 1.01 + 0.005) fuori = { data: ordinati[i].t.slice(0, 10), da: prima, a: dopo };
  }
  return fuori;
}

/** Abbonamenti che includono i giochi (Game Pass, EA Play, Ubisoft+…): id ITAD → [{ nome, esce }]. */
export async function abbonamentiItad(chiave, ids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(ids)], 200)) {
    const r = await itad(chiave, '/games/subs/v1?country=IT', lotto);
    for (const id of lotto) fuori[id] = [];
    for (const x of r || []) fuori[x.id] = (x.subs || []).map((s) => ({ nome: s.name, esce: s.leaving || null }));
  }
  return fuori;
}

/**
 * Bundle di un gioco (Humble, Fanatical…): quello in corso al prezzo più basso che lo contiene,
 * e il più economico fra quelli passati. Il prezzo è quello del livello del bundle in cui c'è il gioco.
 * Il link è la pagina del bundle su IsThereAnyDeal, non modificata.
 */
export async function bundleItad(chiave, id) {
  const lista = await itad(chiave, `/games/bundles/v2?id=${encodeURIComponent(id)}&country=IT&expired=true`);
  const ora = Date.now();
  const voci = [];
  for (const b of lista || []) {
    const livello = (b.tiers || []).filter((t) => t.price?.amount > 0 && (t.games || []).some((g) => g.id === id))
      .sort((x, y) => x.price.amount - y.price.amount)[0];
    if (!livello) continue;
    voci.push({
      titolo: String(b.title || '').trim(), negozio: b.page?.name || null,
      prezzo: livello.price.amount, valuta: livello.price.currency,
      giochi: b.counts?.games ?? null, inizio: b.publish || null, fine: b.expiry || null,
      link: b.details || null,
      attivo: (!b.expiry || Date.parse(b.expiry) > ora) && (!b.publish || Date.parse(b.publish) <= ora),
    });
  }
  const euro = (v) => v.valuta === 'EUR';
  const attivo = voci.filter((v) => v.attivo && euro(v)).sort((a, b) => a.prezzo - b.prezzo)[0] || null;
  const passati = voci.filter((v) => !v.attivo && euro(v));
  const minimo = passati.sort((a, b) => a.prezzo - b.prezzo)[0] || null;
  return { attivo, passati: passati.length, minimo };
}

// ── GG.deals (chiave GGDEALS_KEY, gg.deals/api) ──────────────────────────────
// Prezzo più basso nei key shop e suo minimo, in euro. L'API non dice quale negozio lo fa:
// il link è la pagina del gioco su GG.deals, non modificata. Va citata GG.deals.
export const GG_MASSIMO = 100;   // giochi per richiesta; il limite al minuto conta i giochi, non le richieste

/** appid Steam (al massimo 100) → { prezzo, minimo, link } o null se nessun key shop lo vende. */
export async function prezziKeyshop(chiave, appids) {
  const q = new URLSearchParams({ ids: appids.join(','), key: chiave, region: 'it' });
  const r = await fetch(`https://api.gg.deals/v1/prices/by-steam-app-id/?${q}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`GG.deals ${r.status}`);
  const d = await r.json();
  if (!d?.success) throw new Error('GG.deals: risposta senza dati');
  const numero = (x) => (x != null && +x > 0 ? +x : null);
  const fuori = {};
  for (const a of appids) {
    const v = d.data?.[a], p = v?.prices;
    const prezzo = p?.currency === 'EUR' ? numero(p.currentKeyshops) : null;
    fuori[a] = prezzo != null && /^https:\/\/gg\.deals\//.test(v.url || '')
      ? { prezzo, minimo: numero(p.historicalKeyshops), link: v.url } : null;
  }
  return fuori;
}

// ── Classifica voto/prezzo (Metascore di Metacritic, via ITAD) ──────────────
// L'elenco offerte di ITAD si filtra per Metascore: chiedendo un voto alla volta il voto è esatto
// senza aprire la scheda di ogni gioco.

/**
 * Giochi PC con quel Metascore e un prezzo in Italia (anche fuori offerta), con filtri in più
 * (prezzo pieno, data di uscita…) e ordine di ITAD: 'rank' = i più seguiti, 'price' = i più economici.
 */
export async function giochiPerVoto(chiave, voto, { ordine = 'rank', quanti = 10, filtro = {} } = {}) {
  const f = encodeURIComponent(JSON.stringify({ type: [1], price: { min: 0.01, max: null }, ...filtro, metaCritic: { min: voto, max: voto } }));
  const d = await itad(chiave, `/deals/v2?country=IT&limit=${quanti}&sort=${ordine}&mature=false&nondeals=true&filter=${f}`);
  return (d?.list || []).filter((x) => x.type === 'game' && x.deal?.price?.amount > 0).map((x) => ({
    id: x.id, titolo: x.title, voto,
    prezzo: x.deal.price.amount, pieno: x.deal.regular?.amount ?? x.deal.price.amount, sconto: x.deal.cut || 0,
    negozio: x.deal.shop?.name || null, link: x.deal.url || null,
    minimo: x.deal.historyLow?.amount ?? null, scade: x.deal.expiry || null,
    immagine: x.assets?.banner145 || null,
  }));
}

/** id ITAD → appid Steam (null se il gioco non è su Steam). */
export async function appidDaItad(chiave, ids) {
  const fuori = {};
  for (const lotto of aLotti([...new Set(ids)], 500)) {
    const r = await itad(chiave, `/lookup/shop/${ITAD_STEAM}/id/v1`, lotto);
    for (const id of lotto) {
      const app = (r?.[id] || []).find((s) => /^app\/\d+$/.test(s));
      fuori[id] = app ? app.slice(4) : null;
    }
  }
  return fuori;
}

/** Metascore di un gioco (null se non ce l'ha). */
export async function metascore(chiave, id) {
  const d = await itad(chiave, `/games/info/v2?id=${encodeURIComponent(id)}`);
  const m = (d?.reviews || []).find((r) => r.source === 'Metascore');
  return Number.isInteger(m?.score) ? m.score : null;
}
