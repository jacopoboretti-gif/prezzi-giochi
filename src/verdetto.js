// "Compra o aspetta?": un verdetto in parole per ogni gioco, con il motivo.
// Usa solo dati veri: minimo storico (CheapShark, PC), minimo visto (storico proprio),
// date ufficiali dei saldi Steam, scadenza dello sconto eShop, prezzo obiettivo,
// e (se c'è lo storico di IsThereAnyDeal) il prezzo raggiunto ai saldi degli anni scorsi.

import { fraseStima } from './stima.js';
import { SALDI_STEAM } from './calendario.js';
import { prezzoMinimo, prezzoOggi } from './piano.js';

const fmtData = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' });
const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
const dollari = (x) => '$ ' + x.toFixed(2).replace('.', ',');
const data = (iso) => fmtData.format(new Date(iso));
// "il 12 dicembre" ma "l'11 dicembre", "dell'8 gennaio", "all'1 marzo".
const ELISO = { il: "l'", al: "all'", dal: "dall'", del: "dell'" };
const conArt = (art, giorno) => (/^(1|8|11)\s/.test(giorno) ? ELISO[art] + giorno : `${art} ${giorno}`);
const fmtOra = new Intl.DateTimeFormat('it-IT', { hour: 'numeric', timeZone: 'Europe/Rome' });
const ora = (iso) => fmtOra.format(new Date(iso));
const quando = (s) => (s.tra_giorni <= 0 ? `oggi alle ${ora(s.inizio)}` : s.tra_giorni === 1 ? `domani alle ${ora(s.inizio)}` : `tra ${s.tra_giorni} giorni, ${conArt('il', data(s.inizio))}`);
const stima = (s) => (s.stimato ? ' (data stimata)' : '');
const saldo = (s) => `${s.nome.toLowerCase()} di Steam`;   // "saldi invernali di Steam"
const fmtMese = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'Europe/Rome' });
const giorniDa = (iso) => (Date.now() - Date.parse(iso)) / 86_400_000;
// Steamworks: «A product cannot be discounted for 30 days following a price increase», saldi stagionali compresi.
const BLOCCO_STEAM = 30;
const fineBlocco = (giorno) => new Date(Date.parse(giorno + 'T12:00:00Z') + BLOCCO_STEAM * 86_400_000).toISOString().slice(0, 10);

function prossimoSaldo(saldi) {
  const p = saldi.prossimo;
  return p ? `Prossimi saldi Steam: ${p.nome.toLowerCase()} ${conArt('dal', data(p.inizio))}${stima(p)}.` : '';
}

