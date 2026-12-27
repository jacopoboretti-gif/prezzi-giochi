// Prezzi giochi — Worker Cloudflare: API della pagina + controllo prezzi programmato.
//
// Fonti (nessuna chiave):
//   Steam Italia      store.steampowered.com  prezzo in euro, sconto, categorie co-op
//   CheapShark        cheapshark.com          migliore offerta fra i negozi ufficiali PC + minimo storico ($, mercato USA).
//                     CheapShark non accetta richieste dai Worker: i suoi dati li scarica GitHub Actions
//                     (strumenti/cheapshark.mjs) e li consegna a /api/interno/pc con la CHIAVE_INTERNA.
//   IsThereAnyDeal    api.isthereanydeal.com  (con ITAD_KEY) offerte PC in euro per l'Italia, minimo storico in euro,
//                     storico Steam per la stima ai saldi. Se manca o non risponde, valgono i dati CheapShark.
//   GG.deals          api.gg.deals  (con GGDEALS_KEY) prezzo più basso nei key shop, in euro: riga a parte, solo per le
//                     liste che la accendono; lì conta per obiettivo, piano e avvisi, mai per stato e storico.
//   Nintendo eShop IT api.ec.nintendo.com      prezzo in euro, sconto e scadenza (Switch e Switch 2)
//   Xbox Italia       displaycatalog.mp.microsoft.com  prezzo in euro, sconto e scadenza; catalog.gamepass.com per Game Pass.
//                     Catalogo pubblico ma non documentato: se non risponde, i giochi Xbox tengono gli ultimi dati.
//   Nintendo Europa   searching.nintendo-europe.com  ricerca, schede e numero di giocatori
//   Epic Games Store  giochi gratis della settimana e in arrivo (fonte ufficiale)
//   GamerPower        gamerpower.com/api  giochi regalati negli altri negozi (chiede un link a GamerPower.com)
//   LootScraper       feed.eikowagenknecht.com  giochi PC regalati con Amazon Prime (Amazon non ha un elenco pubblico)
// Lo storico in euro lo costruisce il Worker stesso, un punto al giorno.
//
// Accesso: ogni lista ha un link segreto (…/#<token>). La pagina manda il token
// nell'intestazione Authorization; nel database c'è solo il suo hash SHA-256.
// Inviti: una lista col permesso (puo_invitare) crea link monouso (…/#invito=<codice>, 14 giorni);
// chi lo apre sceglie il nome e riceve il suo link personale, già collegato come amico.
//
// In più: verdetto "compra o aspetta" (verdetto.js + calendario.js), gemelli PC/Switch/Xbox,
// radar co-op fra liste di amici, guardiano del rimborso (rimborso.js), stima del prezzo ai saldi
// (stima.js, con lo storico di IsThereAnyDeal), piano acquisti col budget (piano.js), giochi regalati (regali.js),
// classifica voto Metacritic / prezzo (classifica.js, si aggiorna quando la si apre),
// italiano, abbonamenti e bundle (extra.js, quando si apre la pagina), prezzo pieno alzato (rialzo).

import { abbonamentiXbox, aLotti, cercaGemello, cercaSteam, cercaSwitch, cercaXbox, copertinaDaRifare, copertinaSteam, GG_MASSIMO, idItad, prezziEshop, prezziItad, prezziKeyshop, prezziSteam, prezziXbox, scheda, storicoSteamItad, ultimoRialzo } from './fonti.js';
import { saldiSteam } from './calendario.js';
import { verdetto } from './verdetto.js';
import { guardia, rigaAvvisoRimborso } from './rimborso.js';
import { minimiPerStagione, stimaSaldo } from './stima.js';
import { piano, prezzoMinimo, prezzoOggi } from './piano.js';
import { minore, normalizza, riscatto, tuttiRegali } from './regali.js';
import { aggiornaCategoria, daRifare, leggiCategorie } from './classifica.js';
import { arricchisci } from './extra.js';

const TOLLERANZA = 0.01;   // $: "minimo storico" se l'offerta è entro un centesimo dal minimo
const VICINO = 0.10;       // "vicino al minimo" se entro il 10%
const PAUSA_AGGIORNA = 5 * 60 * 1000;   // pulsante Aggiorna: al massimo ogni 5 minuti per lista
const GEMELLI_PER_GIRO = 6;             // ricerche di gemelli per controllo (limite di richieste del piano gratuito)
const COPERTINE_PER_GIRO = 3;            // copertine Steam ricontrollate per volta (stesso limite di richieste)
const RICERCA_GEMELLO_OGNI = 30;        // giorni: un gioco senza gemello si ricontrolla (arrivano nuove versioni)
const TENTATIVI_AMICO = 20;             // codici amico sbagliati al giorno per lista
const STAGIONI_PER_GIRO = 15;           // storici ITAD per controllo (1 richiesta a gioco; limite 100 ogni 5 minuti)
const STAGIONI_OGNI = 20;               // giorni: lo storico per stagione si ricalcola (dopo ogni saldo cambia)
const INVITO_GIORNI = 14;               // un invito non usato scade
const INVITI_APERTI_MAX = 10;           // inviti non ancora usati per lista
const INVITATI_MAX = 25;                // liste nate dagli inviti di una lista
const INVITI_SBAGLIATI_MAX = 100;       // codici d'invito sbagliati al giorno, in tutto
const REGALI_OGNI = 6 * 3600 * 1000;    // i regali si ricontrollano anche aprendo la pagina, se più vecchi di 6 ore
const RIALZO_AVVISO_GIORNI = 7;          // un prezzo pieno alzato si avvisa solo se recente
const REGALI_AVVISO_MAX = 6;            // regali nuovi per messaggio Telegram (prima quelli della lista e i più ricchi)

// Le altre due piattaforme di ogni gioco: colonna "gemello" e colonna "gemello2".
const ALTRE = { steam: ['switch', 'xbox'], switch: ['steam', 'xbox'], xbox: ['steam', 'switch'] };
const PIATTAFORME = Object.keys(ALTRE);
const NEGOZIO = { steam: 'Steam', switch: 'eShop', xbox: 'Xbox Store' };

