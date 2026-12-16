// "Compra o aspetta?": un verdetto in parole per ogni gioco, con il motivo.
// Usa solo dati veri: minimo storico (CheapShark, PC), minimo visto (storico proprio),
// date ufficiali dei saldi Steam, scadenza dello sconto eShop, prezzo obiettivo,
// e (se c'è lo storico di IsThereAnyDeal) il prezzo raggiunto ai saldi degli anni scorsi.

import { fraseStima } from './stima.js';

const fmtData = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' });
const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
const dollari = (x) => '$ ' + x.toFixed(2).replace('.', ',');
const data = (iso) => fmtData.format(new Date(iso));
const fmtOra = new Intl.DateTimeFormat('it-IT', { hour: 'numeric', timeZone: 'Europe/Rome' });
const ora = (iso) => fmtOra.format(new Date(iso));
const quando = (s) => (s.tra_giorni <= 0 ? `oggi alle ${ora(s.inizio)}` : s.tra_giorni === 1 ? `domani alle ${ora(s.inizio)}` : `tra ${s.tra_giorni} giorni, il ${data(s.inizio)}`);
const stima = (s) => (s.stimato ? ' (data stimata)' : '');
const saldo = (s) => `${s.nome.toLowerCase()} di Steam`;   // "saldi invernali di Steam"

function prossimoSaldo(saldi) {
  const p = saldi.prossimo;
  return p ? `Prossimi saldi Steam: ${p.nome.toLowerCase()} dal ${data(p.inizio)}${stima(p)}.` : '';
}

