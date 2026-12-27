// Dati in più sui giochi seguiti: italiano, abbonamenti, bundle.
// Cambiano poco: si aggiornano quando qualcuno apre la pagina, dopo la risposta (ctx.waitUntil),
// pochi giochi per volta. Il giro programmato resta libero per i prezzi e gli avvisi.
// Al massimo circa 25 richieste per esecuzione (limite del piano gratuito: 50).
import { abbonamentiItad, abbonamentiXbox, bundleItad, linguaSteamDi, lingueSwitch } from './fonti.js';

const PRENOTA_PER = 10 * 60 * 1000;      // due pagine aperte insieme non rifanno lo stesso lavoro
const LINGUE_PER_GIRO = 8;               // Steam: una richiesta per gioco
const BUNDLE_PER_GIRO = 10;              // ITAD: una richiesta per gioco
const BUNDLE_OGNI = 3;                   // giorni: un bundle dura di solito 2-3 settimane
const ABBONAMENTI_OGNI = 20 * 3600 * 1000;

const oggi = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());

async function prenota(db) {
  const ora = Date.now();
  const r = await db.prepare(
    `INSERT INTO meta (chiave, valore) VALUES ('extra_tentato', ?1)
     ON CONFLICT (chiave) DO UPDATE SET valore = ?1 WHERE CAST(valore AS INTEGER) < ?2`,
  ).bind(String(ora), ora - PRENOTA_PER).run();
  return r.meta.changes > 0;
}

/** Aggiorna lingua, abbonamenti e bundle dei giochi seguiti, se serve. Mai bloccante. */
export async function arricchisci(env) {
  const db = env.DB;
  const limiteBundle = new Date(Date.now() - BUNDLE_OGNI * 86_400_000).toISOString().slice(0, 10);
  const abb = await db.prepare("SELECT valore FROM meta WHERE chiave = 'abbonamenti_preso'").first();
  const abbonamentiVecchi = (!abb || Date.now() - +abb.valore > ABBONAMENTI_OGNI);
  const { results: giochi } = await db.prepare(
    `SELECT id, piattaforma, codice, itad_id, lingua, bundle_preso FROM giochi
     WHERE id IN (SELECT DISTINCT gioco_id FROM seguiti)`,
  ).all();
  const senzaLingua = giochi.filter((g) => g.lingua == null);
  const bundleDa = env.ITAD_KEY
    ? giochi.filter((g) => g.piattaforma === 'steam' && g.itad_id && (!g.bundle_preso || g.bundle_preso < limiteBundle))
      .sort((a, b) => (a.bundle_preso || '').localeCompare(b.bundle_preso || '')).slice(0, BUNDLE_PER_GIRO)
    : [];
  if (!senzaLingua.length && !bundleDa.length && !abbonamentiVecchi) return;
  if (!await prenota(db)) return;

  const scritture = [];
  // Italiano
  for (const g of senzaLingua.filter((x) => x.piattaforma === 'steam').slice(0, LINGUE_PER_GIRO)) {
    try {
      const l = await linguaSteamDi(g.codice);   // '' = Steam non lo dice: non si richiede più
      scritture.push(db.prepare('UPDATE giochi SET lingua = ? WHERE id = ?').bind(l || '', g.id));
    } catch (e) { console.log('lingua non presa', g.codice, e.message); break; }
  }
  const sw = senzaLingua.filter((x) => x.piattaforma === 'switch');
  if (sw.length) {
    try {
      const l = await lingueSwitch(sw.slice(0, 60).map((g) => g.codice));
      for (const g of sw.slice(0, 60)) scritture.push(db.prepare('UPDATE giochi SET lingua = ? WHERE id = ?').bind(l[g.codice] || '', g.id));
    } catch (e) { console.log('lingue Switch non prese', e.message); }
  }
  // Abbonamenti: una richiesta per tutti i giochi PC
  if (abbonamentiVecchi) {
    const conId = env.ITAD_KEY ? giochi.filter((g) => g.piattaforma === 'steam' && g.itad_id) : [];
    const xbox = giochi.filter((g) => g.piattaforma === 'xbox');
    if (xbox.length) {
      try {
        const di = await abbonamentiXbox();
        for (const g of xbox) {
          const ab = di(g.codice);
          scritture.push(db.prepare('UPDATE giochi SET abbonamenti = ? WHERE id = ?').bind(ab.length ? JSON.stringify(ab) : null, g.id));
        }
      } catch (e) { console.log('Game Pass non letto', e.message); }
    }
    try {
      const a = conId.length ? await abbonamentiItad(env.ITAD_KEY, conId.map((g) => g.itad_id)) : {};
      for (const g of conId) {
        const subs = a[g.itad_id] || [];
        scritture.push(db.prepare('UPDATE giochi SET abbonamenti = ? WHERE id = ?').bind(subs.length ? JSON.stringify(subs) : null, g.id));
      }
      scritture.push(db.prepare("INSERT OR REPLACE INTO meta (chiave, valore) VALUES ('abbonamenti_preso', ?)").bind(String(Date.now())));
    } catch (e) { console.log('abbonamenti non presi', e.message); }
  }
  // Bundle
  for (const g of bundleDa) {
    try {
      const b = await bundleItad(env.ITAD_KEY, g.itad_id);
      const vuoto = !b.attivo && !b.minimo;
      scritture.push(db.prepare('UPDATE giochi SET bundle = ?, bundle_preso = ? WHERE id = ?').bind(vuoto ? null : JSON.stringify(b), oggi(), g.id));
    } catch (e) { console.log('bundle non presi', g.itad_id, e.message); break; }   // limite ITAD: si riprende dopo
  }
  for (let i = 0; i < scritture.length; i += 50) await db.batch(scritture.slice(i, i + 50));
}
