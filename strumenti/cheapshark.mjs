#!/usr/bin/env node
// Scarica da CheapShark offerte e minimo storico dei giochi PC seguiti e li consegna al Worker.
// Gira su GitHub Actions (CheapShark non accetta richieste dai Worker Cloudflare).
//
// Variabili: PREZZI_URL (indirizzo del Worker) e CHIAVE_INTERNA (segreto condiviso col Worker).
const URL_WORKER = process.env.PREZZI_URL;
const CHIAVE = process.env.CHIAVE_INTERNA;
if (!URL_WORKER || !CHIAVE) { console.error('Mancano PREZZI_URL o CHIAVE_INTERNA'); process.exit(1); }

const UA = 'PrezziGiochi/1.0 (personal wishlist, github actions)';
const CS = 'https://www.cheapshark.com/api/1.0';
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const aLotti = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

async function scarica(url, opzioni = {}, tentativi = 3, nullSe404 = false) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { ...opzioni, headers: { 'User-Agent': UA, Accept: 'application/json', ...opzioni.headers } });
    if (r.ok) return r.json();
    if (r.status === 404 && nullSe404) return null;
    if (i >= tentativi - 1) throw new Error(`${url.split('?')[0]} -> ${r.status} ${(await r.text()).slice(0, 200)}`);
    await pausa(r.status === 429 ? 10_000 : 2_000 * (i + 1));
  }
}

const auth = { Authorization: `Bearer ${CHIAVE}` };
const giochi = await scarica(`${URL_WORKER}/api/interno/pc`, { headers: auth });
console.log(`${giochi.length} giochi PC da controllare`);
if (!giochi.length) process.exit(0);

const negozi = Object.fromEntries((await scarica(`${CS}/stores`)).map((s) => [s.storeID, s.storeName]));

for (const g of giochi.filter((x) => !x.cs_id)) {
  // CheapShark risponde 404 se non ha il gioco in catalogo: si salta quello, non tutti gli altri
  const r = await scarica(`${CS}/games?steamAppID=${g.codice}`, {}, 3, true);
  g.cs_id = r?.[0]?.gameID || null;
  await pausa(400);
}

const fuori = [];
for (const lotto of aLotti(giochi.filter((g) => g.cs_id), 25)) {
  const d = await scarica(`${CS}/games?ids=${lotto.map((g) => g.cs_id).join(',')}`);
  for (const g of lotto) {
    const x = d?.[g.cs_id];
    if (!x) continue;
    const b = [...(x.deals || [])].sort((p, q) => p.price - q.price)[0];
    const atl = x.cheapestPriceEver;
    fuori.push({
      id: g.id, cs_id: g.cs_id,
      migliore: b ? {
        prezzo: +b.price, pieno: +b.retailPrice, sconto: Math.round(+b.savings),
        negozio: negozi[b.storeID] || `negozio ${b.storeID}`,
        link: `https://www.cheapshark.com/redirect?dealID=${b.dealID}`,
      } : null,
      minimo: atl?.price ? { prezzo: +atl.price, data: new Date(atl.date * 1000).toISOString().slice(0, 10) } : null,
    });
  }
  await pausa(1000);
}

const r = await scarica(`${URL_WORKER}/api/interno/pc`, {
  method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ giochi: fuori }),
});
console.log(`consegnati ${r.aggiornati} giochi (${giochi.length - fuori.length} senza dati CheapShark)`);