function pc(g, saldi) {
  const s = g.negozio, b = g.cheapshark?.migliore, atl = g.cheapshark?.minimo;
  const usd = g.cheapshark?.valuta === 'EUR' ? eur : dollari;   // offerte ITAD in euro, CheapShark in dollari
  const inCorso = saldi.in_corso;
  // Il prezzo migliore oggi in euro: con IsThereAnyDeal è l'offerta migliore fra tutti i negozi.
  const inEuro = g.cheapshark?.valuta === 'EUR';
  const top = inEuro && b && (!s || b.prezzo < s.prezzo - 0.005) ? { prezzo: b.prezzo, dove: `su ${b.negozio}` } : s ? { prezzo: s.prezzo, dove: 'su Steam' } : null;
  const scadenza = inEuro && b?.scade && top?.dove !== 'su Steam' ? ` L'offerta scade il ${data(b.scade)}.` : '';

  if (g.stato === 'minimo' && b) {
    const fine = inCorso ? ` I ${saldo(inCorso)} finiscono il ${data(inCorso.fine)}.` : scadenza;
    return { azione: 'compra', breve: 'Minimo storico', motivo: `${usd(b.prezzo)} su ${b.negozio}: non è mai costato meno.${fine}` };
  }
  if (g.obiettivo && top && top.prezzo <= g.obiettivo) {
    const pr = saldi.prossimo;
    if (!inCorso && pr && pr.tra_giorni <= 2) {
      return { azione: 'aspetta', breve: 'Obiettivo raggiunto, ma…',
        motivo: `${top.dove[0].toUpperCase()}${top.dove.slice(1)} costa ${eur(top.prezzo)}, sotto i tuoi ${eur(g.obiettivo)}, ma i ${saldo(pr)} partono ${quando(pr)}: conviene aspettare. Se l'hai già comprato, premi «L'ho comprato»: se scende ti dico come farti rimborsare.` };
    }
    return { azione: 'compra', breve: 'Sotto il tuo obiettivo', motivo: `${top.dove[0].toUpperCase()}${top.dove.slice(1)} costa ${eur(top.prezzo)}, sotto i ${eur(g.obiettivo)} che avevi scelto.${scadenza}` };
  }
  if (g.stato === 'vicino' && b && atl) {
    return { azione: 'compra', breve: 'Ottimo prezzo', motivo: `${usd(b.prezzo)} su ${b.negozio}, appena ${usd(b.prezzo - atl.prezzo)} sopra il minimo storico. Difficile fare molto meglio.` };
  }
  if (!s && !b) {
    return { azione: 'valuta', breve: 'Prezzo non disponibile', motivo: 'Non è in vendita su Steam, è gratis o non è ancora uscito.' };
  }
  const oggi = b?.prezzo ?? s.prezzo;
  const sopra = atl && atl.prezzo > 0 ? Math.round(((oggi - atl.prezzo) / atl.prezzo) * 100) : null;  // % sopra il minimo
  const meno = atl && oggi > 0 ? Math.round(((oggi - atl.prezzo) / oggi) * 100) : null;               // il minimo costa il X% in meno

  // Stima dai saldi degli anni scorsi (stesso saldo, in euro): la più concreta che c'è.
  const st = g.stima;
  if (st && top) {
    const fascia = st.coerente ? 'Probabilmente tornerà lì.'
      : `Probabilmente scenderà fra ${eur(Math.min(...st.anni.map((a) => a.minimo)))} e ${eur(Math.max(...st.anni.map((a) => a.minimo)))}.`;
    const Dove = top.dove[0].toUpperCase() + top.dove.slice(1);
    if (top.prezzo <= st.stima + 0.01) {
      return { azione: 'compra', breve: 'Già al prezzo dei saldi', motivo: `${Dove} costa ${eur(top.prezzo)}. ${fraseStima(st).replace('Ai saldi', 'Su Steam, ai saldi')} Aspettare non dovrebbe farti risparmiare.${scadenza}` };
    }
    if (inCorso) {
      return { azione: 'valuta', breve: 'Sopra gli anni scorsi', motivo: `Con i saldi in corso ${top.dove} costa ${eur(top.prezzo)}. ${fraseStima(st)} Può darsi che quest'anno non scenda di più.` };
    }
    const p = saldi.prossimo;
    if (p && p.tra_giorni <= 45) {
      return { azione: 'aspetta', breve: p.tra_giorni <= 0 ? 'Saldi da stasera' : p.tra_giorni === 1 ? 'Saldi da domani' : `Saldi tra ${p.tra_giorni} giorni`,
        motivo: `I ${saldo(p)} partono ${quando(p)}${stima(p)}. Oggi ${top.dove} costa ${eur(top.prezzo)}. ${fraseStima(st)} ${fascia}` };
    }
  }

  if (inCorso) {
    if (atl) {
      return { azione: 'aspetta', breve: 'Non è il suo momento', motivo: `Anche con i saldi in corso è ${sopra}% sopra il minimo storico (${usd(atl.prezzo)}). ${prossimoSaldo(saldi)}`.trim() };
    }
    return { azione: 'valuta', breve: 'In saldo', motivo: `I ${saldo(inCorso)} finiscono il ${data(inCorso.fine)}. Il minimo storico non è ancora noto.` };
  }
  const p = saldi.prossimo;
  if (p && p.tra_giorni <= 45) {
    const min = atl ? ` Il minimo storico è ${usd(atl.prezzo)}, oggi il prezzo migliore è ${usd(oggi)}.` : '';
    return { azione: 'aspetta', breve: p.tra_giorni <= 0 ? 'Saldi da stasera' : p.tra_giorni === 1 ? 'Saldi da domani' : `Saldi tra ${p.tra_giorni} giorni`,
      motivo: `I ${saldo(p)} partono ${quando(p)}${stima(p)}.${min}` };
  }
  if (atl && sopra > 0) {
    const scontato = (b?.sconto || s?.sconto || 0) > 0;
    return {
      azione: 'aspetta',
      breve: scontato ? 'Si è visto di meglio' : 'Prezzo pieno',
      motivo: `${scontato ? 'Scontato' : 'A prezzo pieno'}, ma il minimo storico è ${usd(atl.prezzo)} (${meno}% in meno). ${prossimoSaldo(saldi)}`.trim(),
    };
  }
  return { azione: 'aspetta', breve: 'Prezzo pieno', motivo: prossimoSaldo(saldi) || 'Nessuno sconto in corso.' };
}

