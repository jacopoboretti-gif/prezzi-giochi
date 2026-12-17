// Classifica voto/prezzo: giochi PC divisi in categorie, ognuna con i 20 col miglior rapporto fra
// Metascore di Metacritic (solo critica) e prezzo migliore di oggi in Italia. Valore = (voto − 60) ÷ prezzo.
//
// L'elenco offerte di IsThereAnyDeal si filtra per Metascore: chiedendo un voto alla volta il voto è
// esatto senza aprire la scheda di ogni gioco. Per ogni voto della categoria si prendono i giochi più
// seguiti (ordine 'rank' di ITAD), così in classifica ci sono giochi conosciuti e non solo i più economici.
// Le categorie separano fasce di prezzo e di età: in un elenco unico vincerebbero sempre i classici a 1 €.
//
// Una categoria costa circa 21 richieste: se ne aggiorna una per volta (la più vecchia), quando qualcuno
// apre la sezione e quella categoria ha più di 12 ore. Nella stessa esecuzione si leggono anche i voti
// di qualche gioco seguito (le card), pochi per volta. Così si resta nei limiti del piano gratuito
// (50 richieste per esecuzione) e di ITAD (100 ogni 5 minuti).
import { aLotti, appidDaItad, giochiPerVoto, idItad, metascore } from './fonti.js';

export const CATEGORIE = [
  { id: 'tripla-a', nome: 'Tripla A', descrizione: 'Grandi produzioni: prezzo pieno da 40 € in su, voto da 80 in su.', da: 80, quanti: 10, filtro: { regular: { min: 40, max: null } } },
  // ITAD risponde 500 se il filtro sulla data ha un estremo null: si mette una data lontana.
  { id: 'indie', nome: 'Indie', descrizione: 'Prezzo pieno fino a 25 €, usciti dal 2018, voto da 80 in su.', da: 80, quanti: 10, filtro: { regular: { min: 0, max: 25 }, releaseDate: { min: '2018-01-01', max: '2100-01-01' } } },
  { id: 'recenti', nome: 'Usciti da poco', descrizione: 'Usciti negli ultimi due anni, i più seguiti, voto da 80 in su.', da: 80, quanti: 10, filtro: { releaseDays: 730 } },
  { id: 'capolavori', nome: 'Capolavori', descrizione: 'Voto da 90 in su, i più seguiti.', da: 90, quanti: 20 },
  { id: 'sotto-5', nome: 'Sotto 5 €', descrizione: 'I più seguiti fra quelli che oggi costano meno di 5 €, voto da 80 in su.', da: 80, quanti: 10, filtro: { price: { min: 0.01, max: 5 } } },
];
export const CLASSIFICA_OGNI = 12 * 3600 * 1000;
const PARALLELE = 6;                       // un Worker tiene al massimo 6 connessioni aperte insieme
const PRENOTA_PER = 10 * 60 * 1000;       // una categoria non si rifà due volte insieme
const VOTI_PER_GIRO = 10;                  // voti dei giochi seguiti per aggiornamento
const VOTI_OGNI = 30;                      // giorni: il Metascore cambia poco

const oggi = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const chiaveMeta = (id) => `classifica:${id}`;

/** true se tocca a questa richiesta rifare la categoria (nessun altro ci ha provato negli ultimi 10 minuti). */
async function prenota(db, id) {
  const ora = Date.now();
  const r = await db.prepare(
    `INSERT INTO meta (chiave, valore) VALUES (?1, ?2)
     ON CONFLICT (chiave) DO UPDATE SET valore = ?2 WHERE CAST(valore AS INTEGER) < ?3`,
  ).bind(`classifica_tentata:${id}`, String(ora), ora - PRENOTA_PER).run();
  return r.meta.changes > 0;
}