// ── utilità ─────────────────────────────────────────────────────────────
const json = (dati, status = 200) => new Response(JSON.stringify(dati), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const errore = (status, messaggio) => json({ errore: messaggio }, status);
const oggi = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const adesso = () => new Date().toISOString().slice(0, 16);
const leggiJson = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
const segnaposti = (n) => Array(n).fill('?').join(',');

async function sha256(testo) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testo));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stringa casuale sicura in base64url (32 byte = 256 bit). */
function casuale(byte = 32) {
  const b = crypto.getRandomValues(new Uint8Array(byte));
  return btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
const CODICE_INVITO = /^[A-Za-z0-9_-]{30,80}$/;
const nomeValido = (n) => {
  const t = String(n ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return t.length >= 1 && t.length <= 30 ? t : null;
};

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // niente 0/O, 1/I
function nuovoCodiceAmico() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  const c = [...b].map((x) => ALFABETO[x % ALFABETO.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

// ── stato di un gioco ─────────────────────────────────────────────────
function classifica(g, negozio, cs, minVisto) {
  if (g.piattaforma !== 'steam') {
    if (negozio?.sconto > 0 && minVisto != null && negozio.prezzo <= minVisto + 0.001) return 'visto';
    return negozio?.sconto > 0 ? 'sconto' : 'pieno';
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
  const fuori = {};
  for (const lotto of aLotti(ids, 90)) {
    const { results } = await db.prepare(
      `SELECT gioco_id, d, eur FROM storico WHERE eur IS NOT NULL AND gioco_id IN (${segnaposti(lotto.length)}) ORDER BY d`,
    ).bind(...lotto).all();
    for (const r of results) {
      const m = fuori[r.gioco_id] ||= { prezzo: r.eur, data: r.d, da: r.d };
      if (r.eur < m.prezzo) { m.prezzo = r.eur; m.data = r.d; }
    }
  }
  return fuori;
}

// IsThereAnyDeal: offerte in euro per i giochi Steam. Mai bloccante: se non risponde si usa CheapShark.
async function offerteItad(env, giochi) {
  if (!env.ITAD_KEY || !giochi.length) return {};
  try {
    const senza = giochi.filter((g) => !g.itad_id);
    if (senza.length) {
      const ids = await idItad(env.ITAD_KEY, senza.map((g) => g.codice));
      const scritture = [];
      for (const g of senza) {
        g.itad_id = ids[g.codice] || '';   // '' = cercato, ITAD non lo conosce
        scritture.push(env.DB.prepare('UPDATE giochi SET itad_id = ? WHERE id = ?').bind(g.itad_id, g.id));
      }
      for (const lotto of aLotti(scritture, 50)) await env.DB.batch(lotto);
    }
    const conId = giochi.filter((g) => g.itad_id);
    if (!conId.length) return {};
    const prezzi = await prezziItad(env.ITAD_KEY, conId.map((g) => g.itad_id));
    const preso = adesso();
    return Object.fromEntries(conId.filter((g) => prezzi[g.itad_id]).map((g) => [g.id, { ...prezzi[g.itad_id], preso }]));
  } catch (e) {
    console.log('ITAD non disponibile, uso CheapShark:', e.message);
    return {};
  }
}

// Key shop: id gioco → { prezzo, minimo, link, preso }. Mai bloccante: se GG.deals non risponde,
// o i giochi sono più di quanti ne accetta al minuto, resta il dato precedente con la sua data.
async function prezziChiavi(env, giochi) {
  const prima = Object.fromEntries(giochi.map((g) => [g.id, leggiJson(g.dati)?.keyshop ?? null]));
  if (!env.GGDEALS_KEY || !giochi.length) return prima;
  const da = [...giochi].sort((a, b) => (prima[a.id]?.preso || '').localeCompare(prima[b.id]?.preso || '')).slice(0, GG_MASSIMO);
  try {
    const p = await prezziKeyshop(env.GGDEALS_KEY, da.map((g) => g.codice));
    const preso = adesso();
    for (const g of da) prima[g.id] = { ...(p[g.codice] || { prezzo: null }), preso };
  } catch (e) { console.log('key shop non aggiornati:', e.message); }
  return prima;
}

// Storico per stagione di saldi (stima ai saldi): pochi giochi per volta, i più vecchi prima.
async function aggiornaStagioni(env, giochi, massimo) {
  if (!env.ITAD_KEY) return 0;
  const limite = new Date(Date.now() - STAGIONI_OGNI * 86_400_000).toISOString().slice(0, 10);
  const da = giochi.filter((g) => g.piattaforma === 'steam' && g.itad_id && (!g.stagioni_preso || g.stagioni_preso < limite))
    .sort((a, b) => (a.stagioni_preso || '').localeCompare(b.stagioni_preso || '')).slice(0, massimo);
  let fatti = 0;
  for (const g of da) {
    try {
      const punti = await storicoSteamItad(env.ITAD_KEY, g.itad_id);
      const st = minimiPerStagione(punti);
      // Ultimo aumento del prezzo pieno su Steam: si tiene il più recente fra ITAD e i nostri controlli.
      const r = ultimoRialzo(punti), prima = leggiJson(g.rialzo);
      if (r && (!prima || r.data > prima.data)) g.rialzo = JSON.stringify(r);
      await env.DB.prepare('UPDATE giochi SET stagioni = ?, stagioni_preso = ?, rialzo = ? WHERE id = ?')
        .bind(st ? JSON.stringify(st) : null, oggi(), g.rialzo ?? null, g.id).run();
      fatti++;
    } catch (e) { console.log('storico ITAD non preso per', g.titolo, e.message); break; }   // limite raggiunto: si riprende al giro dopo
  }
  return fatti;
}

// ── giochi regalati ────────────────────────────────────────────────────
async function aggiornaRegali(env) {
  const { regali, fonti } = await tuttiRegali();
  const ora = adesso();
  const scritture = regali.map((r) => env.DB.prepare(
    `INSERT INTO regali (id, fonte, titolo, negozio, piattaforma, immagine, link, valore, valuta, inizio, fine, stato, nota, primo, visto)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET titolo = excluded.titolo, negozio = excluded.negozio, piattaforma = excluded.piattaforma,
       immagine = excluded.immagine, link = excluded.link, valore = excluded.valore, valuta = excluded.valuta, inizio = excluded.inizio,
       fine = excluded.fine, stato = excluded.stato, nota = excluded.nota, visto = excluded.visto`,
  ).bind(r.id, r.fonte, r.titolo, r.negozio, r.piattaforma, r.immagine, r.link, r.valore, r.valuta, r.inizio, r.fine, r.stato, r.nota, ora, ora));
  // Un regalo che la sua fonte non elenca più è finito; quelli scaduti si tolgono comunque.
  for (const f of fonti) scritture.push(env.DB.prepare('DELETE FROM regali WHERE fonte = ? AND visto < ?').bind(f, ora));
  scritture.push(env.DB.prepare("DELETE FROM regali WHERE stato = 'ora' AND fine IS NOT NULL AND fine < ?").bind(ora));
  scritture.push(env.DB.prepare('DELETE FROM regali_presi WHERE regalo_id NOT IN (SELECT id FROM regali)'));
  scritture.push(env.DB.prepare("INSERT OR REPLACE INTO meta (chiave, valore) VALUES ('regali_preso', ?)").bind(String(Date.now())));
  for (const lotto of aLotti(scritture, 50)) await env.DB.batch(lotto);
  return regali.length;
}

async function regaliAttivi(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM regali WHERE stato = 'prossimo' OR fine IS NULL OR fine > ? ORDER BY stato, fine IS NULL, fine",
  ).bind(adesso()).all();
  return results;
}

/** Regalo attivo per un gioco della lista (stesso titolo e piattaforma). */
function regaloPer(g, perTitolo) {
  if (g.piattaforma === 'xbox') return null;   // le fonti dei regali coprono PC e Switch
  const r = perTitolo.get(normalizza(g.titolo));
  return r && r.stato === 'ora' && r.piattaforma === (g.piattaforma === 'switch' ? 'switch' : 'pc') ? r : null;
}

const vistaRegalo = (r) => ({
  id: r.id, titolo: r.titolo, negozio: r.negozio, piattaforma: r.piattaforma, immagine: r.immagine, link: r.link,
  valore: r.valore, valuta: r.valuta, inizio: r.inizio, fine: r.fine, stato: r.stato, nota: r.nota, fonte: r.fonte,
  minore: minore(r), nuovo: Date.now() - Date.parse(r.primo + 'Z') < 2 * 86_400_000,
});

// Cerca il gemello (stesso gioco sull'altra piattaforma) per i giochi che non l'hanno ancora cercato.
async function cercaGemelli(db, giochi, massimo) {
  const limite = new Date(Date.now() - RICERCA_GEMELLO_OGNI * 86_400_000).toISOString().slice(0, 10);
  const daCercare = ['gemello', 'gemello2'].flatMap((col, i) => giochi
    .filter((g) => !g[col] && (!g[`${col}_cercato`] || g[`${col}_cercato`] < limite))
    .map((g) => ({ g, col, dove: ALTRE[g.piattaforma][i] }))).slice(0, massimo);
  for (const { g, col, dove } of daCercare) {
    let gm = null;
    try { gm = await cercaGemello(g, dove); } catch (e) { console.log('gemello non cercato', dove, g.titolo, e.message); continue; }
    g[col] = gm ? JSON.stringify(gm) : null;
    g[`${col}_cercato`] = oggi();
    await db.prepare(`UPDATE giochi SET ${col} = ?, ${col}_cercato = ? WHERE id = ?`).bind(g[col], g[`${col}_cercato`], g.id).run();
  }
}

// Copertine salvate con l'indirizzo fisso (per i giochi recenti dà 404): si riprendono dalla scheda.
async function riparaCopertine(db, giochi) {
  for (const g of giochi.filter(copertinaDaRifare).slice(0, COPERTINE_PER_GIRO)) {
    try {
      g.immagine = await copertinaSteam(g.codice);
      await db.prepare('UPDATE giochi SET immagine = ? WHERE id = ?').bind(g.immagine, g.id).run();
    } catch (e) { console.log('copertina non presa', g.titolo, e.message); }
  }
}

// Aggiorna i giochi indicati: prezzi (anche dei gemelli), storico, stato.
// Con giroAvvisi restituisce i cambiamenti rispetto al giro programmato precedente.
async function aggiornaGiochi(env, giochi, { giroAvvisi = false, gemelli = 2 } = {}) {
  const db = env.DB;
  await cercaGemelli(db, giochi, gemelli);
  await riparaCopertine(db, giochi);

  const codici = { steam: [], switch: [], xbox: [] };
  for (const g of giochi) {
    codici[g.piattaforma].push(g.codice);
    for (const gm of [leggiJson(g.gemello), leggiJson(g.gemello2)]) if (gm) codici[gm.piattaforma].push(gm.codice);
  }
  const [pSteam, pSw, pXbox, pItad, pChiavi] = await Promise.all([
    codici.steam.length ? prezziSteam(codici.steam) : {},
    codici.switch.length ? prezziEshop(codici.switch) : {},
    codici.xbox.length ? prezziXbox(codici.xbox).catch((e) => { console.log('Xbox non disponibile:', e.message); return null; }) : {},
    offerteItad(env, giochi.filter((g) => g.piattaforma === 'steam')),
    prezziChiavi(env, giochi.filter((g) => g.piattaforma === 'steam')),
  ]);
  const prezzi = { steam: pSteam, switch: pSw, xbox: pXbox };
  const prezzo = (p, c) => prezzi[p]?.[c] ?? null;
  // Senza il catalogo Xbox quei giochi restano com'erano, con la data dell'ultimo controllo riuscito.
  if (!pXbox) giochi = giochi.filter((g) => g.piattaforma !== 'xbox');
  const prezzoGemello = (testo, prima) => {
    const gm = leggiJson(testo);
    return !gm ? null : prezzi[gm.piattaforma] ? prezzo(gm.piattaforma, gm.codice) : leggiJson(prima);
  };

  const giorno = oggi();
  const scritture = [];
  for (const g of giochi) {
    g._negozio = prezzo(g.piattaforma, g.codice);
    // Offerte PC: IsThereAnyDeal (euro, Italia) se disponibile, altrimenti CheapShark (dollari, USA).
    g._cs = g.piattaforma === 'steam' ? (pItad[g.id] || leggiJson(g.pc)) : null;
    g._gemelloPrezzo = prezzoGemello(g.gemello, g.gemello_prezzo);
    g._gemello2Prezzo = prezzoGemello(g.gemello2, g.gemello2_prezzo);
    scritture.push(db.prepare(
      `INSERT INTO storico (gioco_id, d, eur, usd) VALUES (?, ?, ?, ?)
       ON CONFLICT (gioco_id, d) DO UPDATE SET
         eur = CASE WHEN excluded.eur IS NULL THEN eur WHEN eur IS NULL THEN excluded.eur ELSE MIN(eur, excluded.eur) END,
         usd = CASE WHEN excluded.usd IS NULL THEN usd WHEN usd IS NULL THEN excluded.usd ELSE MIN(usd, excluded.usd) END`,
    ).bind(g.id, giorno, g._negozio?.prezzo ?? null, g._cs?.valuta === 'EUR' ? null : (g._cs?.migliore?.prezzo ?? null)));
  }
  for (const lotto of aLotti(scritture, 50)) await db.batch(lotto);

  const minimi = await minimiVisti(db, giochi.map((g) => g.id));
  const cambi = [];
  const aggiorna = [];
  for (const g of giochi) {
    // Gli avvisi confrontano con l'ultimo giro programmato: un "Aggiorna" a mano non li fa perdere.
    const avvisato = leggiJson(g.avvisato);
    const stato = classifica(g, g._negozio, g._cs, minimi[g.id]?.prezzo);
    // Prezzo pieno alzato dal negozio (Steam o eShop) rispetto al controllo precedente.
    const pienoPrima = leggiJson(g.dati)?.negozio?.pieno, pienoOra = g._negozio?.pieno;
    if (pienoPrima > 0 && pienoOra > pienoPrima * 1.01 + 0.005) {
      g.rialzo = JSON.stringify({ data: giorno, da: pienoPrima, a: pienoOra });
    }
    const rialzo = leggiJson(g.rialzo);
    const rialzoNuovo = rialzo && rialzo.data > (avvisato?.rialzo || '')
      && Date.now() - Date.parse(rialzo.data) <= RIALZO_AVVISO_GIORNI * 86_400_000 ? rialzo : null;
    const dati = JSON.stringify({ negozio: g._negozio, cheapshark: g._cs, keyshop: pChiavi[g.id] ?? undefined });
    const gp = JSON.stringify(g._gemelloPrezzo), gp2 = JSON.stringify(g._gemello2Prezzo);
    if (giroAvvisi) {
      if (avvisato) cambi.push({ gioco: g, prima: avvisato, dopo: { negozio: g._negozio, cheapshark: g._cs, keyshop: pChiavi[g.id] ?? null }, stato, rialzo: rialzoNuovo });
      const ricorda = { stato, prezzo: g._negozio?.prezzo ?? null, rialzo: rialzo?.data ?? avvisato?.rialzo ?? null, chiave: pChiavi[g.id]?.prezzo ?? avvisato?.chiave ?? null };
      aggiorna.push(db.prepare('UPDATE giochi SET stato = ?, dati = ?, gemello_prezzo = ?, gemello2_prezzo = ?, aggiornato = ?, avvisato = ?, rialzo = ? WHERE id = ?')
        .bind(stato, dati, gp, gp2, adesso(), JSON.stringify(ricorda), g.rialzo ?? null, g.id));
    } else {
      aggiorna.push(db.prepare('UPDATE giochi SET stato = ?, dati = ?, gemello_prezzo = ?, gemello2_prezzo = ?, aggiornato = ?, rialzo = ? WHERE id = ?')
        .bind(stato, dati, gp, gp2, adesso(), g.rialzo ?? null, g.id));
    }
  }
  for (const lotto of aLotti(aggiorna, 50)) await db.batch(lotto);
  return cambi;
}

// ── avvisi Telegram ───────────────────────────────────────────────────
const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
const usd = (x) => '$ ' + x.toFixed(2).replace('.', ',');
const dataLunga = (iso) => new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' }).format(new Date(iso));
// Steamworks: «A product cannot be discounted for 30 days following a price increase», anche ai saldi stagionali.
const fineBlocco = (giorno) => new Date(Date.parse(giorno + 'T12:00:00Z') + 30 * 86_400_000).toISOString().slice(0, 10);

function righeAvviso(c, obiettivo, amici) {
  const t = c.gioco.titolo, righe = [];
  const s = c.dopo.negozio, pp = c.prima?.prezzo;
  const dove = NEGOZIO[c.gioco.piattaforma];
  const conAmici = amici?.length ? ` 👥 Lo vuole anche ${amici.join(' e ')}: compratelo insieme!` : '';
  if (c.stato === 'minimo' && c.prima.stato !== 'minimo' && c.dopo.cheapshark?.migliore) {
    const b = c.dopo.cheapshark.migliore;
    const soldi = c.dopo.cheapshark.valuta === 'EUR' ? eur : usd;
    righe.push(`🟢 ${t}: minimo storico! ${soldi(b.prezzo)} su ${b.negozio} (-${b.sconto}%)${conAmici}`);
  } else if (s && pp != null && s.prezzo < pp) {
    const visto = c.stato === 'visto' ? ' — il più basso visto finora' : '';
    righe.push(`⬇️ ${t} su ${dove}: ${eur(s.prezzo)} (era ${eur(pp)}, -${s.sconto}%)${visto}${c.stato === 'visto' ? conAmici : ''}`);
  }
  if (obiettivo && s && s.prezzo <= obiettivo && !(pp != null && pp <= obiettivo)) {
    righe.push(`🎯 ${t}: ${eur(s.prezzo)} su ${dove}, sotto il tuo obiettivo di ${eur(obiettivo)}`);
  }
  if (c.rialzo) {
    const r = c.rialzo;
    const giorno = dataLunga(fineBlocco(r.data));
    const regola = c.gioco.piattaforma === 'steam'
      ? ` Per le regole di Steam non può andare in sconto prima ${/^(1|8|11)\s/.test(giorno) ? "dell'" : 'del '}${giorno}.` : '';
    righe.push(`📈 ${t}: prezzo pieno ${{ steam: 'su Steam', switch: "sull'eShop", xbox: "sull'Xbox Store" }[c.gioco.piattaforma]} alzato da ${eur(r.da)} a ${eur(r.a)}.${regola}`);
  }
  return righe;
}

// Key shop, solo per le liste che li hanno accesi e solo se costano meno dei negozi ufficiali.
// Due casi, per non riempire di messaggi: sotto l'obiettivo, o tornato al minimo dopo un calo di almeno 1 €.
function righeChiave(c, obiettivo) {
  const k = c.dopo.keyshop, prima = c.prima?.chiave ?? null;
  const p = prezzoMinimo({ ...c.dopo, piattaforma: c.gioco.piattaforma });
  if (!p?.chiave) return [];
  const u = prezzoOggi({ ...c.dopo, piattaforma: c.gioco.piattaforma });
  const confronto = u ? ` (ufficiale ${eur(u.prezzo)} su ${u.negozio})` : '';
  if (obiettivo && p.prezzo <= obiettivo && !(u && u.prezzo <= obiettivo) && !(prima != null && prima <= obiettivo)) {
    return [`🔑🎯 ${c.gioco.titolo}: ${eur(p.prezzo)} con chiave, sotto il tuo obiettivo di ${eur(obiettivo)}${confronto} → ${k.link}`];
  }
  if (prima != null && prima - p.prezzo >= 0.995 && k.minimo && p.prezzo <= k.minimo + 0.01) {
    return [`🔑 ${c.gioco.titolo}: ${eur(p.prezzo)} con chiave, il minimo di sempre nei key shop${confronto} → ${k.link}`];
  }
  return [];
}

// Giochi comprati nella finestra di rimborso il cui prezzo è sceso (e non ancora avvisati a quel prezzo).
async function righeRimborso(env, listaId) {
  const { results } = await env.DB.prepare(
    `SELECT s.gioco_id, s.comprato_il, s.comprato_prezzo, s.comprato_dove, s.rimborso_avvisato, g.titolo, g.dati
     FROM seguiti s JOIN giochi g ON g.id = s.gioco_id
     WHERE s.lista_id = ? AND s.comprato_il IS NOT NULL AND s.comprato_dove != 'eshop'`,
  ).bind(listaId).all();
  const righe = [], segna = [];
  for (const r of results) {
    const ora = leggiJson(r.dati)?.negozio?.prezzo ?? null;
    const gd = guardia({ il: r.comprato_il, prezzo: r.comprato_prezzo, dove: r.comprato_dove }, ora);
    if (!gd?.rimborso) continue;
    if (r.rimborso_avvisato != null && ora >= r.rimborso_avvisato - 0.005) continue;   // già detto a questo prezzo
    righe.push(rigaAvvisoRimborso(r.titolo, gd));
    segna.push(env.DB.prepare('UPDATE seguiti SET rimborso_avvisato = ? WHERE lista_id = ? AND gioco_id = ?').bind(ora, listaId, r.gioco_id));
  }
  return { righe, segna };
}

function righeRegali(nuovi, titoliLista) {
  const euro = (r) => r.valore ? ` (valeva ${r.valuta === 'EUR' ? eur(r.valore) : '$ ' + r.valore.toFixed(2).replace('.', ',')})` : '';
  const fino = (r) => r.fine ? ` fino al ${new Date(r.fine).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' })}` : '';
  const tuoi = nuovi.filter((r) => titoliLista.has(normalizza(r.titolo)));
  const altri = nuovi.filter((r) => !tuoi.includes(r) && !minore(r)).sort((a, b) => (b.valore || 0) - (a.valore || 0));
  return [
    ...tuoi.map((r) => `🎁⭐ GRATIS un gioco della tua lista: ${r.titolo} su ${r.negozio}${fino(r)} → ${r.link}`),
    ...altri.slice(0, Math.max(0, REGALI_AVVISO_MAX - tuoi.length)).map((r) => `🎁 Gratis su ${r.negozio}: ${r.titolo}${euro(r)}${fino(r)} → ${r.link}`),
  ];
}

async function mandaAvvisi(env, cambi, origine) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const { results: nuoviRegali } = await env.DB.prepare(
    "SELECT * FROM regali WHERE stato = 'ora' AND avvisato = 0 AND (fine IS NULL OR fine > ?)",
  ).bind(adesso()).all();
  const { results: liste } = await env.DB.prepare(
    "SELECT id, telegram_chat, keyshop FROM liste WHERE avvisi = 1 AND telegram_chat IS NOT NULL AND telegram_chat != ''",
  ).all();
  for (const l of liste) {
    const { results: seg } = await env.DB.prepare('SELECT gioco_id, obiettivo FROM seguiti WHERE lista_id = ? AND comprato_il IS NULL').bind(l.id).all();
    const ob = new Map(seg.map((s) => [s.gioco_id, s.obiettivo]));
    // Radar co-op: quali amici seguono lo stesso gioco
    const { results: comuni } = await env.DB.prepare(
      `SELECT s.gioco_id, x.nome FROM amicizie a JOIN liste x ON x.id = a.b JOIN seguiti s ON s.lista_id = a.b WHERE a.a = ?`,
    ).bind(l.id).all();
    const amiciDi = new Map();
    for (const r of comuni) (amiciDi.get(r.gioco_id) || amiciDi.set(r.gioco_id, []).get(r.gioco_id)).push(r.nome);
    const rimborsi = await righeRimborso(env, l.id);
    const { results: titoli } = await env.DB.prepare('SELECT g.titolo FROM seguiti s JOIN giochi g ON g.id = s.gioco_id WHERE s.lista_id = ?').bind(l.id).all();
    const righe = [...rimborsi.righe, ...cambi.filter((c) => ob.has(c.gioco.id))
      .flatMap((c) => [...righeAvviso(c, ob.get(c.gioco.id), amiciDi.get(c.gioco.id)), ...(l.keyshop ? righeChiave(c, ob.get(c.gioco.id)) : [])]),
      ...righeRegali(nuoviRegali, new Set(titoli.map((t) => normalizza(t.titolo))))];
    if (!righe.length) continue;
    try {
      const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: l.telegram_chat, disable_web_page_preview: true,
          text: `🎮 Prezzi giochi\n\n${righe.join('\n')}${origine ? `\n\n${origine}` : ''}`,
        }),
      });
      if (!r.ok) { console.log('Telegram ha rifiutato il messaggio', r.status); continue; }
      if (rimborsi.segna.length) await env.DB.batch(rimborsi.segna);   // solo se il messaggio è partito
    } catch (e) { console.log('Telegram non raggiunto', e.message); }
  }
  // Ogni regalo si annuncia una volta sola, anche se un messaggio non è partito.
  if (nuoviRegali.length) await env.DB.batch(nuoviRegali.map((r) => env.DB.prepare('UPDATE regali SET avvisato = 1 WHERE id = ?').bind(r.id)));
}

