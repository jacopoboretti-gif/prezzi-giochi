// Prezzi giochi — Worker Cloudflare: API della pagina + controllo prezzi programmato.
//
// Fonti (nessuna chiave):
//   Steam Italia      store.steampowered.com  prezzo in euro e sconto
//   CheapShark        cheapshark.com          migliore offerta fra i negozi ufficiali PC + minimo storico ($, mercato USA).
//                     CheapShark non accetta richieste dai Worker: i suoi dati li scarica GitHub Actions
//                     (strumenti/cheapshark.mjs) e li consegna a /api/interno/pc con la CHIAVE_INTERNA.
//   Nintendo eShop IT api.ec.nintendo.com      prezzo in euro, sconto e scadenza (Switch e Switch 2)
//   Nintendo Europa   searching.nintendo-europe.com  ricerca dei giochi Switch
// Lo storico in euro lo costruisce il Worker stesso, un punto al giorno.
//
// Accesso: ogni lista ha un link segreto (…/#<token>). La pagina manda il token
// nell'intestazione Authorization; nel database c'è solo il suo hash SHA-256.

const UA = 'PrezziGiochi/1.0 (+https://github.com)';
const TOLLERANZA = 0.01;   // $: "minimo storico" se l'offerta è entro un centesimo dal minimo
const VICINO = 0.10;       // "vicino al minimo" se entro il 10%
const PAUSA_AGGIORNA = 5 * 60 * 1000;   // pulsante Aggiorna: al massimo ogni 5 minuti per lista

// ── utilità ─────────────────────────────────────────────────────────────
const json = (dati, status = 200) => new Response(JSON.stringify(dati), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const errore = (status, messaggio) => json({ errore: messaggio }, status);

async function scarica(url, tentativi = 2) {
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

const aLotti = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));
const oggi = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const adesso = () => new Date().toISOString().slice(0, 16);

