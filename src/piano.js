// Piano acquisti: dato un budget mensile, quando comprare ogni gioco della lista.
//
// Tappe: "adesso" e i prossimi saldi Steam ufficiali. I giochi PC che conviene aspettare vanno ai
// saldi con il prezzo stimato; quelli da comprare subito vanno ad "adesso". Prima i giochi con la
// priorità, poi quelli che vuole anche un amico, poi quelli col risparmio più grande.
// Se il budget di un mese finisce, il gioco slitta ai saldi successivi.
// I giochi Switch e Xbox che non sono in sconto restano in "quando scende": le console non annunciano i saldi.

import { SALDI_STEAM } from './calendario.js';
import { stimaSaldo } from './stima.js';

const fmtMese = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'Europe/Rome' });
const fmtGiorno = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' });
const meseDi = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).format(new Date(t));
const tondo = (x) => Math.round(x * 100) / 100;
const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
const TAPPE_SALDI = 4;

/** Prezzo migliore di oggi in euro: con IsThereAnyDeal è l'offerta migliore fra i negozi PC. */
export function prezzoOggi(g) {
  const s = g.negozio?.prezzo, b = g.cheapshark;
  if (b?.valuta === 'EUR' && b.migliore && (s == null || b.migliore.prezzo < s - 0.005)) return { prezzo: b.migliore.prezzo, negozio: b.migliore.negozio };
  return s == null ? null : { prezzo: s, negozio: { switch: 'eShop', xbox: 'Xbox Store' }[g.piattaforma] || 'Steam' };
}

/** Il meno che si spende oggi: la chiave, se la lista ha i key shop accesi e costa meno dei negozi ufficiali. */
export function prezzoMinimo(g) {
  const u = prezzoOggi(g), k = g.keyshop?.prezzo;
  return k > 0 && (!u || k < u.prezzo - 0.005) ? { prezzo: k, negozio: 'key shop', chiave: true } : u;
}

/** Prezzo che ci si può aspettare ai saldi, con la fonte. Mai più alto del prezzo di oggi. */
export function prezzoAiSaldi(g, saldo) {
  const ora = prezzoOggi(g)?.prezzo;
  if (ora == null) return null;
  const s = stimaSaldo(g.stagioni, saldo);
  if (s) return { prezzo: Math.min(ora, s.stima), fonte: 'storico', coerente: s.coerente };
  // Senza storico per stagione: lo sconto migliore di sempre (CheapShark, $) applicato al prezzo pieno italiano.
  const cs = g.cheapshark, pieno = g.negozio?.pieno;
  if (cs?.minimo?.prezzo > 0 && cs?.migliore?.pieno > 0 && pieno > 0) {
    const quota = Math.min(1, cs.minimo.prezzo / cs.migliore.pieno);
    return { prezzo: Math.min(ora, tondo(pieno * quota)), fonte: 'minimo' };
  }
  return { prezzo: ora, fonte: 'oggi' };
}

/**
 * giochi: come li vede la pagina (con verdetto, priorita, amici, comprato, stagioni).
 * budget: € al mese o null (nessun limite). spesoMese: € già spesi nel mese in corso.
 */