// ── stato di una lista, come lo vede la pagina ─────────────────────────
async function lista(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return null;
  return env.DB.prepare('SELECT id, nome, telegram_chat, avvisi, codice_amico, budget, puo_invitare, keyshop FROM liste WHERE id = ?').bind(await sha256(token)).first();
}

async function codiceAmico(env, l) {
  if (l.codice_amico) return l.codice_amico;
  for (let i = 0; i < 5; i++) {
    const c = nuovoCodiceAmico();
    const r = await env.DB.prepare('UPDATE liste SET codice_amico = ? WHERE id = ? AND codice_amico IS NULL')
      .bind(c, l.id).run().catch(() => null);   // collisione sull'indice unico: si riprova
    if (r?.meta.changes) return (l.codice_amico = c);
  }
  throw new Error('codice amico non generato');
}

function vistaGioco(g, minimi, storico) {
  const dati = leggiJson(g.dati) || {};
  const gemelli = [['gemello', 1], ['gemello2', 2]].flatMap(([col, posto]) => {
    const gm = leggiJson(g[col]);
    return gm && !g[`${col}_no`] ? [{ ...gm, posto, negozio: leggiJson(g[`${col}_prezzo`]) }] : [];
  });
  return {
    id: g.id, piattaforma: g.piattaforma, codice: g.codice, titolo: g.titolo, sistema: g.sistema,
    immagine: g.immagine, link: g.link, stato: g.stato, aggiornato: g.aggiornato,
    negozio: dati.negozio || null, cheapshark: dati.cheapshark || null,
    gruppo: leggiJson(g.gruppo),
    gemelli,
    minimo_visto: minimi?.[g.id] || null, obiettivo: g.obiettivo ?? null, aggiunto: g.aggiunto,
    priorita: g.priorita ? 1 : 0,
    voto: g.voto ?? null,
    lingua: g.lingua || null,
    abbonamenti: leggiJson(g.abbonamenti),
    bundle: leggiJson(g.bundle),
    rialzo: leggiJson(g.rialzo),
    stagioni: leggiJson(g.stagioni),
    comprato: g.comprato_il
      ? guardia({ il: g.comprato_il, prezzo: g.comprato_prezzo, dove: g.comprato_dove }, dati.negozio?.prezzo ?? null)
      : null,
    storico: storico ? (storico[g.id] || []).slice(-180) : undefined,
  };
}