async function sha256(testo) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testo));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ── fonti: Steam e CheapShark ─────────────────────────────────────────
async function prezziSteam(appids) {
  const fuori = {};
  for (const lotto of aLotti(appids, 40)) {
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

// ── fonti: Nintendo ───────────────────────────────────────────────────
const SOLR = 'https://searching.nintendo-europe.com/it/select';
const CAMPI_SOLR = 'title,nsuid_txt,url,image_url_h2x1_s,price_regular_f,price_discounted_f,price_has_discount_b,system_names_txt,playable_on_txt';
const nsuidEU = (lista) => (lista || []).find((n) => n.startsWith('7001')) || null;
const sistema = (d) => ((d.playable_on_txt || []).includes('BEE') ? 'Nintendo Switch 2' : 'Nintendo Switch');

async function prezziEshop(nsuids) {
  const fuori = {};
  for (const lotto of aLotti(nsuids, 50)) {
    const d = await scarica(`https://api.ec.nintendo.com/v1/price?country=IT&lang=it&ids=${lotto.join(',')}`);
    for (const p of d?.prices || []) {
      const pieno = p.regular_price && +p.regular_price.raw_value;
      if (p.sales_status !== 'onsale' || !pieno) { fuori[p.title_id] = null; continue; }
      const sc = p.discount_price;
      const prezzo = sc ? +sc.raw_value : pieno;
      fuori[p.title_id] = {
        prezzo, pieno, sconto: sc ? Math.round((1 - prezzo / pieno) * 100) : 0,
        fine: sc?.end_datetime || null,
      };
    }
  }
  return fuori;
}

function pulisciSolr(q) {
  return q.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function cercaSwitch(q) {
  const fq = 'type:GAME AND (playable_on_txt:HAC OR playable_on_txt:BEE) AND nsuid_txt:*';
  const url = `${SOLR}?q=${encodeURIComponent(pulisciSolr(q))}&fq=${encodeURIComponent(fq)}&rows=12&wt=json&fl=${CAMPI_SOLR}`;
  const d = await scarica(url);
  return (d?.response?.docs || []).map((x) => ({
    piattaforma: 'switch', codice: nsuidEU(x.nsuid_txt), titolo: x.title, sistema: sistema(x),
    immagine: x.image_url_h2x1_s || null,
    prezzo: x.price_has_discount_b ? x.price_discounted_f : (x.price_regular_f > 0 ? x.price_regular_f : null),
    pieno: x.price_regular_f > 0 ? x.price_regular_f : null,
  })).filter((x) => x.codice);
}

async function cercaSteam(q) {
  const d = await scarica(`https://store.steampowered.com/api/storesearch/?l=italian&cc=IT&term=${encodeURIComponent(q)}`);
  return (d?.items || []).filter((x) => x.type === 'app').map((x) => ({
    piattaforma: 'steam', codice: String(x.id), titolo: x.name, sistema: 'PC · Steam',
    immagine: x.tiny_image || null,
    prezzo: x.price ? x.price.final / 100 : null,
    pieno: x.price ? x.price.initial / 100 : null,
  }));
}

// Scheda di un gioco presa dalla fonte, non dal browser: titolo e link non si possono falsificare.
async function scheda(piattaforma, codice) {
  if (piattaforma === 'steam') {
    if (!/^\d{1,9}$/.test(codice)) return null;
    const d = await scarica(`https://store.steampowered.com/api/appdetails?appids=${codice}&cc=it&l=italian&filters=basic`);
    const v = d?.[codice];
    if (!v?.success) return null;
    return {
      titolo: v.data.name, sistema: null,
      immagine: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${codice}/header.jpg`,
      link: `https://store.steampowered.com/app/${codice}/`,
    };
  }
  if (!/^7001\d{10}$/.test(codice)) return null;
  const d = await scarica(`${SOLR}?q=*&fq=${encodeURIComponent(`nsuid_txt:${codice}`)}&rows=1&wt=json&fl=${CAMPI_SOLR}`);
  const x = d?.response?.docs?.[0];
  if (!x) return null;
  return {
    titolo: x.title, sistema: sistema(x), immagine: x.image_url_h2x1_s || null,
    link: x.url ? `https://www.nintendo.com${x.url}` : null,
  };
}

// ── stato di un gioco ─────────────────────────────────────────────────
function classifica(g, negozio, cs, minVisto) {
  if (g.piattaforma === 'switch') {
    if (negozio?.sconto > 0 && minVisto != null && negozio.prezzo <= minVisto + 0.001) return 'visto';
    return negozio?.sconto > 0 ? 'sconto' : (negozio ? 'pieno' : 'pieno');
  }
  const b = cs?.migliore, atl = cs?.minimo;
  if (b && atl) {
    if (b.prezzo <= atl.prezzo + TOLLERANZA) return 'minimo';
    if (b.prezzo <= atl.prezzo * (1 + VICINO)) return 'vicino';
  }
  if (negozio?.sconto > 0 || b?.sconto >= 5) return 'sconto';
  return 'pieno';
}

async function minimiVisti(db, ids) {
  if (!ids.length) return {};
  const fuori = {};
  for (const lotto of aLotti(ids, 90)) {
    const { results } = await db.prepare(
      `SELECT gioco_id, d, eur FROM storico WHERE eur IS NOT NULL AND gioco_id IN (${lotto.map(() => '?').join(',')}) ORDER BY d`,
    ).bind(...lotto).all();
    for (const r of results) {
      const m = fuori[r.gioco_id] ||= { prezzo: r.eur, data: r.d, da: r.d };
      if (r.eur < m.prezzo) { m.prezzo = r.eur; m.data = r.d; }
    }
  }
  return fuori;
}

// Aggiorna i giochi indicati: prezzi, storico, stato. Restituisce i cambiamenti per gli avvisi.
async function aggiornaGiochi(env, giochi, { giroAvvisi = false } = {}) {
  const db = env.DB;
  const steam = giochi.filter((g) => g.piattaforma === 'steam');
  const sw = giochi.filter((g) => g.piattaforma === 'switch');

  const [pSteam, pSw] = await Promise.all([
    steam.length ? prezziSteam(steam.map((g) => g.codice)) : {},
    sw.length ? prezziEshop(sw.map((g) => g.codice)) : {},
  ]);

  const giorno = oggi();
  const scritture = [];
  for (const g of giochi) {
    const negozio = g.piattaforma === 'steam' ? pSteam[g.codice] : pSw[g.codice];
    const cs = g.piattaforma === 'steam' && g.pc ? JSON.parse(g.pc) : null;
    g._negozio = negozio; g._cs = cs;
    scritture.push(db.prepare(
      `INSERT INTO storico (gioco_id, d, eur, usd) VALUES (?, ?, ?, ?)
       ON CONFLICT (gioco_id, d) DO UPDATE SET
         eur = CASE WHEN excluded.eur IS NULL THEN eur WHEN eur IS NULL THEN excluded.eur ELSE MIN(eur, excluded.eur) END,
         usd = CASE WHEN excluded.usd IS NULL THEN usd WHEN usd IS NULL THEN excluded.usd ELSE MIN(usd, excluded.usd) END`,
    ).bind(g.id, giorno, negozio?.prezzo ?? null, cs?.migliore?.prezzo ?? null));
  }
  if (scritture.length) await db.batch(scritture);

  const minimi = await minimiVisti(db, giochi.map((g) => g.id));
  const cambi = [];
  const aggiorna = [];
  for (const g of giochi) {
    // Gli avvisi confrontano con l'ultimo giro programmato: un "Aggiorna" a mano non li fa perdere.
    const avvisato = g.avvisato ? JSON.parse(g.avvisato) : null;
    const stato = classifica(g, g._negozio, g._cs, minimi[g.id]?.prezzo);
    const dati = { negozio: g._negozio, cheapshark: g._cs };
    if (giroAvvisi) {
      if (avvisato) cambi.push({ gioco: g, prima: avvisato, dopo: dati, stato });
      aggiorna.push(db.prepare('UPDATE giochi SET stato = ?, dati = ?, aggiornato = ?, avvisato = ? WHERE id = ?')
        .bind(stato, JSON.stringify(dati), adesso(), JSON.stringify({ stato, prezzo: g._negozio?.prezzo ?? null }), g.id));
    } else {
      aggiorna.push(db.prepare('UPDATE giochi SET stato = ?, dati = ?, aggiornato = ? WHERE id = ?')
        .bind(stato, JSON.stringify(dati), adesso(), g.id));
    }
  }
  if (aggiorna.length) await db.batch(aggiorna);
  return cambi;
}

// ── avvisi Telegram ───────────────────────────────────────────────────
const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
const usd = (x) => '$ ' + x.toFixed(2).replace('.', ',');

function righeAvviso(c, obiettivo) {
  const t = c.gioco.titolo, righe = [];
  const s = c.dopo.negozio, pp = c.prima?.prezzo;
  const dove = c.gioco.piattaforma === 'switch' ? 'eShop' : 'Steam';
  if (c.stato === 'minimo' && c.prima.stato !== 'minimo') {
    const b = c.dopo.cheapshark.migliore;
    righe.push(`🟢 ${t}: minimo storico! ${usd(b.prezzo)} su ${b.negozio} (-${b.sconto}%)`);
  }
  if (s && pp != null && s.prezzo < pp) {
    righe.push(`⬇️ ${t} su ${dove}: ${eur(s.prezzo)} (era ${eur(pp)}, -${s.sconto}%)${c.stato === 'visto' ? ' — il più basso visto finora' : ''}`);
  }
  if (obiettivo && s && s.prezzo <= obiettivo && !(pp != null && pp <= obiettivo)) {
    righe.push(`🎯 ${t}: ${eur(s.prezzo)} su ${dove}, sotto il tuo obiettivo di ${eur(obiettivo)}`);
  }
  return righe;
}

async function mandaAvvisi(env, cambi, origine) {
  if (!env.TELEGRAM_BOT_TOKEN || !cambi.length) return;
  const { results: liste } = await env.DB.prepare(
    "SELECT id, telegram_chat FROM liste WHERE avvisi = 1 AND telegram_chat IS NOT NULL AND telegram_chat != ''",
  ).all();
  for (const l of liste) {
    const { results: seg } = await env.DB.prepare('SELECT gioco_id, obiettivo FROM seguiti WHERE lista_id = ?').bind(l.id).all();
    const ob = new Map(seg.map((s) => [s.gioco_id, s.obiettivo]));
    const righe = cambi.filter((c) => ob.has(c.gioco.id)).flatMap((c) => righeAvviso(c, ob.get(c.gioco.id)));
    if (!righe.length) continue;
    try {
      await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: l.telegram_chat, disable_web_page_preview: true,
          text: `🎮 Prezzi giochi\n\n${righe.join('\n')}${origine ? `\n\n${origine}` : ''}`,
        }),
      });
    } catch (e) { console.log('Telegram non raggiunto', e.message); }
  }
}