/** Tutte le categorie salvate: [{ id, nome, descrizione, preso, voci }], vuote se non ancora pronte. */
export async function leggiCategorie(db) {
  const { results } = await db.prepare(`SELECT chiave, valore FROM meta WHERE chiave LIKE 'classifica:%'`).all();
  const salvate = new Map(results.map((r) => { try { return [r.chiave, JSON.parse(r.valore)]; } catch { return [r.chiave, null]; } }));
  return CATEGORIE.map(({ id, nome, descrizione }) => ({ id, nome, descrizione, preso: null, voci: [], ...salvate.get(chiaveMeta(id)) }));
}

/** La categoria più vecchia da rifare, già prenotata; null se sono tutte fresche o già in corso. */
export async function daRifare(db, categorie) {
  const vecchie = categorie
    .filter((c) => !c.preso || Date.now() - Date.parse(c.preso + 'Z') > CLASSIFICA_OGNI)
    .sort((a, b) => (a.preso || '').localeCompare(b.preso || ''));
  for (const c of vecchie) if (await prenota(db, c.id)) return c.id;
  return null;
}

export async function aggiornaCategoria(env, id) {
  const cat = CATEGORIE.find((c) => c.id === id);
  const voti = Array.from({ length: 101 - cat.da }, (_, i) => 100 - i);
  const voci = [];
  for (const gruppo of aLotti(voti, PARALLELE)) {
    const liste = await Promise.all(gruppo.map((v) => giochiPerVoto(env.ITAD_KEY, v, { quanti: cat.quanti, filtro: cat.filtro })));
    for (const l of liste) voci.push(...l);
  }
  const uniche = [...new Map(voci.map((v) => [v.id, v])).values()];
  const app = uniche.length ? await appidDaItad(env.ITAD_KEY, uniche.map((v) => v.id)) : {};
  for (const v of uniche) v.appid = app[v.id] || null;
  const salvata = { preso: new Date().toISOString().slice(0, 16), voci: uniche };
  await env.DB.prepare('INSERT OR REPLACE INTO meta (chiave, valore) VALUES (?, ?)').bind(chiaveMeta(id), JSON.stringify(salvata)).run();
  try { await aggiornaVotiSeguiti(env, VOTI_PER_GIRO); } catch (e) { console.log('voti dei giochi seguiti non presi', e.message); }
  return salvata;
}

// Voto dei giochi seguiti: Steam dal suo id ITAD; Switch da quello del gemello Steam (voto della versione PC).
export async function aggiornaVotiSeguiti(env, massimo) {
  const limite = new Date(Date.now() - VOTI_OGNI * 86_400_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT id, piattaforma, codice, itad_id, gemello FROM giochi
     WHERE id IN (SELECT DISTINCT gioco_id FROM seguiti) AND (voto_preso IS NULL OR voto_preso < ?)
     ORDER BY voto_preso LIMIT ?`,
  ).bind(limite, massimo).all();
  if (!results.length) return 0;
  const appid = (g) => {
    if (g.piattaforma === 'steam') return g.codice;
    try { const gm = JSON.parse(g.gemello || 'null'); return gm?.piattaforma === 'steam' ? gm.codice : null; } catch { return null; }
  };
  const daCercare = results.filter((g) => !(g.piattaforma === 'steam' && g.itad_id != null) && appid(g)).map(appid);
  const ids = daCercare.length ? await idItad(env.ITAD_KEY, daCercare) : {};
  const voti = [];
  for (const gruppo of aLotti(results, PARALLELE)) {
    voti.push(...await Promise.all(gruppo.map((g) => {
      const id = g.piattaforma === 'steam' && g.itad_id != null ? g.itad_id : ids[appid(g)];
      return id ? metascore(env.ITAD_KEY, id) : null;
    })));
  }
  const giorno = oggi();
  await env.DB.batch(results.map((g, i) => env.DB.prepare('UPDATE giochi SET voto = ?, voto_preso = ? WHERE id = ?').bind(voti[i], giorno, g.id)));
  return results.length;
}
