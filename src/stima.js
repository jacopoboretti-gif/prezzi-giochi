// Stima del prezzo ai prossimi saldi Steam: non un'intelligenza artificiale, ma quello che è
// successo davvero negli anni passati nella stessa stagione di saldi.
//
// Le date esatte dei saldi passati non sono uguali in tutte le fonti (es. autunno 2025), quindi si
// usano finestre larghe attorno a ogni stagione, stabili da anni. Ogni finestra contiene il saldo vero.

const FINESTRE = {
  inverno: [['12-15', '01-08']],                     // dicembre → inizio gennaio (anno = quello di dicembre)
  primavera: [['03-08', '03-28']],
  estate: [['06-20', '07-15']],
  autunno: [['09-25', '10-12'], ['11-18', '12-06']], // Valve l'ha spostato da fine novembre a inizio ottobre
};
export const STAGIONI = Object.keys(FINESTRE);
const ANNI = 3;

/** Prezzo più basso in vigore nella finestra [a, b], con lo storico a gradini (il prezzo resta finché cambia). */
function minimoTra(punti, a, b) {
  let prima = null, min = null;
  for (const p of punti) {
    if (p.t < a) { prima = p; continue; }
    if (p.t > b) break;
    min = min == null ? p.prezzo : Math.min(min, p.prezzo);
  }
  if (prima) min = min == null ? prima.prezzo : Math.min(min, prima.prezzo);
  return min;
}

/**
 * punti: [{ t: 'AAAA-MM-GG…', prezzo: € }] in ordine di tempo (ogni cambio di prezzo).
 * Restituisce per ogni stagione i minimi degli ultimi anni completi, dal più recente.
 */
export function minimiPerStagione(punti, adesso = new Date()) {
  const p = punti.filter((x) => x && typeof x.t === 'string' && Number.isFinite(x.prezzo)).sort((x, y) => (x.t < y.t ? -1 : 1));
  if (!p.length) return null;
  const inizio = p[0].t.slice(0, 10);
  const oggi = adesso.toISOString().slice(0, 10);
  const fuori = {};
  for (const [stagione, finestre] of Object.entries(FINESTRE)) {
    const anni = [];
    for (let anno = adesso.getUTCFullYear(); anno >= adesso.getUTCFullYear() - 6 && anni.length < ANNI; anno--) {
      let min = null;
      for (const [da, a] of finestre) {
        const fine = da > a ? `${anno + 1}-${a}` : `${anno}-${a}`;
        const ini = `${anno}-${da}`;
        if (fine >= oggi || ini < inizio) continue;   // finestra non ancora finita o prima dello storico
        const m = minimoTra(p, ini, `${fine}T23:59`);
        if (m != null) min = min == null ? m : Math.min(min, m);
      }
      if (min != null) anni.push({ anno, minimo: Math.round(min * 100) / 100 });
    }
    if (anni.length) fuori[stagione] = anni;
  }
  return fuori;
}

/**
 * Stima per il prossimo saldo (o quello in corso).
 * stima = minimo dell'ultimo anno (i prezzi di un gioco tendono a scendere col tempo, non a salire).
 * coerente = gli ultimi due anni sono entro il 15%: la stima è affidabile.
 */
export function stimaSaldo(stagioni, saldo) {
  const anni = saldo?.stagione && stagioni?.[saldo.stagione];
  if (!anni?.length) return null;
  const [ultimo, prima] = anni;
  const coerente = !!prima && Math.abs(ultimo.minimo - prima.minimo) <= 0.15 * Math.max(ultimo.minimo, prima.minimo);
  return { stagione: saldo.stagione, nome: saldo.nome, anni, stima: ultimo.minimo, coerente };
}

/** Frase per il verdetto: "Ai saldi invernali del 2025 è sceso a 6,24 €, nel 2024 a 6,24 €." */
export function fraseStima(s) {
  const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
  const [u, ...altri] = s.anni;
  const resto = altri.map((a) => `nel ${a.anno} a ${eur(a.minimo)}`).join(', ');
  return `Ai ${s.nome.toLowerCase()} del ${u.anno} è sceso a ${eur(u.minimo)}${resto ? `, ${resto}` : ''}.`;
}