// ── API ───────────────────────────────────────────────────────────────
async function lista(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return null;
  return env.DB.prepare('SELECT id, nome, telegram_chat, avvisi FROM liste WHERE id = ?').bind(await sha256(token)).first();
}

async function statoLista(env, l) {
  const { results: giochi } = await env.DB.prepare(
    `SELECT g.*, s.obiettivo, s.aggiunto FROM seguiti s JOIN giochi g ON g.id = s.gioco_id WHERE s.lista_id = ?`,
  ).bind(l.id).all();
  const ids = giochi.map((g) => g.id);
  const storico = {};
  for (const lotto of aLotti(ids, 90)) {
    const { results } = await env.DB.prepare(
      `SELECT gioco_id, d, eur, usd FROM storico WHERE gioco_id IN (${lotto.map(() => '?').join(',')}) ORDER BY d`,
    ).bind(...lotto).all();
    for (const r of results) (storico[r.gioco_id] ||= []).push({ d: r.d, eur: r.eur, usd: r.usd });
  }
  const minimi = await minimiVisti(env.DB, ids);
  const giro = await env.DB.prepare("SELECT valore FROM meta WHERE chiave = 'ultimo_giro'").first();
  return {
    lista: { nome: l.nome, avvisi: !!l.avvisi, telegram: !!l.telegram_chat },
    ultimo_giro: giro?.valore || null,
    giochi: giochi.map((g) => {
      const dati = g.dati ? JSON.parse(g.dati) : {};
      return {
        id: g.id, piattaforma: g.piattaforma, codice: g.codice, titolo: g.titolo, sistema: g.sistema,
        immagine: g.immagine, link: g.link, stato: g.stato, aggiornato: g.aggiornato,
        negozio: dati.negozio || null, cheapshark: dati.cheapshark || null,
        minimo_visto: minimi[g.id] || null, obiettivo: g.obiettivo, aggiunto: g.aggiunto,
        storico: (storico[g.id] || []).slice(-180),
      };
    }),
  };
}

