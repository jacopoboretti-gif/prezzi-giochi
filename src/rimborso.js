// Guardiano del rimborso: dopo l'acquisto il gioco resta sorvegliato.
//
// Steam (regola ufficiale, store.steampowered.com/steam_refunds): rimborso se chiesto entro 14 giorni
// dall'acquisto e con meno di 2 ore di gioco. Valve dice esplicitamente che chiedere il rimborso di un
// gioco comprato poco prima dei saldi e ricomprarlo scontato non è un abuso.
// Altri negozi PC: le regole cambiano da negozio a negozio, quindi si avvisa del calo e basta.
// Xbox: Microsoft chiede di farlo di norma entro 14 giorni e senza un tempo di gioco «significativo», senza dire
// quante ore, e decide caso per caso (support.microsoft.com, regole di reso del Microsoft Store).
// Nintendo eShop: niente da sorvegliare, l'acquisto digitale di norma non si rimborsa.

export const GIORNI_STEAM = 14;
export const CALO_MINIMO = 1;   // € di differenza perché valga la pena chiedere il rimborso

const fmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const eur = (x) => x.toFixed(2).replace('.', ',') + ' €';
const giornoRoma = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(t));
const giorniTra = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const piuGiorni = (d, n) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * c: { il, prezzo, dove } dell'acquisto; prezzoOra: prezzo attuale nello stesso negozio (€) o null.
 * Restituisce lo stato della sorveglianza, pronto per la pagina e per gli avvisi.
 */
export function guardia(c, prezzoOra, adesso = Date.now()) {
  if (!c?.il) return null;
  const oggi = giornoRoma(adesso);
  const passati = giorniTra(c.il, oggi);
  const calo = prezzoOra != null && c.prezzo != null ? Math.round((c.prezzo - prezzoOra) * 100) / 100 : null;
  const base = { comprato_il: c.il, prezzo_pagato: c.prezzo, dove: c.dove, prezzo_ora: prezzoOra, calo };

  if (c.dove === 'eshop') {
    return { ...base, attiva: false, rimborso: false,
      breve: 'Comprato', motivo: `Comprato il ${fmt.format(new Date(c.il))} a ${eur(c.prezzo)}. L'eShop di norma non rimborsa gli acquisti digitali: qui non c'è niente da sorvegliare.` };
  }
  if (c.dove === 'steam') {
    const fine = piuGiorni(c.il, GIORNI_STEAM);
    const restano = GIORNI_STEAM - passati;
    if (restano < 0) {
      return { ...base, attiva: false, rimborso: false, fine,
        breve: 'Comprato', motivo: `Comprato il ${fmt.format(new Date(c.il))} a ${eur(c.prezzo)}. La finestra di rimborso di Steam è chiusa dal ${fmt.format(new Date(fine))}.` };
    }
    const quando = restano === 0 ? 'oggi è l\'ultimo giorno' : restano === 1 ? 'hai tempo fino a domani' : `hai ancora ${restano} giorni, fino al ${fmt.format(new Date(fine))}`;
    if (calo != null && calo >= CALO_MINIMO) {
      return { ...base, attiva: true, rimborso: true, fine, restano,
        breve: `Sceso di ${eur(calo)}`,
        motivo: `L'hai pagato ${eur(c.prezzo)}, ora su Steam costa ${eur(prezzoOra)}: ${quando}. Se ci hai giocato meno di 2 ore, chiedi il rimborso su Steam e ricompralo scontato. Valve lo permette.` };
    }
    return { ...base, attiva: true, rimborso: false, fine, restano,
      breve: 'Ti tengo d\'occhio',
      motivo: `Comprato a ${eur(c.prezzo)}. Se su Steam scende entro il ${fmt.format(new Date(fine))} ti avviso: con meno di 2 ore di gioco puoi chiedere il rimborso e ricomprarlo.` };
  }
  if (c.dove === 'xbox') {
    const fine = piuGiorni(c.il, GIORNI_STEAM), restano = GIORNI_STEAM - passati;
    const sceso = restano >= 0 && calo != null && calo >= CALO_MINIMO;
    const inizio = `Comprato il ${fmt.format(new Date(c.il))} a ${eur(c.prezzo)}.`;
    return { ...base, attiva: restano >= 0, rimborso: sceso, fine, restano,
      breve: sceso ? `Sceso di ${eur(calo)}` : restano >= 0 ? 'Ti tengo d\'occhio' : 'Comprato',
      motivo: sceso ? `L'hai pagato ${eur(c.prezzo)}, ora sull'Xbox Store costa ${eur(prezzoOra)}. Se ci hai giocato poco puoi chiedere il rimborso a Microsoft fino al ${fmt.format(new Date(fine))} e ricomprarlo: decide caso per caso, aspetta il sì prima di ricomprare.`
        : restano >= 0 ? `${inizio} Se sull'Xbox Store scende entro il ${fmt.format(new Date(fine))} ti avviso: se ci hai giocato poco puoi chiedere il rimborso a Microsoft.`
          : `${inizio} I 14 giorni in cui di norma si chiede il rimborso a Microsoft sono passati.` };
  }
  // Altro negozio PC: regole diverse per ognuno, si segnala il calo su Steam come riferimento.
  const fine = piuGiorni(c.il, GIORNI_STEAM);
  const restano = GIORNI_STEAM - passati;
  if (restano >= 0 && calo != null && calo >= CALO_MINIMO) {
    return { ...base, attiva: true, rimborso: true, fine, restano,
      breve: `Sceso di ${eur(calo)}`,
      motivo: `L'hai pagato ${eur(c.prezzo)}, ora su Steam costa ${eur(prezzoOra)}. Controlla se il negozio dove l'hai comprato permette il rimborso.` };
  }
  return { ...base, attiva: restano >= 0, rimborso: false, fine, restano,
    breve: 'Comprato',
    motivo: `Comprato il ${fmt.format(new Date(c.il))} a ${eur(c.prezzo)}${restano >= 0 ? `. Fino al ${fmt.format(new Date(fine))} ti dico se su Steam scende.` : '.'}` };
}

/** Riga dell'avviso Telegram per un calo dopo l'acquisto. */
export function rigaAvvisoRimborso(titolo, gd) {
  const quando = gd.restano === 0 ? 'oggi è l\'ultimo giorno' : gd.restano === 1 ? 'hai tempo fino a domani' : `hai ancora ${gd.restano} giorni`;
  if (gd.dove === 'steam') {
    return `💸 ${titolo}: ora costa ${eur(gd.prezzo_ora)}, l'hai pagato ${eur(gd.prezzo_pagato)} (${eur(gd.calo)} in meno). ${quando[0].toUpperCase() + quando.slice(1)}: se ci hai giocato meno di 2 ore chiedi il rimborso su Steam e ricompralo.`;
  }
  if (gd.dove === 'xbox') {
    return `💸 ${titolo}: sull'Xbox Store ora costa ${eur(gd.prezzo_ora)}, l'hai pagato ${eur(gd.prezzo_pagato)}. ${quando[0].toUpperCase() + quando.slice(1)}: se ci hai giocato poco chiedi il rimborso a Microsoft (decide caso per caso).`;
  }
  return `💸 ${titolo}: su Steam ora costa ${eur(gd.prezzo_ora)}, tu l'hai pagato ${eur(gd.prezzo_pagato)}. Controlla se il negozio dove l'hai comprato rimborsa.`;
}