function nintendo(g) {
  const s = g.negozio, mv = g.minimo_visto;
  if (!s) return { azione: 'valuta', breve: 'Prezzo non disponibile', motivo: "Non è in vendita sull'eShop italiano, è gratis o non è ancora uscito." };
  if (g.obiettivo && s.prezzo <= g.obiettivo) {
    return { azione: 'compra', breve: 'Sotto il tuo obiettivo', motivo: `Sull'eShop costa ${eur(s.prezzo)}, sotto i ${eur(g.obiettivo)} che avevi scelto.` };
  }
  const fine = s.fine ? ` Lo sconto finisce il ${data(s.fine)}.` : '';
  const giorniStorico = mv ? Math.round((Date.now() - Date.parse(mv.da)) / 86_400_000) : 0;
  if (s.sconto > 0 && mv && s.prezzo <= mv.prezzo + 0.001) {
    if (s.sconto >= 50 || giorniStorico >= 60) {
      return { azione: 'compra', breve: s.sconto >= 50 ? `Sconto del ${s.sconto}%` : 'Minimo visto', motivo: `${eur(s.prezzo)} invece di ${eur(s.pieno)}: il prezzo più basso visto finora.${fine}` };
    }
    return { azione: 'valuta', breve: `Sconto del ${s.sconto}%`, motivo: `Il prezzo più basso visto, ma lo seguiamo solo dal ${data(mv.da)}: Nintendo a volte fa sconti più forti.${fine}` };
  }
  if (s.sconto > 0) {
    const prima = mv ? ` ma il ${data(mv.data)} costava ${eur(mv.prezzo)}` : '';
    return { azione: 'aspetta', breve: 'Si è visto di meglio', motivo: `Scontato del ${s.sconto}%,${prima}.${fine}` };
  }
  const visto = mv && mv.prezzo < s.prezzo ? ` Il ${data(mv.data)} costava ${eur(mv.prezzo)}.` : '';
  return { azione: 'aspetta', breve: 'Prezzo pieno', motivo: `Nessuno sconto ora. Nintendo non annuncia le date dei saldi: ti avviso io quando scende.${visto}` };
}

/** g: gioco come lo vede la pagina (negozio, cheapshark, stato, minimo_visto, obiettivo, gemello). */
export function verdetto(g, saldi) {
  // Già comprato: parla il guardiano del rimborso.
  if (g.comprato) {
    return { azione: g.comprato.rimborso ? 'rimborso' : 'comprato', breve: g.comprato.breve, motivo: g.comprato.motivo };
  }
  // Regalato adesso da qualche negozio: niente da comprare.
  if (g.regalo) {
    const r = g.regalo;
    const altroNegozio = g.piattaforma === 'steam' && r.negozio !== 'Steam' ? ` È la versione ${r.negozio}, non quella Steam.` : '';
    const ore = r.fine ? (Date.parse(r.fine) - Date.now()) / 36e5 : null;
    // L'ora esatta solo quando la fonte la dà con il fuso (Epic); GamerPower indica solo il giorno.
    const alle = ore != null && ore < 48 && r.fine.endsWith('Z') ? ` alle ${new Date(r.fine).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })}` : '';
    return { azione: 'gratis', breve: ore != null && ore < 48 ? 'Gratis, ancora per poco' : 'Gratis adesso',
      motivo: `${r.negozio} lo regala${r.fine ? ` fino al ${data(r.fine)}${alle}` : ''}: lo prendi e resta tuo per sempre.${altroNegozio}${r.preso ? ' L\'hai già preso.' : ''}` };
  }
  if (g.stato === 'attesa') return { azione: 'valuta', breve: 'Prezzi in arrivo', motivo: 'Il primo controllo è in corso.' };
  const v = g.piattaforma === 'switch' ? nintendo(g) : pc(g, saldi);
  // Co-op: un amico ce l'ha già, quindi la tua copia basta per giocare insieme.
  if (g.gruppo?.multi && g.amici_hanno?.length) {
    v.motivo += ` ${g.amici_hanno.join(' e ')} ce l'ha già: con la tua copia potete giocare insieme subito.`;
  }
  // Stesso gioco sull'altra piattaforma, molto più economico: lo si dice.
  const gm = g.gemello, s = g.negozio;
  const b = g.cheapshark?.valuta === 'EUR' ? g.cheapshark.migliore : null;
  const qui = s ? (b && g.piattaforma === 'steam' ? Math.min(b.prezzo, s.prezzo) : s.prezzo) : null;   // PC: offerta migliore in euro
  if (gm?.negozio && qui != null && qui - gm.negozio.prezzo >= 0.995) {   // 0,995: 14,99 − 13,99 in virgola mobile fa 0,9999…
    const dove = gm.piattaforma === 'switch' ? 'su Switch' : 'su PC';
    v.motivo += ` ${dove[0].toUpperCase()}${dove.slice(1)} oggi costa ${eur(gm.negozio.prezzo)}, ${eur(qui - gm.negozio.prezzo)} in meno.`;
  }
  return v;
}
