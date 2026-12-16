// Saldi stagionali di Steam: date ufficiali pubblicate da Valve (Steamworks, "Upcoming events").
// Iniziano e finiscono alle 10:00 ora del Pacifico (19:00 in Italia, 18:00 con l'ora legale USA).
// Da aggiornare quando Valve pubblica il calendario del secondo semestre 2027 (di solito a gennaio).
// "stimato: true" = date non ancora annunciate, ricavate dagli anni precedenti: la pagina lo dice.
export const SALDI_STEAM = [
  { nome: 'Saldi invernali', stagione: 'inverno', inizio: '2026-12-17T18:00:00Z', fine: '2027-01-04T18:00:00Z' },
  { nome: 'Saldi di primavera', stagione: 'primavera', inizio: '2027-03-18T17:00:00Z', fine: '2027-03-25T17:00:00Z' },
  { nome: 'Saldi estivi', stagione: 'estate', inizio: '2027-06-24T17:00:00Z', fine: '2027-07-08T17:00:00Z' },
  { nome: 'Saldi autunnali', stagione: 'autunno', inizio: '2027-09-30T17:00:00Z', fine: '2027-10-07T17:00:00Z', stimato: true },
  { nome: 'Saldi invernali', stagione: 'inverno', inizio: '2027-12-16T18:00:00Z', fine: '2028-01-03T18:00:00Z', stimato: true },
];

/** Saldo in corso adesso (o null) e il prossimo saldo che non è ancora iniziato. */
export function saldiSteam(adesso = Date.now()) {
  const inCorso = SALDI_STEAM.find((s) => Date.parse(s.inizio) <= adesso && adesso < Date.parse(s.fine)) || null;
  const prossimo = SALDI_STEAM.find((s) => Date.parse(s.inizio) > adesso) || null;
  // Giorni di calendario in Italia: "domani" è domani anche se mancano 30 ore.
  const giorno = (t) => Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(t)));
  const giorni = (iso) => Math.round((giorno(Date.parse(iso)) - giorno(adesso)) / 86_400_000);
  return {
    in_corso: inCorso && { ...inCorso, giorni_alla_fine: giorni(inCorso.fine) },
    prossimo: prossimo && { ...prossimo, tra_giorni: giorni(prossimo.inizio) },
  };
}