function pc(g, saldi) {
  const s = g.negozio, b = g.cheapshark?.migliore, atl = g.cheapshark?.minimo;
  const usd = g.cheapshark?.valuta === 'EUR' ? eur : dollari;   // offerte ITAD in euro, CheapShark in dollari
  const inCorso = saldi.in_corso;
  // Il prezzo migliore oggi in euro: con IsThereAnyDeal è l'offerta migliore fra tutti i negozi.
  const inEuro = g.cheapshark?.valuta === 'EUR';
  const top = inEuro && b && (!s || b.prezzo < s.prezzo - 0.005) ? { prezzo: b.prezzo, dove: `su ${b.negozio}` } : s ? { prezzo: s.prezzo, dove: 'su Steam' } : null;
  const scadenza = inEuro && b?.scade && top?.dove !== 'su Steam' ? ` L'offerta scade ${conArt('il', data(b.scade))}.` : '';

  if (g.stato === 'minimo' && b) {
    const fine = inCorso ? ` I ${saldo(inCorso)} finiscono ${conArt('il', data(inCorso.fine))}.` : scadenza;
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
    return { azione: 'valuta', breve: 'In saldo', motivo: `I ${saldo(inCorso)} finiscono ${conArt('il', data(inCorso.fine))}. Il minimo storico non è ancora noto.` };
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

// Console: niente minimo storico né calendario dei saldi, vale il minimo visto da noi.
const CONSOLE = {
  switch: { chi: 'Nintendo', sul: "sull'eShop", Sul: "Sull'eShop" },
  xbox: { chi: 'Microsoft', sul: "sull'Xbox Store", Sul: "Sull'Xbox Store" },
};

function console_(g) {
  const c = CONSOLE[g.piattaforma];
  const s = g.negozio, mv = g.minimo_visto;
  if (!s) return { azione: 'valuta', breve: 'Prezzo non disponibile', motivo: `Non è in vendita ${c.sul} italiano, è gratis o non è ancora uscito.` };
  if (g.obiettivo && s.prezzo <= g.obiettivo) {
    return { azione: 'compra', breve: 'Sotto il tuo obiettivo', motivo: `${c.Sul} costa ${eur(s.prezzo)}, sotto i ${eur(g.obiettivo)} che avevi scelto.` };
  }
  const fine = s.fine ? ` Lo sconto finisce ${conArt('il', data(s.fine))}.` : '';
  const giorniStorico = mv ? Math.round((Date.now() - Date.parse(mv.da)) / 86_400_000) : 0;
  if (s.sconto > 0 && mv && s.prezzo <= mv.prezzo + 0.001) {
    if (s.sconto >= 50 || giorniStorico >= 60) {
      return { azione: 'compra', breve: s.sconto >= 50 ? `Sconto del ${s.sconto}%` : 'Minimo visto', motivo: `${eur(s.prezzo)} invece di ${eur(s.pieno)}: il prezzo più basso visto finora.${fine}` };
    }
    return { azione: 'valuta', breve: `Sconto del ${s.sconto}%`, motivo: `Il prezzo più basso visto, ma lo seguiamo solo ${conArt('dal', data(mv.da))}: ${c.chi} a volte fa sconti più forti.${fine}` };
  }
  if (s.sconto > 0) {
    const prima = mv ? ` ma ${conArt('il', data(mv.data))} costava ${eur(mv.prezzo)}` : '';
    return { azione: 'aspetta', breve: 'Si è visto di meglio', motivo: `Scontato del ${s.sconto}%,${prima}.${fine}` };
  }
  const visto = mv && mv.prezzo < s.prezzo ? ` Il ${data(mv.data)} costava ${eur(mv.prezzo)}.` : '';
  return { azione: 'aspetta', breve: 'Prezzo pieno', motivo: `Nessuno sconto ora. ${c.chi} non annuncia le date dei saldi: ti avviso io quando scende.${visto}` };
}

/** g: gioco come lo vede la pagina (negozio, cheapshark, stato, minimo_visto, obiettivo, gemelli). */
export function verdetto(g, saldi) {
  // Già comprato: parla il guardiano del rimborso.
  if (g.comprato) {
    return { azione: g.comprato.rimborso ? 'rimborso' : 'comprato', breve: g.comprato.breve, motivo: g.comprato.motivo };
  }
  // Regalato adesso da qualche negozio: niente da comprare.
  if (g.regalo) {
    const r = g.regalo;
    const prime = r.negozio === 'Amazon Prime';
    const versione = prime ? r.riscatto : r.negozio;
    const altroNegozio = g.piattaforma === 'steam' && versione && versione !== 'Steam' ? ` È la versione ${versione}, non quella Steam.` : '';
    const ore = r.fine ? (Date.parse(r.fine) - Date.now()) / 36e5 : null;
    // L'ora esatta solo quando la fonte la dà con il fuso (Epic); GamerPower indica solo il giorno.
    const alle = ore != null && ore < 48 && r.fine.endsWith('Z') ? ` alle ${new Date(r.fine).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })}` : '';
    const finoAl = r.fine ? ` fino ${conArt('al', data(r.fine))}${alle}` : '';
    if (prime) {   // Amazon: gratis solo con l'abbonamento Prime, il codice va su Epic, GOG o l'app Amazon Games
      return { azione: 'gratis', breve: ore != null && ore < 48 ? 'Gratis con Prime, ancora per poco' : 'Gratis con Prime',
        motivo: `Con Amazon Prime è gratis${finoAl}${r.riscatto ? `: si riscatta su ${r.riscatto}` : ''} e resta tuo per sempre. Serve l'abbonamento Prime.${altroNegozio}${r.preso ? ' L\'hai già preso.' : ''}` };
    }
    return { azione: 'gratis', breve: ore != null && ore < 48 ? 'Gratis, ancora per poco' : 'Gratis adesso',
      motivo: `${r.negozio} lo regala${finoAl}: lo prendi e resta tuo per sempre.${altroNegozio}${r.preso ? ' L\'hai già preso.' : ''}` };
  }
  if (g.stato === 'attesa') return { azione: 'valuta', breve: 'Prezzi in arrivo', motivo: 'Il primo controllo è in corso.' };
  const v = g.piattaforma === 'steam' ? pc(g, saldi) : console_(g);
  // Co-op: un amico ce l'ha già, quindi la tua copia basta per giocare insieme.
  if (g.gruppo?.multi && g.amici_hanno?.length) {
    v.motivo += ` ${g.amici_hanno.join(' e ')} ce l'ha già: con la tua copia potete giocare insieme subito.`;
  }
  // Stesso gioco su un'altra piattaforma, molto più economico: si dice la più conveniente.
  const s = g.negozio;
  const gm = (g.gemelli || []).filter((x) => x.negozio).sort((x, y) => x.negozio.prezzo - y.negozio.prezzo)[0];
  const b = g.cheapshark?.valuta === 'EUR' ? g.cheapshark.migliore : null;
  const qui = s ? (b && g.piattaforma === 'steam' ? Math.min(b.prezzo, s.prezzo) : s.prezzo) : null;   // PC: offerta migliore in euro
  if (gm?.negozio && qui != null && qui - gm.negozio.prezzo >= 0.995) {   // 0,995: 14,99 − 13,99 in virgola mobile fa 0,9999…
    const dove = { switch: 'su Switch', xbox: 'su Xbox' }[gm.piattaforma] || 'su PC';
    v.motivo += ` ${dove[0].toUpperCase()}${dove.slice(1)} oggi costa ${eur(gm.negozio.prezzo)}, ${eur(qui - gm.negozio.prezzo)} in meno.`;
  }
  rialzo(v, g, saldi);
  conChiave(v, g);
  abbonamentiEBundle(v, g, qui);
  return v;
}

// Key shop (GG.deals), solo se la lista li ha accesi e solo quando costano meno dei negozi ufficiali.
// Sotto l'obiettivo valgono come un acquisto; altrimenti il consiglio resta quello, con il prezzo accanto.
function conChiave(v, g) {
  const p = prezzoMinimo(g);
  if (!p?.chiave) return;
  const u = prezzoOggi(g);
  if (g.obiettivo && p.prezzo <= g.obiettivo && !(u && u.prezzo <= g.obiettivo)) {
    v.azione = 'compra';
    v.breve = 'Sotto il tuo obiettivo, con chiave';
    v.motivo = `Con chiave costa ${eur(p.prezzo)}, sotto i ${eur(g.obiettivo)} che avevi scelto.${u ? ` Nei negozi ufficiali il minimo oggi è ${eur(u.prezzo)}, su ${u.negozio}.` : ''}`;
    return;
  }
  v.motivo += ` Con chiave costa ${eur(p.prezzo)}${u ? `, ${eur(u.prezzo - p.prezzo)} in meno` : ''}.`;
}

// Prezzo pieno alzato dal negozio: niente sconti Steam per 30 giorni, e sconti che partono dal prezzo alzato.
function rialzo(v, g, saldi) {
  const r = g.rialzo, s = g.negozio;
  if (!r?.data || !(r.da > 0)) return;
  const fra = giorniDa(r.data);
  const dove = CONSOLE[g.piattaforma]?.sul || 'su Steam';
  if (g.piattaforma === 'steam' && fra < BLOCCO_STEAM) {
    const fine = fineBlocco(r.data);
    const frase = `Il prezzo pieno su Steam è salito ${conArt('il', data(r.data))} da ${eur(r.da)} a ${eur(r.a)}: per le regole di Steam non può andare in sconto prima ${conArt('del', data(fine))}`;
    const p = saldi.in_corso || saldi.prossimo;
    if (p && Date.parse(p.fine) < Date.parse(fine + 'T00:00:00Z') && v.azione === 'aspetta') {
      // Il consiglio di aspettare i saldi non vale: su Steam quei saldi lo saltano.
      const dopo = SALDI_STEAM.find((x) => Date.parse(x.inizio) >= Date.parse(fine + 'T00:00:00Z'));
      v.breve = 'Prezzo appena alzato';
      v.motivo = `${frase}, quindi niente sconto Steam ai ${p.nome.toLowerCase()}. Gli altri negozi possono scontarlo lo stesso.`
        + (dopo ? ` I primi saldi Steam utili sono i ${dopo.nome.toLowerCase()}, ${conArt('dal', data(dopo.inizio))}${stima(dopo)}.` : '');
    } else {
      v.motivo += ` ${frase}.`;
    }
    return;
  }
  if (s?.sconto > 0 && fra <= 180) {
    const vero = Math.round((1 - s.prezzo / r.da) * 100);
    if (vero <= s.sconto - 5) {
      v.motivo += vero <= 0
        ? ` Attenzione: lo sconto del ${s.sconto}% ${dove} parte dal prezzo alzato ${conArt('il', data(r.data))}: ${eur(s.prezzo)} è ${s.prezzo > r.da + 0.005 ? 'più di quanto' : 'quanto'} costava prima (${eur(r.da)}).`
        : ` Lo sconto del ${s.sconto}% ${dove} parte dal prezzo alzato ${conArt('il', data(r.data))}: rispetto a prima (${eur(r.da)}) risparmi il ${vero}%.`;
    }
    return;
  }
  if (fra < 60) v.motivo += ` Il prezzo pieno ${dove} è salito ${conArt('il', data(r.data))} da ${eur(r.da)} a ${eur(r.a)}.`;
}

// Abbonamenti (Game Pass, EA Play…) e bundle, da IsThereAnyDeal. qui = prezzo migliore di oggi.
function abbonamentiEBundle(v, g, qui) {
  const ab = g.abbonamenti;
  if (ab?.length) {
    const nomi = [...new Map(ab.map((x) => [x.nome, x])).values()]
      .map((x) => (x.esce ? `${x.nome} (fino ${conArt('al', data(x.esce))})` : x.nome));
    v.motivo += ` È incluso in ${nomi.reduce((t, x, i) => (i ? `${t} ${/^[eE]/.test(x) ? 'ed' : 'e'} ${x}` : x), '')}: se ce l'hai, puoi giocarlo senza comprarlo.`;
  }
  const b = g.bundle;
  if (!b || qui == null) return;
  const a = b.attivo;
  if (a && a.prezzo < qui - 0.5) {
    const altri = a.giochi > 1 ? ` con altri ${a.giochi - 1} giochi` : '';
    v.motivo += ` Adesso è nel bundle «${a.titolo}»${a.negozio ? ` di ${a.negozio}` : ''} a ${eur(a.prezzo)}${altri}${a.fine ? `, fino ${conArt('al', data(a.fine))}` : ''}.`;
    if (v.azione !== 'compra') { v.azione = 'valuta'; v.breve = `In bundle a ${eur(a.prezzo)}`; }
    return;
  }
  const m = b.minimo;
  if (m && v.azione !== 'compra' && m.prezzo < qui - 0.5) {
    const quanti = b.passati > 1 ? `${b.passati} bundle` : 'un bundle';
    v.motivo += ` È già stato in ${quanti}: il più economico a ${eur(m.prezzo)}${m.inizio ? ` (${fmtMese.format(new Date(m.inizio))})` : ''}.`;
  }
}