async function amiciDi(env, l, mieiIds) {
  const { results: amici } = await env.DB.prepare(
    'SELECT x.id, x.nome, x.codice_amico FROM amicizie a JOIN liste x ON x.id = a.b WHERE a.a = ? ORDER BY x.nome',
  ).bind(l.id).all();
  const miei = new Set(mieiIds);
  const fuori = [];
  for (const a of amici) {
    const { results } = await env.DB.prepare(
      'SELECT g.*, s.comprato_il FROM seguiti s JOIN giochi g ON g.id = s.gioco_id WHERE s.lista_id = ?',
    ).bind(a.id).all();
    const comuni = results.filter((g) => miei.has(g.id)).map((g) => g.id);
    const hanno = results.filter((g) => miei.has(g.id) && g.comprato_il).map((g) => g.id);   // l'amico l'ha già comprato
    // Dalla lista dell'amico si vedono solo i giochi in comune e quelli multigiocatore:
    // il resto della sua lista resta suo.
    const insieme = results.filter((g) => !miei.has(g.id) && leggiJson(g.gruppo)?.multi)
      .slice(0, 24).map((g) => {
        const v = vistaGioco(g, null, null);
        return { piattaforma: v.piattaforma, codice: v.codice, titolo: v.titolo, sistema: v.sistema, immagine: v.immagine, link: v.link, gruppo: v.gruppo, negozio: v.negozio, stato: v.stato, ce_l_ha: !!g.comprato_il };
      });
    fuori.push({ nome: a.nome, codice: a.codice_amico, in_comune: comuni, hanno, da_giocare_insieme: insieme });
  }
  return fuori;
}