export function piano(giochi, { budget = null, spesoMese = 0, adesso = Date.now(), saldi = SALDI_STEAM } = {}) {
  const meseOra = meseDi(adesso);
  const inCorso = saldi.find((s) => Date.parse(s.inizio) <= adesso && adesso < Date.parse(s.fine));
  const prossimi = saldi.filter((s) => Date.parse(s.inizio) > adesso).slice(0, TAPPE_SALDI);

  const tappe = [
    { chiave: 'adesso', titolo: inCorso ? `Adesso: ${inCorso.nome.toLowerCase()} in corso` : 'Adesso', quando: inCorso ? `fino al ${fmtGiorno.format(new Date(inCorso.fine))}` : fmtMese.format(new Date(adesso)), mese: meseOra, giochi: [] },
    ...prossimi.map((s) => ({
      chiave: `saldo:${s.inizio.slice(0, 10)}`, titolo: s.nome, quando: `dal ${fmtGiorno.format(new Date(s.inizio))}`,
      mese: meseDi(s.inizio), stimato: !!s.stimato, saldo: s, giochi: [],
    })),
  ];
  const usato = {};   // mese → € pianificati
  const resto = (mese) => (budget == null ? Infinity : budget - (mese === meseOra ? spesoMese : 0) - (usato[mese] || 0));
  const prendi = (t, voce) => { t.giochi.push(voce); usato[t.mese] = tondo((usato[t.mese] || 0) + voce.prezzo); };

  const daPianificare = giochi.filter((g) => !g.comprato && prezzoMinimo(g) && g.verdetto);
  const risparmioAtteso = (g) => (g.piattaforma === 'steam' && prossimi[0] && prezzoOggi(g) ? prezzoOggi(g).prezzo - (prezzoAiSaldi(g, prossimi[0])?.prezzo ?? prezzoOggi(g).prezzo) : 0);
  daPianificare.sort((a, b) => (b.priorita || 0) - (a.priorita || 0)
    || (b.amici?.length || 0) - (a.amici?.length || 0)
    || (a.verdetto.azione === 'compra' ? 0 : 1) - (b.verdetto.azione === 'compra' ? 0 : 1)
    || risparmioAtteso(b) - risparmioAtteso(a));

  const quandoScende = [], fuori = [];
  let risparmio = 0;
  for (const g of daPianificare) {
    const oggiP = prezzoMinimo(g);
    const ora = oggiP.prezzo;
    const base = { id: g.id, titolo: g.titolo, immagine: g.immagine, piattaforma: g.piattaforma, prezzo_ora: ora, priorita: !!g.priorita, amici: g.amici || [] };
    const consoleFerma = g.piattaforma !== 'steam' && g.verdetto.azione !== 'compra';
    if (consoleFerma) { quandoScende.push({ ...base, prezzo: ora, motivo: g.verdetto.breve }); continue; }

    // Tappe possibili per questo gioco, in ordine: subito se conviene, altrimenti i saldi.
    // Una chiave che costa già quanto ci si aspetta ai prossimi saldi, o meno, si prende subito.
    const attesi = prossimi.map((s) => prezzoAiSaldi(g, s)?.prezzo).filter((x) => x != null);
    const subito = g.verdetto.azione === 'compra' || (oggiP.chiave && attesi.every((x) => ora <= x + 0.005)) || (inCorso && g.piattaforma === 'steam' && g.verdetto.azione !== 'aspetta');
    const candidate = [];
    if (subito) candidate.push({ t: tappe[0], prezzo: ora, fonte: 'oggi' });
    if (g.piattaforma === 'steam') {
      for (const t of tappe.slice(1)) {
        const p = prezzoAiSaldi(g, t.saldo);
        if (p) candidate.push({ t, prezzo: p.prezzo, fonte: p.fonte, coerente: p.coerente });
      }
    }
    let messo = false, slittato = false;
    for (const c of candidate) {
      if (c.prezzo <= resto(c.t.mese) + 0.005) {
        const conChiave = c.fonte === 'oggi' && c.t.chiave === 'adesso' && oggiP.chiave;
        const motivo = conChiave ? '🔑 con chiave, da un key shop' : c.fonte === 'storico' ? `come ai saldi degli anni scorsi${c.coerente ? '' : ' (stima indicativa)'}`
          : c.fonte === 'minimo' ? 'se torna al minimo storico'
            : c.t.chiave === 'adesso' ? `${g.verdetto.breve}${!['Steam', 'eShop', 'Xbox Store'].includes(oggiP.negozio) ? ` · su ${oggiP.negozio}` : ''}` : 'nessun ribasso previsto';
        prendi(c.t, { ...base, prezzo: c.prezzo, stimato: c.fonte !== 'oggi', fonte: c.fonte, chiave: !!conChiave,
          motivo: slittato ? `${motivo} · spostato: prima non c'era budget` : motivo });
        risparmio += Math.max(0, ora - c.prezzo);
        messo = true;
        break;
      }
      slittato = true;
    }
    if (!messo) {
      const minimo = Math.min(...candidate.map((c) => c.prezzo), ora);
      fuori.push({ ...base, prezzo: minimo,
        motivo: budget != null && minimo > budget ? `anche al prezzo migliore previsto (${eur(minimo)}) supera da solo il budget di un mese`
          : g.piattaforma !== 'steam' && g.negozio.fine ? `lo sconto finisce il ${fmtGiorno.format(new Date(g.negozio.fine))} e questo mese il budget è finito`
            : 'non ci sta nel budget dei prossimi saldi' });
    }
  }

  for (const t of tappe) t.totale = tondo(t.giochi.reduce((s, x) => s + x.prezzo, 0));
  const mesi = Object.fromEntries([...new Set(tappe.map((t) => t.mese))].map((m) => [m, {
    nome: fmtMese.format(new Date(`${m}-15T12:00:00Z`)),
    pianificato: usato[m] || 0,
    speso: m === meseOra ? tondo(spesoMese) : 0,
    budget,
  }]));
  return {
    budget, speso_mese: tondo(spesoMese), mese_corrente: meseOra, mesi,
    tappe: tappe.filter((t) => t.giochi.length).map(({ saldo, ...t }) => t),
    quando_scende: quandoScende, fuori, risparmio: tondo(risparmio),
  };
}