async function api(request, env, url) {
  const percorso = url.pathname;
  const metodo = request.method;

  // Le modifiche arrivano solo dalla pagina stessa.
  if (metodo !== 'GET') {
    const o = request.headers.get('Origin');
    if (o && o !== url.origin) return errore(403, 'origine non ammessa');
  }

  if (percorso.startsWith('/api/interno/')) return interno(request, env, percorso, metodo);

  const l = await lista(request, env);
  if (!l) return errore(401, 'Link della lista mancante o non valido');

  if (percorso === '/api/stato' && metodo === 'GET') return json(await statoLista(env, l));

  if (percorso === '/api/cerca' && metodo === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const p = url.searchParams.get('piattaforma');
    if (q.length < 2) return json([]);
    try {
      return json(p === 'switch' ? await cercaSwitch(q) : await cercaSteam(q));
    } catch {
      return errore(502, `${p === 'switch' ? 'Il negozio Nintendo' : 'Steam'} non risponde, riprova tra poco`);
    }
  }

  if (percorso === '/api/giochi' && metodo === 'POST') {
    let d;
    try { d = await request.json(); } catch { return errore(400, 'richiesta non valida'); }
    const piattaforma = d.piattaforma === 'switch' ? 'switch' : 'steam';
    const codice = String(d.codice || '');
    const conta = await env.DB.prepare('SELECT COUNT(*) n FROM seguiti WHERE lista_id = ?').bind(l.id).first();
    if (conta.n >= 200) return errore(409, 'Lista piena: al massimo 200 giochi');

    let g = await env.DB.prepare('SELECT * FROM giochi WHERE piattaforma = ? AND codice = ?').bind(piattaforma, codice).first();
    if (!g) {
      let s;
      try { s = await scheda(piattaforma, codice); } catch { return errore(502, 'Il negozio non risponde, riprova tra poco'); }
      if (!s) return errore(404, 'Gioco non trovato nel negozio');
      g = await env.DB.prepare(
        'INSERT INTO giochi (piattaforma, codice, titolo, immagine, link, sistema) VALUES (?, ?, ?, ?, ?, ?) RETURNING *',
      ).bind(piattaforma, codice, s.titolo, s.immagine, s.link, s.sistema).first();
    }
    const r = await env.DB.prepare('INSERT OR IGNORE INTO seguiti (lista_id, gioco_id) VALUES (?, ?)').bind(l.id, g.id).run();
    if (!r.meta.changes) return errore(409, `${g.titolo} è già nella lista`);
    if (!g.aggiornato) {
      try { await aggiornaGiochi(env, [g]); } catch (e) { console.log('primo prezzo non riuscito', e.message); }
    }
    return json(await statoLista(env, l));
  }

  const m = percorso.match(/^\/api\/giochi\/(\d+)$/);
  if (m && metodo === 'PATCH') {
    let ob;
    try { ob = (await request.json()).obiettivo; } catch { return errore(400, 'richiesta non valida'); }
    ob = ob === null || ob === '' || ob === undefined ? null : Math.round(Number(ob) * 100) / 100;
    if (ob !== null && !(ob > 0 && ob < 1000)) return errore(400, 'Prezzo obiettivo non valido');
    await env.DB.prepare('UPDATE seguiti SET obiettivo = ? WHERE lista_id = ? AND gioco_id = ?').bind(ob, l.id, +m[1]).run();
    return json(await statoLista(env, l));
  }
  if (m && metodo === 'DELETE') {
    await env.DB.prepare('DELETE FROM seguiti WHERE lista_id = ? AND gioco_id = ?').bind(l.id, +m[1]).run();
    return json(await statoLista(env, l));
  }

  if (percorso === '/api/aggiorna' && metodo === 'POST') {
    const chiave = `aggiorna:${l.id}`;
    const ultimo = await env.DB.prepare('SELECT valore FROM meta WHERE chiave = ?').bind(chiave).first();
    if (ultimo && Date.now() - +ultimo.valore < PAUSA_AGGIORNA) {
      return errore(429, 'Prezzi appena controllati: riprova tra qualche minuto');
    }
    await env.DB.prepare('INSERT OR REPLACE INTO meta (chiave, valore) VALUES (?, ?)').bind(chiave, String(Date.now())).run();
    const { results } = await env.DB.prepare(
      'SELECT g.* FROM giochi g JOIN seguiti s ON s.gioco_id = g.id WHERE s.lista_id = ?',
    ).bind(l.id).all();
    try { await aggiornaGiochi(env, results); } catch { return errore(502, 'Una fonte non risponde, riprova tra poco'); }
    return json(await statoLista(env, l));
  }

  if (percorso === '/api/impostazioni' && metodo === 'POST') {
    let d;
    try { d = await request.json(); } catch { return errore(400, 'richiesta non valida'); }
    await env.DB.prepare('UPDATE liste SET avvisi = ? WHERE id = ?').bind(d.avvisi ? 1 : 0, l.id).run();
    return json(await statoLista(env, { ...l, avvisi: d.avvisi ? 1 : 0 }));
  }

  return errore(404, 'non trovato');
}