async function statoLista(env, l) {
  const { results: giochi } = await env.DB.prepare(
    `SELECT g.*, s.obiettivo, s.aggiunto, s.gemello_no, s.gemello2_no, s.priorita, s.comprato_il, s.comprato_prezzo, s.comprato_dove
     FROM seguiti s JOIN giochi g ON g.id = s.gioco_id WHERE s.lista_id = ?`,
  ).bind(l.id).all();
  const ids = giochi.map((g) => g.id);
  const storico = {};
  for (const lotto of aLotti(ids, 90)) {
    const { results } = await env.DB.prepare(
      `SELECT gioco_id, d, eur, usd FROM storico WHERE gioco_id IN (${segnaposti(lotto.length)}) ORDER BY d`,
    ).bind(...lotto).all();
    for (const r of results) (storico[r.gioco_id] ||= []).push({ d: r.d, eur: r.eur, usd: r.usd });
  }
  const minimi = await minimiVisti(env.DB, ids);
  const giro = await env.DB.prepare("SELECT valore FROM meta WHERE chiave = 'ultimo_giro'").first();
  const saldi = saldiSteam();
  const amici = await amiciDi(env, l, ids);
  const nomiAmici = new Map(), nomiHanno = new Map();
  const aggiungi = (m, id, nome) => (m.get(id) || m.set(id, []).get(id)).push(nome);
  for (const a of amici) {
    for (const id of a.in_comune) aggiungi(nomiAmici, id, a.nome);
    for (const id of a.hanno) aggiungi(nomiHanno, id, a.nome);
  }
  const prossimoSaldo = saldi.in_corso || saldi.prossimo;
  // Regali: si ricontrollano qui se il giro programmato è lontano (mai bloccante).
  const preso = await env.DB.prepare("SELECT valore FROM meta WHERE chiave = 'regali_preso'").first();
  if (!preso || Date.now() - +preso.valore > REGALI_OGNI) {
    try { await aggiornaRegali(env); } catch (e) { console.log('regali non aggiornati', e.message); }
  }
  const regali = await regaliAttivi(env);
  const { results: presi } = await env.DB.prepare('SELECT regalo_id FROM regali_presi WHERE lista_id = ?').bind(l.id).all();
  const giaPresi = new Set(presi.map((r) => r.regalo_id));
  const perTitolo = new Map();
  for (const r of regali) if (r.stato === 'ora' && !perTitolo.has(normalizza(r.titolo))) perTitolo.set(normalizza(r.titolo), r);
  const viste = giochi.map((g) => {
    const v = vistaGioco(g, minimi, storico);
    const r = !g.comprato_il && regaloPer(g, perTitolo);
    v.regalo = r ? { id: r.id, negozio: r.negozio, fine: r.fine, link: r.link, preso: giaPresi.has(r.id), riscatto: r.fonte === 'amazon' ? riscatto(r.link) : null } : null;
    v.amici = nomiAmici.get(g.id) || [];
    v.amici_hanno = nomiHanno.get(g.id) || [];
    v.stima = v.piattaforma === 'steam' ? stimaSaldo(v.stagioni, prossimoSaldo) : null;
    const ks = l.keyshop ? leggiJson(g.dati)?.keyshop : null;
    v.keyshop = ks?.prezzo ? ks : null;
    v.verdetto = verdetto(v, saldi);
    return v;
  });
  const meseOra = oggi().slice(0, 7);
  const spesoMese = giochi.filter((g) => g.comprato_il?.startsWith(meseOra)).reduce((s, g) => s + (g.comprato_prezzo || 0), 0);

  return {
    lista: { nome: l.nome, avvisi: !!l.avvisi, telegram: !!l.telegram_chat, codice_amico: await codiceAmico(env, l), budget: l.budget ?? null, keyshop: !!l.keyshop },
    inviti: l.puo_invitare ? await invitiDi(env, l) : null,
    ultimo_giro: giro?.valore || null,
    saldi,
    amici,
    piano: piano(viste.filter((v) => !v.regalo), { budget: l.budget ?? null, spesoMese }),
    giochi: viste.map(({ stagioni, ...v }) => v),
    regali: regali.map((r) => {
      const giochiLista = viste.filter((v) => v.regalo?.id === r.id).map((v) => v.titolo);
      return { ...vistaRegalo(r), preso: giaPresi.has(r.id), in_lista: giochiLista[0] || null };
    }),
  };
}

// ── inviti ────────────────────────────────────────────────────────────
async function invitiDi(env, l) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.per, i.creato, i.scade, i.usato_il, x.nome AS nome_lista
     FROM inviti i LEFT JOIN liste x ON x.id = i.lista_id WHERE i.da = ? ORDER BY i.creato DESC`,
  ).bind(l.id).all();
  const ora = adesso();
  return {
    aperti: results.filter((i) => !i.usato_il && i.scade > ora).map((i) => ({ id: i.id, per: i.per, scade: i.scade })),
    entrati: results.filter((i) => i.usato_il && i.nome_lista).map((i) => ({ id: i.id, nome: i.nome_lista, il: i.usato_il.slice(0, 10) })),
    massimo: INVITATI_MAX,
  };
}

/** Invito valido dal codice in chiaro, o un errore già pronto. Conta i codici sbagliati. */
async function invitoDaCodice(env, codice) {
  const chiave = `invito-sbagliato:${oggi()}`;
  const sbagliati = +((await env.DB.prepare('SELECT valore FROM meta WHERE chiave = ?').bind(chiave).first())?.valore || 0);
  if (sbagliati >= INVITI_SBAGLIATI_MAX) return { errore: errore(429, 'Troppi tentativi oggi: riprova domani') };
  const inv = CODICE_INVITO.test(codice || '')
    ? await env.DB.prepare('SELECT i.*, l.nome AS da_nome FROM inviti i JOIN liste l ON l.id = i.da WHERE i.id = ?').bind(await sha256(codice)).first()
    : null;
  if (!inv) {
    await env.DB.prepare('INSERT OR REPLACE INTO meta (chiave, valore) VALUES (?, ?)').bind(chiave, String(sbagliati + 1)).run();
    return { errore: errore(404, 'Invito non trovato: controlla di aver aperto il link completo') };
  }
  if (inv.usato_il) return { errore: errore(410, 'Questo invito è già stato usato. Se è tuo, apri la tua lista con il tuo link personale; altrimenti chiedine uno nuovo.') };
  if (inv.scade <= adesso()) return { errore: errore(410, 'Questo invito è scaduto: chiedine uno nuovo a chi te l\'ha mandato.') };
  return { inv };
}

async function apiInviti(request, env, percorso) {
  const d = await corpo(request);
  const { inv, errore: e } = await invitoDaCodice(env, String(d?.codice || ''));
  if (e) return e;
  if (percorso === '/api/inviti/controlla') {
    return json({ da: inv.da_nome, per: inv.per, scade: inv.scade });
  }
  // accetta
  const nome = nomeValido(d?.nome);
  if (!nome) return errore(400, 'Scrivi un nome da 1 a 30 caratteri');
  const token = casuale(32);
  const id = await sha256(token);
  const ora = adesso();
  // Prima si "consuma" l'invito: se due aprono lo stesso link insieme, passa solo il primo.
  const preso = await env.DB.prepare('UPDATE inviti SET usato_il = ?, lista_id = ? WHERE id = ? AND usato_il IS NULL AND scade > ?')
    .bind(ora, id, inv.id, ora).run();
  if (!preso.meta.changes) return errore(410, 'Questo invito è appena stato usato: chiedine uno nuovo.');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO liste (id, nome, avvisi, invitata_da) VALUES (?, ?, 0, ?)').bind(id, nome, inv.da),
    env.DB.prepare('INSERT OR IGNORE INTO amicizie (a, b) VALUES (?, ?)').bind(id, inv.da),
    env.DB.prepare('INSERT OR IGNORE INTO amicizie (a, b) VALUES (?, ?)').bind(inv.da, id),
  ]);
  return json({ token, nome, da: inv.da_nome });
}

// ── API ───────────────────────────────────────────────────────────────
async function corpo(request) {
  try { return await request.json(); } catch { return null; }
}

async function api(request, env, url, ctx) {
  const percorso = url.pathname;
  const metodo = request.method;

  // Le modifiche arrivano solo dalla pagina stessa.
  if (metodo !== 'GET') {
    const o = request.headers.get('Origin');
    if (o && o !== url.origin) return errore(403, 'origine non ammessa');
  }

  if (percorso.startsWith('/api/interno/')) return interno(request, env, percorso, metodo);
  // Inviti: il codice d'invito fa da chiave, prima del link personale.
  if ((percorso === '/api/inviti/controlla' || percorso === '/api/inviti/accetta') && metodo === 'POST') {
    return apiInviti(request, env, percorso);
  }

  const l = await lista(request, env);
  if (!l) return errore(401, 'Link della lista mancante o non valido');

  if (percorso === '/api/stato' && metodo === 'GET') {
    // Italiano, abbonamenti e bundle: dopo la risposta, se qualcosa è da aggiornare (arriva alla visita dopo).
    ctx.waitUntil(arricchisci(env).catch((e) => console.log('dati in più non aggiornati', e.message)));
    return json(await statoLista(env, l));
  }

  // Classifica voto/prezzo: uguale per tutte le liste, la pagina ordina da sé.
  // Si rifà una categoria per volta, la più vecchia se ha più di 12 ore: chi apre aspetta solo
  // se quella categoria non c'è ancora, altrimenti vede la precedente e la nuova arriva alla visita dopo.
  if (percorso === '/api/classifica' && metodo === 'GET') {
    const categorie = await leggiCategorie(env.DB);
    const id = env.ITAD_KEY ? await daRifare(env.DB, categorie) : null;
    if (id) {
      const lavoro = aggiornaCategoria(env, id).catch((e) => { console.log('classifica non aggiornata', id, e.message); return null; });
      const c = categorie.find((x) => x.id === id);
      if (c.preso) ctx.waitUntil(lavoro); else Object.assign(c, await lavoro);
    }
    return json({ categorie });
  }

  if (percorso === '/api/cerca' && metodo === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const p = url.searchParams.get('piattaforma');
    if (q.length < 2) return json([]);
    try {
      return json(await ({ switch: cercaSwitch, xbox: cercaXbox }[p] || cercaSteam)(q));
    } catch {
      return errore(502, `${{ switch: 'Il negozio Nintendo', xbox: 'Il negozio Xbox' }[p] || 'Steam'} non risponde, riprova tra poco`);
    }
  }

  if (percorso === '/api/giochi' && metodo === 'POST') {
    const d = await corpo(request);
    if (!d) return errore(400, 'richiesta non valida');
    const piattaforma = PIATTAFORME.includes(d.piattaforma) ? d.piattaforma : 'steam';
    const codice = String(d.codice || '');
    const conta = await env.DB.prepare('SELECT COUNT(*) n FROM seguiti WHERE lista_id = ?').bind(l.id).first();
    if (conta.n >= 200) return errore(409, 'Lista piena: al massimo 200 giochi');

    let g = await env.DB.prepare('SELECT * FROM giochi WHERE piattaforma = ? AND codice = ?').bind(piattaforma, codice).first();
    if (!g) {
      let s;
      try { s = await scheda(piattaforma, codice); } catch { return errore(502, 'Il negozio non risponde, riprova tra poco'); }
      if (!s) return errore(404, 'Gioco non trovato nel negozio');
      g = await env.DB.prepare(
        'INSERT INTO giochi (piattaforma, codice, titolo, immagine, link, sistema, gruppo, lingua) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
      ).bind(piattaforma, codice, s.titolo, s.immagine, s.link, s.sistema, JSON.stringify(s.gruppo), s.lingua ?? null).first();
    }
    const r = await env.DB.prepare('INSERT OR IGNORE INTO seguiti (lista_id, gioco_id) VALUES (?, ?)').bind(l.id, g.id).run();
    if (!r.meta.changes) return errore(409, `${g.titolo} è già nella lista`);
    if (!g.aggiornato) {
      if (piattaforma === 'xbox') {
        try {
          const ab = (await abbonamentiXbox())(g.codice);
          await env.DB.prepare('UPDATE giochi SET abbonamenti = ? WHERE id = ?').bind(ab.length ? JSON.stringify(ab) : null, g.id).run();
        } catch (e) { console.log('Game Pass non letto', e.message); }
      }
      try { await aggiornaGiochi(env, [g], { gemelli: 2 }); } catch (e) { console.log('primo prezzo non riuscito', e.message); }
      try { await aggiornaStagioni(env, [g], 1); } catch (e) { console.log('storico non preso', e.message); }
      ctx.waitUntil(arricchisci(env).catch((e) => console.log('dati in più non aggiornati', e.message)));
    }
    return json(await statoLista(env, l));
  }

  const m = percorso.match(/^\/api\/giochi\/(\d+)$/);
  if (m && metodo === 'PATCH') {
    const d = await corpo(request);
    if (!d) return errore(400, 'richiesta non valida');
    if ('obiettivo' in d) {
      let ob = d.obiettivo;
      ob = ob === null || ob === '' || ob === undefined ? null : Math.round(Number(ob) * 100) / 100;
      if (ob !== null && !(ob > 0 && ob < 1000)) return errore(400, 'Prezzo obiettivo non valido');
      await env.DB.prepare('UPDATE seguiti SET obiettivo = ? WHERE lista_id = ? AND gioco_id = ?').bind(ob, l.id, +m[1]).run();
    }
    for (const col of ['gemello_no', 'gemello2_no']) {
      if (col in d) await env.DB.prepare(`UPDATE seguiti SET ${col} = ? WHERE lista_id = ? AND gioco_id = ?`).bind(d[col] ? 1 : 0, l.id, +m[1]).run();
    }
    if ('priorita' in d) {
      await env.DB.prepare('UPDATE seguiti SET priorita = ? WHERE lista_id = ? AND gioco_id = ?').bind(d.priorita ? 1 : 0, l.id, +m[1]).run();
    }
    if ('comprato' in d) {
      const g = await env.DB.prepare('SELECT g.piattaforma FROM seguiti s JOIN giochi g ON g.id = s.gioco_id WHERE s.lista_id = ? AND s.gioco_id = ?')
        .bind(l.id, +m[1]).first();
      if (!g) return errore(404, 'Gioco non nella lista');
      if (d.comprato === null) {
        await env.DB.prepare('UPDATE seguiti SET comprato_il = NULL, comprato_prezzo = NULL, comprato_dove = NULL, rimborso_avvisato = NULL WHERE lista_id = ? AND gioco_id = ?')
          .bind(l.id, +m[1]).run();
      } else {
        const c = d.comprato || {};
        const prezzo = Math.round(Number(c.prezzo) * 100) / 100;
        if (!(prezzo >= 0 && prezzo < 1000)) return errore(400, 'Prezzo pagato non valido');
        const il = String(c.il || '');
        const limite = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(il) || il > oggi() || il < limite) return errore(400, 'Data di acquisto non valida');
        const dove = { switch: 'eshop', xbox: 'xbox' }[g.piattaforma] || (c.dove === 'altro' ? 'altro' : 'steam');
        await env.DB.prepare('UPDATE seguiti SET comprato_il = ?, comprato_prezzo = ?, comprato_dove = ?, rimborso_avvisato = NULL WHERE lista_id = ? AND gioco_id = ?')
          .bind(il, prezzo, dove, l.id, +m[1]).run();
      }
    }
    return json(await statoLista(env, l));
  }
  if (m && metodo === 'DELETE') {
    await env.DB.prepare('DELETE FROM seguiti WHERE lista_id = ? AND gioco_id = ?').bind(l.id, +m[1]).run();
    return json(await statoLista(env, l));
  }

  const mr = percorso.match(/^\/api\/regali\/((?:epic|gp|amz)-[A-Za-z0-9_-]{1,64})$/);
  if (mr && metodo === 'PATCH') {
    const d = await corpo(request);
    if (!d || !('preso' in d)) return errore(400, 'richiesta non valida');
    const r = await env.DB.prepare('SELECT id FROM regali WHERE id = ?').bind(mr[1]).first();
    if (!r) return errore(404, 'Questo regalo non è più disponibile');
    await env.DB.prepare(d.preso ? 'INSERT OR IGNORE INTO regali_presi (lista_id, regalo_id) VALUES (?, ?)' : 'DELETE FROM regali_presi WHERE lista_id = ? AND regalo_id = ?')
      .bind(l.id, r.id).run();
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
    try { await aggiornaRegali(env); } catch (e) { console.log('regali non aggiornati', e.message); }
    try { await aggiornaGiochi(env, results, { gemelli: 3 }); } catch { return errore(502, 'Una fonte non risponde, riprova tra poco'); }
    return json(await statoLista(env, l));
  }

  if (percorso === '/api/impostazioni' && metodo === 'POST') {
    const d = await corpo(request);
    if (!d) return errore(400, 'richiesta non valida');
    if ('avvisi' in d) {
      l.avvisi = d.avvisi ? 1 : 0;
      await env.DB.prepare('UPDATE liste SET avvisi = ? WHERE id = ?').bind(l.avvisi, l.id).run();
    }
    if ('keyshop' in d) {
      l.keyshop = d.keyshop ? 1 : 0;
      await env.DB.prepare('UPDATE liste SET keyshop = ? WHERE id = ?').bind(l.keyshop, l.id).run();
    }
    if ('budget' in d) {
      const b = d.budget === null || d.budget === '' ? null : Math.round(Number(d.budget) * 100) / 100;
      if (b !== null && !(b >= 1 && b <= 5000)) return errore(400, 'Budget non valido: da 1 a 5000 € al mese');
      l.budget = b;
      await env.DB.prepare('UPDATE liste SET budget = ? WHERE id = ?').bind(b, l.id).run();
    }
    return json(await statoLista(env, l));
  }

  // ── inviti (solo liste col permesso) ──
  if (percorso === '/api/inviti' && metodo === 'POST') {
    if (!l.puo_invitare) return errore(403, 'Questa lista non può invitare');
    const d = (await corpo(request)) || {};
    const per = d.per ? nomeValido(d.per) : null;
    if (d.per && !per) return errore(400, 'Nome non valido: da 1 a 30 caratteri');
    const conti = await env.DB.prepare(
      'SELECT SUM(usato_il IS NULL AND scade > ?) AS aperti, (SELECT COUNT(*) FROM liste WHERE invitata_da = ?) AS entrati FROM inviti WHERE da = ?',
    ).bind(adesso(), l.id, l.id).first();
    if ((conti?.aperti || 0) >= INVITI_APERTI_MAX) return errore(429, `Hai già ${INVITI_APERTI_MAX} inviti in attesa: annullane qualcuno`);
    if ((conti?.entrati || 0) >= INVITATI_MAX) return errore(429, `Hai raggiunto ${INVITATI_MAX} amici invitati`);
    const codice = casuale(32);
    const scade = new Date(Date.now() + INVITO_GIORNI * 86_400_000).toISOString().slice(0, 16);
    await env.DB.prepare("DELETE FROM inviti WHERE da = ? AND usato_il IS NULL AND scade <= ?").bind(l.id, adesso()).run();   // pulizia
    await env.DB.prepare('INSERT INTO inviti (id, da, per, creato, scade) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(codice), l.id, per, adesso(), scade).run();
    return json({ codice, per, scade, stato: await statoLista(env, l) });
  }
  const mi = percorso.match(/^\/api\/inviti\/([0-9a-f]{64})$/);
  if (mi && metodo === 'DELETE') {
    if (!l.puo_invitare) return errore(403, 'Questa lista non può invitare');
    const inv = await env.DB.prepare('SELECT id, usato_il, lista_id FROM inviti WHERE id = ? AND da = ?').bind(mi[1], l.id).first();
    if (!inv) return errore(404, 'Invito non trovato');
    if (!inv.usato_il) {
      await env.DB.prepare('DELETE FROM inviti WHERE id = ?').bind(inv.id).run();
    } else {
      // Togli l'accesso: la lista dell'amico si cancella (giochi seguiti e amicizie con lei, a cascata).
      const sua = await env.DB.prepare('SELECT id FROM liste WHERE id = ? AND invitata_da = ?').bind(inv.lista_id, l.id).first();
      await env.DB.batch([
        ...(sua ? [
          env.DB.prepare('DELETE FROM regali_presi WHERE lista_id = ?').bind(sua.id),
          env.DB.prepare('DELETE FROM seguiti WHERE lista_id = ?').bind(sua.id),
          env.DB.prepare('DELETE FROM amicizie WHERE a = ? OR b = ?').bind(sua.id, sua.id),
          env.DB.prepare('DELETE FROM liste WHERE id = ?').bind(sua.id),
        ] : []),
        env.DB.prepare('DELETE FROM inviti WHERE id = ?').bind(inv.id),
      ]);
    }
    return json(await statoLista(env, l));
  }

  // ── amici ──
  if (percorso === '/api/amici' && metodo === 'POST') {
    const d = await corpo(request);
    const codice = String(d?.codice || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const chiave = `amico:${l.id}:${oggi()}`;
    const tentativi = +((await env.DB.prepare('SELECT valore FROM meta WHERE chiave = ?').bind(chiave).first())?.valore || 0);
    if (tentativi >= TENTATIVI_AMICO) return errore(429, 'Troppi codici sbagliati oggi: riprova domani');
    const amico = codice.length === 8
      ? await env.DB.prepare('SELECT id, nome FROM liste WHERE codice_amico = ?').bind(`${codice.slice(0, 4)}-${codice.slice(4)}`).first()
      : null;
    if (!amico) {
      await env.DB.prepare('INSERT OR REPLACE INTO meta (chiave, valore) VALUES (?, ?)').bind(chiave, String(tentativi + 1)).run();
      return errore(404, 'Codice amico non trovato: controlla di averlo copiato tutto');
    }
    if (amico.id === l.id) return errore(400, 'Questo è il tuo codice: serve quello del tuo amico');
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO amicizie (a, b) VALUES (?, ?)').bind(l.id, amico.id),
      env.DB.prepare('INSERT OR IGNORE INTO amicizie (a, b) VALUES (?, ?)').bind(amico.id, l.id),
    ]);
    return json(await statoLista(env, l));
  }
  const ma = percorso.match(/^\/api\/amici\/([A-Z0-9]{4}-[A-Z0-9]{4})$/);
  if (ma && metodo === 'DELETE') {
    const amico = await env.DB.prepare('SELECT id FROM liste WHERE codice_amico = ?').bind(ma[1]).first();
    if (amico) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM amicizie WHERE a = ? AND b = ?').bind(l.id, amico.id),
        env.DB.prepare('DELETE FROM amicizie WHERE a = ? AND b = ?').bind(amico.id, l.id),
      ]);
    }
    return json(await statoLista(env, l));
  }
  if (percorso === '/api/amici/nuovo-codice' && metodo === 'POST') {
    // Il codice cambia, le amicizie già fatte restano.
    await env.DB.prepare('UPDATE liste SET codice_amico = NULL WHERE id = ?').bind(l.id).run();
    return json(await statoLista(env, { ...l, codice_amico: null }));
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
    const d = await corpo(request);
    if (!d) return errore(400, 'richiesta non valida');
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
  const cambi = await aggiornaGiochi(env, results, { giroAvvisi: true, gemelli: GEMELLI_PER_GIRO });
  const stagioni = await aggiornaStagioni(env, results, STAGIONI_PER_GIRO);
  let regali = 0;
  try { regali = await aggiornaRegali(env); } catch (e) { console.log('regali non aggiornati', e.message); }
  await env.DB.prepare("INSERT OR REPLACE INTO meta (chiave, valore) VALUES ('ultimo_giro', ?)").bind(adesso()).run();
  // Pulizia: tentativi di codici amico dei giorni passati
  await env.DB.prepare("DELETE FROM meta WHERE chiave LIKE 'amico:%' AND chiave NOT LIKE ?").bind(`%:${oggi()}`).run();
  await mandaAvvisi(env, cambi, origine);
  console.log(`giro: ${results.length} giochi aggiornati${env.ITAD_KEY ? `, ${stagioni} storici ITAD` : ''}, ${regali} regali`);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(request, env, url, ctx);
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