// ── interno: consegna dei dati CheapShark da GitHub Actions ───────────
async function chiaveGiusta(request, env) {
  const atteso = env.CHIAVE_INTERNA;
  const dato = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!atteso || dato.length !== atteso.length) return false;
  const enc = new TextEncoder();
  return crypto.subtle.timingSafeEqual(enc.encode(dato), enc.encode(atteso));
}

async function interno(request, env, percorso, metodo) {
  if (!(await chiaveGiusta(request, env))) return errore(401, 'chiave interna mancante');
  if (percorso === '/api/interno/pc' && metodo === 'GET') {
    const { results } = await env.DB.prepare(
      "SELECT id, codice, cs_id FROM giochi WHERE piattaforma = 'steam' AND id IN (SELECT DISTINCT gioco_id FROM seguiti)",
    ).all();
    return json(results);
  }
  if (percorso === '/api/interno/pc' && metodo === 'POST') {
    let d;
    try { d = await request.json(); } catch { return errore(400, 'richiesta non valida'); }
    const scritture = (d.giochi || []).slice(0, 2000).map((g) => env.DB.prepare(
      "UPDATE giochi SET cs_id = COALESCE(?, cs_id), pc = ? WHERE id = ? AND piattaforma = 'steam'",
    ).bind(g.cs_id ? String(g.cs_id).slice(0, 20) : null, JSON.stringify({
      migliore: g.migliore || null, minimo: g.minimo || null, preso: adesso(),
    }).slice(0, 4000), +g.id));
    for (const lotto of aLotti(scritture, 50)) await env.DB.batch(lotto);
    return json({ ok: true, aggiornati: scritture.length });
  }
  return errore(404, 'non trovato');
}

// ── controllo programmato ─────────────────────────────────────────────
async function giro(env, origine) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM giochi WHERE id IN (SELECT DISTINCT gioco_id FROM seguiti)',
  ).all();
  const cambi = await aggiornaGiochi(env, results, { giroAvvisi: true });
  await env.DB.prepare("INSERT OR REPLACE INTO meta (chiave, valore) VALUES ('ultimo_giro', ?)").bind(adesso()).run();
  await mandaAvvisi(env, cambi, origine);
  console.log(`giro: ${results.length} giochi aggiornati`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(request, env, url);
      } catch (e) {
        console.log('errore API', e.stack || e.message);
        return errore(500, 'Errore interno, riprova');
      }
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(giro(env, env.INDIRIZZO || ''));
  },
};
