// Prezzi giochi — logica della pagina. Niente librerie: DOM, fetch, SVG.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const usdFmt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollari = (x) => '$ ' + usdFmt.format(x);
const dataBreve = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const oraBreve = (iso) => new Date(iso + (iso.length === 16 ? 'Z' : '')).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ORDINE_STATO = { minimo: 0, visto: 1, vicino: 2, sconto: 3, pieno: 4, attesa: 5 };
const ORDINE_AZIONE = { gratis: -2, rimborso: -1, compra: 0, valuta: 1, aspetta: 2, comprato: 8 };
const NOMI_AZIONE = { gratis: 'Gratis', compra: 'Compra', aspetta: 'Aspetta', valuta: 'Valuta tu', rimborso: 'Rimborso', comprato: 'Comprato' };
const PREFS_PRESI = 'prezzi-giochi:nascondi-presi';
const ULTIMI = 'prezzi-giochi:ultimi-dati';   // ultimo stato visto, per aprire l'app senza rete
let senzaRete = false;
const oggiRoma = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const dataLunga = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', timeZone: 'Europe/Rome' });
const NOMI_STATO = { minimo: 'Minimo storico', visto: 'Minimo visto', vicino: 'Vicino al minimo', sconto: 'In offerta', pieno: 'Prezzo pieno', attesa: 'In attesa' };
const CHIAVE = 'prezzi-giochi:link';

// Nomi per piattaforma: etichetta corta e negozio.
const NEGOZI = { steam: 'Steam', switch: 'eShop', xbox: 'Xbox Store' };
const SUL = { steam: 'su Steam', switch: "sull'eShop", xbox: "sull'Xbox Store" };
function nomePiattaforma(g) {
  if (g.piattaforma === 'switch') return g.sistema === 'Nintendo Switch 2' ? 'Switch 2' : 'Switch';
  if (g.piattaforma === 'xbox') return g.sistema === 'Xbox Series X|S' ? 'Xbox Series' : 'Xbox';
  return 'PC';
}

let dati = { giochi: [] };
let filtro = 'tutti';

// ── LINK PERSONALE ───────────────────────────────────────────
// Il token arriva nel frammento (#…): non finisce nei log del server né nei referrer.
// Lo si conserva nel dispositivo e si toglie dalla barra degli indirizzi.
function token() {
  const h = location.hash.slice(1);
  if (/^[A-Za-z0-9_-]{30,80}$/.test(h)) {
    localStorage.setItem(CHIAVE, h);
    history.replaceState(null, '', location.pathname);
  }
  return localStorage.getItem(CHIAVE);
}

// ── API ──────────────────────────────────────────────────────
async function api(percorso, opzioni = {}) {
  const headers = { Authorization: 'Bearer ' + token() };
  if (opzioni.body) headers['Content-Type'] = 'application/json';
  const r = await fetch(percorso, { ...opzioni, headers });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { mostraSenzaLink(); throw new Error(j.errore || 'Link non valido'); }
  if (!r.ok) throw new Error(j.errore || 'Qualcosa non ha funzionato');
  return j;
}

function el(tag, attr = {}, ...figli) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  for (const f of figli) if (f != null) n.append(f);
  return n;
}

// ── VISTE: Lista, Aggiungi, Scopri, Amici, Impostazioni ──────
// Una pagina sola, una vista per volta: la barra in basso passa dall'una all'altra.
const VISTE = ['lista', 'aggiungi', 'scopri', 'amici', 'impostazioni'];
const vistaDi = (id) => (id && document.getElementById(id)?.closest('[data-vista]')?.dataset.vista) || null;

function apriVista(vista, { cima = true } = {}) {
  if (!VISTE.includes(vista)) vista = 'lista';
  document.documentElement.dataset.vista = vista;
  for (const n of $$('main [data-vista]')) n.classList.toggle('fuori-vista', n.dataset.vista !== vista);
  for (const b of $$('[data-vai]')) {
    if (b.dataset.vai === vista) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (cima) window.scrollTo({ top: 0, behavior: 'instant' });
}

function mostraViste() {
  document.documentElement.classList.add('con-viste');
  $('#barra').hidden = false;
  for (const n of $$('.nav__icona[data-vai], .sotto-viste')) n.hidden = false;
  $('#riepilogo').hidden = false;
  apriVista(vistaDi(location.hash.slice(1)) || 'lista', { cima: false });
}

// Un link a una parte di un'altra vista apre prima quella vista.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  const id = a?.getAttribute('href').slice(1);
  const vista = vistaDi(id);
  if (!vista || !document.documentElement.classList.contains('con-viste')) return;
  e.preventDefault();
  if (vista !== document.documentElement.dataset.vista) apriVista(vista, { cima: false });
  document.getElementById(id).scrollIntoView();
});

function mostraSenzaLink() {
  $('#senza-link').hidden = false;
  $('#area-lista').hidden = true;
  $('#impostazioni').hidden = true;
  $('#aggiorna').hidden = true;
  $('#contatori').hidden = true;
  $('#riepilogo').hidden = true;
  $('#barra').hidden = true;
  for (const n of $$('.nav__icona[data-vai], .sotto-viste')) n.hidden = true;
  document.documentElement.classList.remove('con-viste');
  for (const n of $$('.fuori-vista')) n.classList.remove('fuori-vista');
  $('#ultimo-giro').textContent = 'Serve il link personale della lista';
}

// ── RIEPILOGO IN CIMA ────────────────────────────────────────
function riepilogo() {
  const g = dati.giochi;
  const daComprare = g.filter((x) => !x.comprato);
  $('#n-seguiti').textContent = g.length;
  $('#n-compra').textContent = daComprare.filter((x) => x.verdetto?.azione === 'compra').length;
  $('#n-sconto').textContent = daComprare.filter((x) => x.stato !== 'pieno' && x.stato !== 'attesa').length;
  const risparmio = daComprare.reduce((s, x) => s + (x.negozio ? x.negozio.pieno - x.negozio.prezzo : 0), 0);

  // Guardiano del rimborso: giochi comprati che sono scesi di prezzo
  const rimb = g.filter((x) => x.comprato?.rimborso);
  $('#banner-rimborso').hidden = !rimb.length;
  if (rimb.length) {
    const tot = rimb.reduce((s, x) => s + x.comprato.calo, 0);
    $('#banner-rimborso-testo').textContent = rimb.length === 1
      ? `💸 ${rimb[0].titolo} è sceso di ${eur.format(rimb[0].comprato.calo)} da quando l'hai comprato: puoi ancora chiedere il rimborso e ricomprarlo.`
      : `💸 ${rimb.length} giochi che hai comprato sono scesi di prezzo (${eur.format(tot)} in tutto): puoi ancora chiedere il rimborso e ricomprarli.`;
  }
  $('#n-risparmio').textContent = eur.format(risparmio);

  // Riepilogo corto, in cima alla lista
  const nCompra = daComprare.filter((x) => x.verdetto?.azione === 'compra').length;
  const nSconto = daComprare.filter((x) => x.stato !== 'pieno' && x.stato !== 'attesa').length;
  const chiavi = daComprare.reduce((s, x) => s + risparmioChiave(x), 0);
  $('#r-numero').textContent = nCompra || '0';
  $('#riepilogo').classList.toggle('is-zero', !nCompra);
  $('#r-sotto').textContent = !g.length ? 'La lista è vuota: aggiungi un gioco dalla sezione Aggiungi, qui sotto.'
    : `${g.length === 1 ? '1 gioco seguito' : `${g.length} giochi seguiti`}${nSconto ? `, ${nSconto} in offerta` : ''}${risparmio > 0.005 ? `: sconti per ${eur.format(risparmio)} in tutto` : ''}.${chiavi > 0.005 ? ` 🔑 Con le chiavi altri ${eur.format(chiavi)} in meno.` : ''}`;

  if (dati.lista?.nome) $('#saluto').textContent = `I giochi di ${dati.lista.nome},`;
  const st = $('#ultimo-giro');
  if (dati.ultimo_giro) {
    const ore = (Date.now() - new Date(dati.ultimo_giro + 'Z')) / 36e5;
    st.textContent = `Ultimo controllo ${oraBreve(dati.ultimo_giro)} — il prossimo da solo alle 9:00 o alle 19:30`;
    st.classList.toggle('is-vecchio', ore > 14);
  } else {
    st.textContent = 'Primo controllo automatico alle 9:00 o alle 19:30';
  }
  $('#riga-avvisi').hidden = !dati.lista?.telegram;

  // Banner dei saldi Steam (date ufficiali Valve)
  const b = $('#banner-saldi'), sd = dati.saldi || {};
  if (sd.in_corso) {
    b.textContent = `${sd.in_corso.nome} di Steam in corso: finiscono il ${dataLunga(sd.in_corso.fine)}.`;
    b.classList.add('is-attivo');
  } else if (sd.prossimo) {
    const t = sd.prossimo.tra_giorni;
    b.textContent = `${sd.prossimo.nome} di Steam ${t <= 0 ? 'da stasera' : t === 1 ? 'da domani' : `tra ${t} giorni, dal ${dataLunga(sd.prossimo.inizio)}`}${sd.prossimo.stimato ? ' (data stimata)' : ''}.`;
    b.classList.toggle('is-attivo', t <= 7);
  }
  b.hidden = !b.textContent;
  $('#avvisi').checked = !!dati.lista?.avvisi;
  $('#keyshop').checked = !!dati.lista?.keyshop;
}

// ── CARD ─────────────────────────────────────────────────────
function grafico(storico, dove) {
  const punti = storico.filter((p) => p.eur != null);
  const fig = el('figure', { class: 'andamento' });
  if (punti.length < 2) {
    fig.append(el('figcaption', { text: punti.length ? `Storico ${dove} in costruzione: dal ${dataBreve(punti[0].d)}` : `Storico ${dove} in costruzione` }));
    return fig;
  }
  const W = 300, H = 48, P = 3;
  const v = punti.map((p) => p.eur);
  const min = Math.min(...v), max = Math.max(...v);
  const x = (i) => (i / (punti.length - 1)) * W;
  const y = (e) => (max === min ? H / 2 : P + (1 - (e - min) / (max - min)) * (H - 2 * P));
  let d = `M0 ${y(v[0])}`;   // a gradini: il prezzo resta quello fino al controllo dopo
  for (let i = 1; i < v.length; i++) d += ` H${x(i)} V${y(v[i])}`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const id = 'sf' + Math.random().toString(36).slice(2, 8);
  const defs = document.createElementNS(ns, 'defs');
  const lg = document.createElementNS(ns, 'linearGradient');
  Object.entries({ id, x1: 0, y1: 0, x2: 0, y2: 1 }).forEach(([k, val]) => lg.setAttribute(k, val));
  [[0, '.28'], [1, '0']].forEach(([o, op]) => {
    const s = document.createElementNS(ns, 'stop');
    s.setAttribute('offset', o); s.setAttribute('stop-color', '#3ee07f'); s.setAttribute('stop-opacity', op);
    lg.append(s);
  });
  defs.append(lg);
  const area = document.createElementNS(ns, 'path');
  area.setAttribute('d', `${d} V${H} H0 Z`);
  area.setAttribute('fill', `url(#${id})`);
  const linea = document.createElementNS(ns, 'path');
  linea.setAttribute('d', d);
  linea.setAttribute('class', 'linea');
  svg.append(defs, area, linea);
  fig.append(svg, el('figcaption', { text: `${dove} dal ${dataBreve(punti[0].d)}: tra ${eur.format(min)} e ${eur.format(max)}` }));
  return fig;
}

function card(g) {
  const n = $('#t-gioco').content.firstElementChild.cloneNode(true);
  const sw = g.piattaforma === 'switch', xb = g.piattaforma === 'xbox', pcSteam = g.piattaforma === 'steam';
  const dove = NEGOZI[g.piattaforma];
  n.dataset.stato = g.stato;
  n.dataset.piattaforma = g.piattaforma;

  const img = $('.gioco__img', n);
  if (g.immagine) img.src = g.immagine; else img.remove();
  img.addEventListener('error', () => img.remove(), { once: true });
  const st = $('.gioco__stato', n);
  st.textContent = NOMI_STATO[g.stato] || g.stato;
  st.classList.add('stato--' + g.stato);
  $('.gioco__sistema', n).textContent = nomePiattaforma(g);
  const link = $('.gioco__link', n);
  if (g.link) link.href = g.link; else link.removeAttribute('href');
  link.textContent = g.titolo;

  // Etichette: multigiocatore e amici che vogliono lo stesso gioco
  const chips = $('.gioco__chips', n);
  if (g.voto != null) {
    const pc = pcSteam ? '' : ' (PC)';
    chips.append(el('li', { class: 'chip chip--voto', title: `Metascore di Metacritic${pc ? ' della versione PC con lo stesso titolo' : ''}`, text: `Metacritic ${g.voto}${pc}` }));
  }
  const lingua = {
    audio: ['Audio in italiano', 'Steam: italiano con supporto audio completo, come lo dichiara lo sviluppatore'],
    testi: ['Testi in italiano', 'Steam: interfaccia e sottotitoli in italiano, audio in altre lingue'],
    si: ['In italiano', xb ? "Xbox: l'italiano è fra le lingue del gioco (non dice se testi o audio)" : "Nintendo: l'italiano è fra le lingue del gioco (non dice se testi o audio)"],
    no: ['Niente italiano', sw ? "Nintendo: l'italiano non è fra le lingue del gioco" : "Steam: l'italiano non è fra le lingue del gioco"],
  }[g.lingua];
  if (lingua) chips.append(el('li', { class: 'chip ' + (g.lingua === 'no' ? 'chip--spento' : 'chip--lingua'), title: lingua[1], text: lingua[0] }));
  if (g.gruppo?.multi) chips.append(el('li', { class: 'chip' + (g.gruppo.coop ? ' chip--coop' : ''), text: g.gruppo.etichetta }));
  for (const a of new Set((g.abbonamenti || []).map((x) => x.nome))) {
    chips.append(el('li', { class: 'chip chip--abbonamento', title: `Incluso in questo abbonamento (fonte: ${xb ? 'catalogo Game Pass' : 'IsThereAnyDeal'})`, text: `In ${a}` }));
  }
  if (g.bundle?.attivo && /^https:\/\//.test(g.bundle.attivo.link || '')) {
    const b = g.bundle.attivo;
    chips.append(el('li', { class: 'chip chip--gratis' },
      el('a', { href: b.link, target: '_blank', rel: 'noopener', title: `${b.titolo}${b.negozio ? ' · ' + b.negozio : ''} (pagina su IsThereAnyDeal)`, text: `📦 In bundle a ${eur.format(b.prezzo)}` })));
  }
  if (g.rialzo && Date.now() - Date.parse(g.rialzo.data) < 60 * 86_400_000) {
    chips.append(el('li', { class: 'chip chip--rialzo', title: `Prezzo pieno ${SUL[g.piattaforma]} da ${eur.format(g.rialzo.da)} a ${eur.format(g.rialzo.a)}`, text: `📈 Prezzo alzato il ${dataBreve(g.rialzo.data)}` }));
  }
  if (g.amici?.length) chips.append(el('li', { class: 'chip chip--amici', text: `👥 anche ${g.amici.join(', ')}` }));
  if (g.amici_hanno?.length) chips.append(el('li', { class: 'chip chip--ha', text: `✓ ce l'ha ${g.amici_hanno.join(', ')}` }));
  if (g.regalo) {
    chips.prepend(el('li', { class: 'chip chip--gratis' },
      el('a', { href: g.regalo.link, target: '_blank', rel: 'noopener', text: `🎁 Gratis su ${g.regalo.negozio}${g.regalo.fine ? ' fino al ' + dataLunga(g.regalo.fine) : ''}${g.regalo.preso ? ' · preso' : ''}` })));
  }

  // Priorità per il piano acquisti
  const pri = $('.priorita', n);
  pri.setAttribute('aria-pressed', String(!!g.priorita));
  pri.setAttribute('aria-label', `${g.priorita ? 'Togli la priorità a' : 'Dai la priorità a'} ${g.titolo}`);
  pri.title = g.priorita ? 'Priorità: nel piano viene prima' : 'Dai la priorità nel piano acquisti';
  pri.addEventListener('click', async () => {
    try {
      dati = await api(`/api/giochi/${g.id}`, { method: 'PATCH', body: JSON.stringify({ priorita: !g.priorita }) });
      avviso(g.priorita ? `${g.titolo}: priorità tolta` : `${g.titolo}: priorità nel piano acquisti`);
      disegna();
    } catch (err) { avviso(err.message, true); }
  });
  if (g.comprato) n.classList.add('is-comprato');
  if (!chips.children.length) chips.remove();

  // Verdetto: compra o aspetta, con il motivo
  const v = g.verdetto;
  const vd = $('.verdetto', n);
  if (v) {
    vd.dataset.azione = v.azione;
    $('.verdetto__azione', vd).textContent = NOMI_AZIONE[v.azione] || v.azione;
    $('.verdetto__breve', vd).textContent = v.breve;
    $('.verdetto__motivo', vd).textContent = v.motivo;
  } else vd.remove();

  // Prezzo nel negozio italiano (Steam o eShop), in euro
  const pr = $('.prezzo', n);
  const ng = g.negozio;
  if (ng) {
    pr.textContent = eur.format(ng.prezzo);
    if (ng.sconto > 0) {
      $('.prezzo__pieno', n).textContent = eur.format(ng.pieno);
      $('.prezzo__sconto', n).textContent = `-${ng.sconto}%`;
    }
    // Xbox: se il catalogo non risponde da più di un giorno, si dice di quando è il prezzo.
    const fermo = xb && g.aggiornato && Date.now() - Date.parse(g.aggiornato + 'Z') > 26 * 36e5;
    $('.gioco__fonte', n).textContent = [`su ${dove} Italia`, ng.fine ? `sconto fino al ${dataBreve(ng.fine)}` : '', fermo ? `prezzo del ${dataBreve(g.aggiornato + 'Z')}` : ''].filter(Boolean).join(' · ');
  } else {
    pr.textContent = g.stato === 'attesa' ? 'Prezzi in arrivo…' : `Non in vendita su ${dove} o gratis`;
    pr.classList.add('prezzo--assente');
    $('.gioco__fonte', n).remove();
  }

  // PC: offerte fra i negozi ufficiali (IsThereAnyDeal in euro, o CheapShark in dollari)
  const cs = g.cheapshark || {};
  const b = cs.migliore, atl = cs.minimo;
  const usd = cs.valuta === 'EUR' ? (x) => eur.format(x) : dollari;
  const off = $('.offerta', n);
  if (b) {
    off.href = b.link;
    $('.offerta__prezzo', off).textContent = usd(b.prezzo);
    $('.offerta__negozio', off).textContent = 'su ' + b.negozio;
    if (b.sconto > 0) $('.offerta__sconto', off).textContent = `-${b.sconto}%`;
    off.setAttribute('aria-label', `Migliore offerta: ${usd(b.prezzo)} su ${b.negozio}${b.sconto > 0 ? ', sconto ' + b.sconto + '%' : ''} (si apre il negozio)`);
  } else {
    off.replaceWith(!pcSteam || g.cheapshark ? '' : el('p', { class: 'nota', text: 'Offerte degli altri negozi e minimo storico: in arrivo col prossimo controllo (9:00 o 19:30).' }));
  }

  if (atl) {
    $('.riga--atl dd', n).append(usd(atl.prezzo), el('small', { text: [atl.negozio ? ` su ${atl.negozio}` : '', atl.data ? ` ${dataBreve(atl.data)}` : ''].join('') }));
  } else $('.riga--atl', n).remove();

  const mv = g.minimo_visto;
  $('.riga--visto dt', n).textContent = `Minimo visto su ${dove}`;
  $('.riga--visto dd', n).append(
    mv ? eur.format(mv.prezzo) : '—',
    mv ? el('small', { text: ` dal ${dataBreve(mv.da)}` }) : null,
  );

  // Key shop (GG.deals): in primo piano, subito sotto il verdetto. Solo se la lista l'ha acceso.
  const ks = $('.chiavi', n);
  if (pcSteam && dati.lista?.keyshop && !g.comprato) {
    const k = g.keyshop, uff = ufficiale(g), meno = risparmioChiave(g);
    ks.classList.toggle('is-conviene', meno > 0);
    const vai = $('.chiavi__vai', ks);
    if (k && /^https:\/\/gg\.deals\//.test(k.link || '')) {
      $('.chiavi__etichetta', ks).textContent = meno > 0 ? '🔑 Prezzo più basso: con chiave' : '🔑 Con chiave';
      $('.chiavi__prezzo', ks).textContent = eur.format(k.prezzo);
      if (meno > 0) $('.chiavi__risparmio', ks).textContent = `risparmi ${eur.format(meno)}`;
      $('.chiavi__confronto', ks).textContent = !uff ? 'Nessun prezzo in euro nei negozi ufficiali.'
        : meno > 0 ? `Il miglior negozio ufficiale è ${uff.negozio}, a ${eur.format(uff.prezzo)}.`
          : `Non conviene: su ${uff.negozio} costa ${eur.format(uff.prezzo)}, da negozio ufficiale.`;
      $('.chiavi__nota', ks).textContent = [k.minimo ? `Minimo con chiave ${eur.format(k.minimo)}` : '', `prezzo GG.deals del ${oraBreve(k.preso)}`, 'controlla che la chiave valga in Italia'].filter(Boolean).join(' · ');
      vai.href = k.link;
      vai.setAttribute('aria-label', `Vedi chi vende la chiave di ${g.titolo} a ${eur.format(k.prezzo)} (si apre GG.deals)`);
    } else {
      $('.chiavi__etichetta', ks).textContent = '🔑 Con chiave';
      $('.chiavi__riga', ks).remove();
      $('.chiavi__confronto', ks).textContent = 'Nessun prezzo per ora: arriva col prossimo controllo, se qualche key shop lo vende.';
      $('.chiavi__nota', ks).remove();
      vai.remove();
    }
    const ig = $('.chiavi__cerca', ks);
    ig.href = `https://www.instant-gaming.com/it/ricerca/?q=${encodeURIComponent(g.titolo.replace(/[™®©]/g, '').trim()).replace(/%20/g, '+')}`;
    ig.setAttribute('aria-label', `Cerca ${g.titolo} su Instant Gaming (si apre in una nuova scheda)`);
  } else ks.remove();

  // Barra: quanto manca al minimo storico (stessa valuta)
  const dist = $('.distanza', n);
  if (b && atl && b.pieno > atl.prezzo) {
    const quota = Math.max(0, Math.min(1, (b.prezzo - atl.prezzo) / (b.pieno - atl.prezzo)));
    $('.distanza__riempi', dist).style.setProperty('--quota', Math.max(2, quota * 100) + '%');
    const manca = b.prezzo - atl.prezzo;
    $('.distanza__testo', dist).textContent = manca <= 0.01
      ? 'Offerta migliore = minimo storico'
      : `${usd(manca)} sopra il minimo storico (${Math.round((manca / atl.prezzo) * 100)}%)`;
  } else if (!pcSteam && ng && mv && ng.pieno > mv.prezzo) {
    const quota = Math.max(0, Math.min(1, (ng.prezzo - mv.prezzo) / (ng.pieno - mv.prezzo)));
    $('.distanza__riempi', dist).style.setProperty('--quota', Math.max(2, quota * 100) + '%');
    const manca = ng.prezzo - mv.prezzo;
    $('.distanza__testo', dist).textContent = manca <= 0.001
      ? 'Al prezzo più basso visto finora'
      : `${eur.format(manca)} sopra il minimo visto`;
  } else dist.remove();

  $('.andamento', n).replaceWith(grafico(g.storico || [], dove));

  // Lo stesso gioco sulle altre piattaforme: una riga per ognuna
  const modelloGem = $('.gemello', n);
  for (const gm of g.gemelli || []) {
    const gem = modelloGem.cloneNode(true);
    modelloGem.before(gem);
    const altro = nomePiattaforma(gm);
    const gl = $('.gemello__link', gem);
    if (gm.link) gl.href = gm.link; else gl.removeAttribute('href');
    $('.gemello__dove', gem).textContent = `Anche su ${altro}:`;
    const gp = gm.negozio;
    $('.gemello__prezzo', gem).textContent = gp ? eur.format(gp.prezzo) : 'prezzo non disponibile';
    if (gp?.sconto > 0) $('.gemello__sconto', gem).textContent = `-${gp.sconto}%`;
    gl.setAttribute('aria-label', `${gm.titolo} su ${altro}: ${gp ? eur.format(gp.prezzo) : 'prezzo non disponibile'} (si apre il negozio)`);
    if (gp && ng) {
      // Per il PC vale l'offerta migliore in euro (IsThereAnyDeal), non solo Steam
      const quiPrezzo = pcSteam && cs.valuta === 'EUR' && b ? Math.min(b.prezzo, ng.prezzo) : ng.prezzo;
      const diff = Math.round((quiPrezzo - gp.prezzo) * 100) / 100;
      const qui = nomePiattaforma(g);
      $('.gemello__confronto', gem).textContent = Math.abs(diff) < 0.5 ? 'Stesso prezzo'
        : diff > 0 ? `Conviene ${altro}: ${eur.format(diff)} in meno` : `Conviene ${qui}: ${eur.format(-diff)} in meno`;
      gem.dataset.conviene = diff >= 0.5 ? 'altro' : diff <= -0.5 ? 'qui' : 'pari';
    }
    const no = $('.gemello__no', gem);
    no.setAttribute('aria-label', `${gm.titolo} su ${altro} non è lo stesso gioco: nascondi`);
    no.addEventListener('click', async () => {
      try {
        dati = await api(`/api/giochi/${g.id}`, { method: 'PATCH', body: JSON.stringify({ [gm.posto === 2 ? 'gemello2_no' : 'gemello_no']: true }) });
        avviso(`Abbinamento nascosto per ${g.titolo}`);
        disegna();
      } catch (err) { avviso(err.message, true); }
    });
  }
  modelloGem.remove();

  // Switch: la copia fisica nei negozi spesso costa meno dell'eShop.
  // Solo link di ricerca ai comparatori (nessun prezzo copiato dai loro siti).
  const fis = $('.fisico', n);
  if (sw) {
    const q = `${g.titolo.replace(/[™®©]/g, '')} ${g.sistema === 'Nintendo Switch 2' ? 'switch 2' : 'switch'}`.replace(/\s+/g, ' ').trim();
    const dove = {
      trovaprezzi: `https://www.trovaprezzi.it/categoria.aspx?id=-1&libera=${encodeURIComponent(q).replace(/%20/g, '+')}`,
      idealo: `https://www.idealo.it/risultati.html?q=${encodeURIComponent(q).replace(/%20/g, '+')}`,
    };
    for (const l of fis.querySelectorAll('.fisico__link')) {
      l.href = dove[l.dataset.negozio];
      l.setAttribute('aria-label', `Cerca la copia fisica di ${g.titolo} su ${l.textContent} (si apre in una nuova scheda)`);
    }
  } else fis.remove();

  // Prezzo obiettivo
  const form = $('.obiettivo', n);
  const inp = $('input', form);
  inp.setAttribute('aria-label', `Prezzo obiettivo per ${g.titolo}, in euro`);
  if (g.obiettivo) { inp.value = g.obiettivo; form.classList.add('is-attivo'); }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      dati = await api(`/api/giochi/${g.id}`, { method: 'PATCH', body: JSON.stringify({ obiettivo: inp.value || null }) });
      avviso(inp.value ? `Obiettivo per ${g.titolo}: ${eur.format(+inp.value)}` : `Obiettivo tolto per ${g.titolo}`);
      disegna();
    } catch (err) { avviso(err.message, true); }
  });

  // Acquisto: guardiano del rimborso
  const acq = $('.acquisto', n), ann = $('.acquisto__annulla', n);
  if (g.comprato) {
    acq.remove();
    $('.obiettivo', n).remove();
    ann.hidden = false;
    ann.setAttribute('aria-label', `${g.titolo}: non l'ho comprato, torna nella lista dei desideri`);
    ann.addEventListener('click', async () => {
      try {
        dati = await api(`/api/giochi/${g.id}`, { method: 'PATCH', body: JSON.stringify({ comprato: null }) });
        avviso(`${g.titolo} torna tra i giochi da comprare`);
        disegna();
      } catch (err) { avviso(err.message, true); }
    });
  } else {
    ann.remove();
    $('summary', acq).setAttribute('aria-label', `L'ho comprato: ${g.titolo}`);
    const f = $('.acquisto__form', acq);
    f.prezzo.value = ng ? ng.prezzo.toFixed(2) : '';
    f.il.value = oggiRoma();
    f.il.max = oggiRoma();
    f.il.min = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    if (!pcSteam) $('.acquisto__dove', f).remove();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        dati = await api(`/api/giochi/${g.id}`, { method: 'PATCH', body: JSON.stringify({
          comprato: { prezzo: +f.prezzo.value, il: f.il.value, dove: sw ? 'eshop' : xb ? 'xbox' : f.dove.value },
        }) });
        avviso(sw ? `${g.titolo} segnato come comprato` : `${g.titolo} segnato come comprato: per 14 giorni ti avviso se ${xb ? "sull'Xbox Store" : 'su Steam'} scende`);
        disegna();
      } catch (err) { avviso(err.message, true); }
    });
  }

  // Togli: in fondo alla scheda, lontano dagli altri pulsanti, e con un secondo tocco di conferma
  const togli = $('.gioco__azioni .btn--togli', n);
  togli.classList.add('gioco__togli');
  togli.textContent = 'Togli dalla lista';
  $('.gioco__corpo', n).append(togli);
  let pronto = null;
  togli.addEventListener('click', async () => {
    if (!pronto) {
      togli.textContent = 'Tocca ancora per togliere';
      togli.classList.add('is-pronto');
      pronto = setTimeout(() => { pronto = null; togli.textContent = 'Togli dalla lista'; togli.classList.remove('is-pronto'); }, 4000);
      return;
    }
    clearTimeout(pronto);
    try {
      dati = await api(`/api/giochi/${g.id}`, { method: 'DELETE' });
      avviso(`${g.titolo} tolto dalla lista`);
      chiudiDettaglio();
      disegna();
      $('#titolo-lista').focus();
    } catch (err) { avviso(err.message, true); }
  });
  return n;
}

// ── RIGA CORTA DELLA LISTA: tocca per aprire il dettaglio ────
function prezzoMigliore(g) {
  const ng = g.negozio, cs = g.cheapshark || {}, b = cs.migliore;
  if (g.piattaforma !== 'steam') return ng ? { prezzo: eur.format(ng.prezzo), sconto: ng.sconto, negozio: null, fine: ng.fine } : null;
  if (b && cs.valuta === 'EUR' && (!ng || b.prezzo < ng.prezzo)) return { prezzo: eur.format(b.prezzo), sconto: b.sconto, negozio: b.negozio };
  if (ng) return { prezzo: eur.format(ng.prezzo), sconto: ng.sconto, negozio: 'Steam' };
  if (b) return { prezzo: dollari(b.prezzo), sconto: b.sconto, negozio: b.negozio };
  return null;
}

/** Miglior prezzo in euro fra i negozi ufficiali: { prezzo, negozio } o null. */
function ufficiale(g) {
  const ng = g.negozio, b = g.cheapshark?.valuta === 'EUR' ? g.cheapshark.migliore : null;
  if (b && (!ng || b.prezzo < ng.prezzo)) return { prezzo: b.prezzo, negozio: b.negozio };
  return ng ? { prezzo: ng.prezzo, negozio: NEGOZI[g.piattaforma] } : null;
}

/** Quanto si risparmia con la chiave rispetto al miglior negozio ufficiale (0 = non conviene). */
function risparmioChiave(g) {
  const u = ufficiale(g);
  if (!dati.lista?.keyshop || !g.keyshop || g.comprato || g.regalo || !u) return 0;
  return Math.max(0, Math.round((u.prezzo - g.keyshop.prezzo) * 100) / 100);
}

function rigaLista(g) {
  const sistema = nomePiattaforma(g);
  const pm = prezzoMigliore(g);
  const fine = pm?.fine ? ` fino al ${new Date(pm.fine).toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' })}` : '';
  const meta = [sistema, pm ? (pm.sconto > 0 ? `−${pm.sconto}%${fine}` : 'prezzo pieno') : null, pm?.negozio].filter(Boolean).join(' · ');
  const az = g.verdetto?.azione;
  const chiave = risparmioChiave(g) > 0 ? eur.format(g.keyshop.prezzo) : null;
  const b = el('button', { type: 'button', class: 'riga-gioco' + (g.comprato ? ' is-comprato' : ''), 'data-id': g.id },
    g.immagine ? el('img', { class: 'riga-gioco__img', src: g.immagine, alt: '', loading: 'lazy', decoding: 'async', width: '92', height: '43' })
      : el('span', { class: 'riga-gioco__img riga-gioco__img--vuota' }),
    el('span', { class: 'riga-gioco__testo' },
      el('span', { class: 'riga-gioco__titolo', text: (g.priorita ? '★ ' : '') + g.titolo }),
      el('span', { class: 'riga-gioco__meta', text: meta })),
    el('span', { class: 'riga-gioco__destra' },
      chiave ? el('span', { class: 'riga-gioco__prezzo riga-gioco__prezzo--chiave', text: `🔑 ${chiave}` }) : null,
      el('span', { class: 'riga-gioco__prezzo' + (chiave ? ' riga-gioco__prezzo--dopo' : ''), text: chiave ? `ufficiale ${pm.prezzo}` : pm ? pm.prezzo : '—' }),
      az ? el('span', { class: 'riga-gioco__verdetto', 'data-azione': az, text: NOMI_AZIONE[az] || az }) : null));
  b.setAttribute('aria-label', `${g.titolo}, ${sistema}, ${chiave ? `${chiave} con chiave, ` : ''}${pm ? pm.prezzo : 'prezzo non disponibile'}${az ? ', ' + (NOMI_AZIONE[az] || az) : ''}: apri il dettaglio`);
  b.addEventListener('click', () => apriDettaglio(g.id, b));
  return b;
}

// ── DETTAGLIO: la scheda intera del gioco, a tutto schermo ───
let aperto = null;       // id del gioco aperto
let daRiga = null;       // id della riga da cui si è aperto, per tornarci col focus

function apriDettaglio(id, origine) {
  const g = dati.giochi.find((x) => x.id === id);
  const d = $('#dettaglio');
  if (!g) return;
  aperto = id;
  daRiga = origine?.dataset.id ?? null;
  $('#dettaglio-corpo').replaceChildren(card(g));
  d.setAttribute('aria-label', g.titolo);
  if (!d.open) {
    d.showModal();
    // Il tasto «indietro» del telefono chiude il dettaglio invece di uscire dall'app
    if (!history.state?.dettaglio) history.pushState({ dettaglio: true }, '');
  }
  d.scrollTop = 0;
  $('#dettaglio-chiudi').focus();
}

function chiudiDettaglio() {
  if (history.state?.dettaglio) { history.back(); return; }   // il popstate chiude il dialogo
  chiudiDialogo();
}

function chiudiDialogo() {
  const d = $('#dettaglio');
  if (!d.open) return;
  d.close();
  aperto = null;
  $('#dettaglio-corpo').replaceChildren();
  if (daRiga != null) $(`.riga-gioco[data-id="${CSS.escape(String(daRiga))}"]`)?.focus();
  daRiga = null;
}

// Dopo una modifica nel dettaglio la lista si ridisegna: si rifà anche la scheda aperta
function aggiornaDettaglio() {
  if (aperto == null || !$('#dettaglio').open) return;
  const g = dati.giochi.find((x) => x.id === aperto);
  if (!g) { chiudiDettaglio(); return; }
  const d = $('#dettaglio'), su = d.scrollTop;
  $('#dettaglio-corpo').replaceChildren(card(g));
  d.scrollTop = su;
}

const sconto = (g) => Math.max(g.negozio?.sconto || 0, g.cheapshark?.migliore?.sconto || 0);

function ordina(a, b) {
  const m = $('#ordina').value;
  if (m === 'nome') return a.titolo.localeCompare(b.titolo, 'it');
  if (m === 'prezzo') { const p = (g) => (ufficiale(g)?.prezzo ?? 1e9) - risparmioChiave(g); return p(a) - p(b); }
  if (m === 'sconto') return sconto(b) - sconto(a);
  if (m === 'voto') return (b.voto ?? -1) - (a.voto ?? -1) || a.titolo.localeCompare(b.titolo, 'it');
  if (m === 'aggiunto') return (b.aggiunto || '').localeCompare(a.aggiunto || '');
  return (ORDINE_AZIONE[a.verdetto?.azione] ?? 9) - (ORDINE_AZIONE[b.verdetto?.azione] ?? 9)
    || (ORDINE_STATO[a.stato] ?? 9) - (ORDINE_STATO[b.stato] ?? 9) || sconto(b) - sconto(a);
}

function passaFiltro(g, f) {
  return f === 'tutti'
    || (f === 'compra' && g.verdetto?.azione === 'compra')
    || (f === 'comprati' && !!g.comprato)
    || (f === 'pc' && g.piattaforma === 'steam')
    || (f === 'switch' && g.piattaforma === 'switch')
    || (f === 'xbox' && g.piattaforma === 'xbox')
    || (f === 'italiano' && ['audio', 'testi', 'si'].includes(g.lingua))
    || (f === 'minimo' && ['minimo', 'visto', 'vicino'].includes(g.stato))
    || (f === 'sconto' && g.stato !== 'pieno' && g.stato !== 'attesa')
    || (f === 'pieno' && g.stato === 'pieno');
}

function disegna() {
  if (dati?.lista && !senzaRete) { try { localStorage.setItem(ULTIMI, JSON.stringify({ lista: token(), quando: Date.now(), dati })); } catch { /* pazienza */ } }
  riepilogo();
  const griglia = $('#griglia');
  const tutti = dati.giochi;
  const visibili = tutti.filter((g) => passaFiltro(g, filtro)).sort(ordina);
  // Quanti giochi per filtro, scritti sul filtro stesso
  for (const f of $$('.filtro')) {
    f.dataset.nome ??= f.textContent;
    const n = tutti.filter((g) => passaFiltro(g, f.dataset.filtro)).length;
    f.textContent = n ? `${f.dataset.nome} · ${n}` : f.dataset.nome;
  }
  griglia.replaceChildren(...visibili.map(rigaLista));
  aggiornaDettaglio();
  disegnaRegali();
  disegnaAmici();
  disegnaInviti();
  disegnaPiano();
  if (!tutti.length) {
    griglia.append(el('div', { class: 'vuoto' },
      el('strong', { text: 'La lista è vuota' }),
      'Tocca Aggiungi qui sotto, cerca un gioco per PC, Switch o Xbox e seguilo: da quel momento il prezzo si controlla due volte al giorno.'));
  } else if (!visibili.length) {
    griglia.append(el('div', { class: 'vuoto', text: 'Nessun gioco con questo filtro, per ora.' }));
  }
}

function avviso(testo, errore = false) {
  const p = $('#lista-esito');
  p.textContent = testo;
  p.classList.toggle('nota--errore', errore);
}

// ── RICERCA ──────────────────────────────────────────────────
const piattaformaScelta = () => $('input[name="piattaforma"]:checked').value;

async function cerca(e) {
  e?.preventDefault();
  const q = $('#cerca-q').value.trim();
  const esito = $('#cerca-esito');
  const lista = $('#risultati');
  if (q.length < 2) return;
  const p = piattaformaScelta();
  const nomeNegozio = { switch: 'Nintendo eShop', xbox: 'Xbox Store' }[p] || 'Steam';
  esito.classList.remove('nota--errore');
  esito.textContent = `Cerco su ${nomeNegozio}…`;
  try {
    const ris = await api(`/api/cerca?piattaforma=${p}&q=${encodeURIComponent(q)}`);
    const gia = new Set(dati.giochi.map((g) => g.piattaforma + ':' + g.codice));
    lista.replaceChildren(...ris.map((r) => {
      const seguito = gia.has(r.piattaforma + ':' + r.codice);
      const prezzo = r.prezzo == null ? 'gratis o senza prezzo'
        : r.pieno && r.prezzo < r.pieno ? `${eur.format(r.prezzo)} (invece di ${eur.format(r.pieno)})` : eur.format(r.prezzo);
      const btn = el('button', { type: 'button', class: 'btn btn--piccolo btn--ghost' });
      btn.textContent = seguito ? '✓ Nella lista' : '+ Segui';
      btn.disabled = seguito;
      btn.setAttribute('aria-label', seguito ? `${r.titolo} è già nella lista` : `Segui ${r.titolo}`);
      const li = el('li', { class: 'risultato' + (seguito ? ' is-gia' : '') },
        r.immagine ? el('img', { src: r.immagine, alt: '', loading: 'lazy', width: '116', height: '44' }) : el('span', { class: 'risultato__vuota' }),
        el('span', { class: 'risultato__nome', text: r.titolo },
          el('span', { class: 'risultato__prezzo', text: `${r.sistema} · ${prezzo}` })),
        btn);
      btn.addEventListener('click', () => segui(r, btn, li));
      return li;
    }));
    esito.textContent = ris.length ? `${ris.length} risultati su ${nomeNegozio}` : `Nessun gioco trovato su ${nomeNegozio} con questo titolo.`;
  } catch (err) {
    esito.textContent = err.message;
    esito.classList.add('nota--errore');
  }
}

async function segui(r, btn, li, esito = '#cerca-esito') {
  btn.disabled = true;
  btn.textContent = 'Aggiungo…';
  try {
    dati = await api('/api/giochi', { method: 'POST', body: JSON.stringify({ piattaforma: r.piattaforma, codice: r.codice }) });
    btn.textContent = '✓ Nella lista';
    li?.classList.add('is-gia');
    $(esito).textContent = `${r.titolo} aggiunto alla lista.`;
    disegna();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = '+ Segui';
    $(esito).textContent = err.message;
  }
}

// ── PIANO ACQUISTI ───────────────────────────────────────────
function rigaPiano(x) {
  const piatt = nomePiattaforma(x);
  const extra = [x.priorita ? '★ priorità' : null, x.amici?.length ? `👥 con ${x.amici.join(', ')}` : null, x.motivo].filter(Boolean).join(' · ');
  return el('li', { class: 'riga-amico riga-piano' },
    x.immagine ? el('img', { src: x.immagine, alt: '', loading: 'lazy', width: '92', height: '43' }) : el('span', { class: 'riga-amico__vuota' }),
    el('span', { class: 'riga-amico__nome', text: x.titolo },
      el('span', { class: 'riga-amico__info', text: `${piatt} · ${extra}` })),
    el('strong', { class: 'riga-piano__prezzo' + (x.stimato ? ' is-stima' : ''), text: (x.stimato ? '≈ ' : x.chiave ? '🔑 ' : '') + eur.format(x.prezzo) }));
}

function disegnaPiano() {
  const pn = dati.piano;
  const box = $('#piano-contenuto');
  const b = dati.lista?.budget;
  const inp = $('#budget-mese');
  if (document.activeElement !== inp) inp.value = b ?? '';
  $('#budget-togli').hidden = b == null;
  if (!pn) { box.replaceChildren(); return; }
  const parti = [];

  if (b != null) {
    const m = pn.mesi[pn.mese_corrente];
    const usato = (m?.speso || 0) + (m?.pianificato || 0);
    const quota = Math.min(1, usato / b);
    const barra = el('div', { class: 'budget-barra', role: 'img', 'aria-label': `Questo mese: ${eur.format(usato)} su ${eur.format(b)}` },
      el('span', { class: 'budget-barra__speso' }), el('span', { class: 'budget-barra__piano' }));
    barra.firstChild.style.width = `${Math.min(1, (m?.speso || 0) / b) * 100}%`;
    barra.lastChild.style.width = `${quota * 100}%`;
    parti.push(el('div', { class: 'budget-mese' },
      el('p', { text: `${m?.nome ? m.nome[0].toUpperCase() + m.nome.slice(1) : 'Questo mese'}: ${eur.format(m?.speso || 0)} già spesi + ${eur.format(m?.pianificato || 0)} nel piano, su ${eur.format(b)}.` }),
      barra));
  }
  if (pn.risparmio > 0) {
    parti.push(el('p', { class: 'piano__risparmio', text: `Seguendo il piano risparmi circa ${eur.format(pn.risparmio)} rispetto a comprare tutto oggi.` }));
  }
  for (const t of pn.tappe) {
    const mese = pn.mesi[t.mese];
    const conto = b != null && t.chiave !== 'adesso' ? ` · ${mese.nome}: ${eur.format(mese.pianificato)} su ${eur.format(b)}` : '';
    parti.push(el('article', { class: 'tappa' + (t.chiave === 'adesso' ? ' tappa--adesso' : '') },
      el('header', { class: 'tappa__testa' },
        el('h3', { class: 'tappa__titolo', text: t.titolo }),
        el('span', { class: 'tappa__quando', text: `${t.quando}${t.stimato ? ' (data stimata)' : ''}${conto}` }),
        el('strong', { class: 'tappa__totale', text: eur.format(t.totale) })),
      el('ul', { class: 'righe-amico' }, ...t.giochi.map(rigaPiano))));
  }
  if (pn.quando_scende.length) {
    parti.push(el('article', { class: 'tappa tappa--attesa' },
      el('header', { class: 'tappa__testa' },
        el('h3', { class: 'tappa__titolo', text: 'Console: quando scende' }),
        el('span', { class: 'tappa__quando', text: 'Nintendo e Xbox non annunciano i saldi: ti avviso io' })),
      el('ul', { class: 'righe-amico' }, ...pn.quando_scende.map(rigaPiano))));
  }
  if (pn.fuori.length) {
    parti.push(el('article', { class: 'tappa tappa--fuori' },
      el('header', { class: 'tappa__testa' },
        el('h3', { class: 'tappa__titolo', text: 'Fuori budget' }),
        el('span', { class: 'tappa__quando', text: 'alza il budget o dai la priorità a questi' })),
      el('ul', { class: 'righe-amico' }, ...pn.fuori.map(rigaPiano))));
  }
  if (!pn.tappe.length && !pn.quando_scende.length && !pn.fuori.length) {
    parti.push(el('div', { class: 'vuoto', text: 'Il piano si riempie quando ci sono giochi da comprare nella lista.' }));
  }
  box.replaceChildren(...parti);
}

// ── GIOCHI REGALATI ──────────────────────────────────────────
const valoreRegalo = (r) => (r.valore ? (r.valuta === 'EUR' ? eur.format(r.valore) : dollari(r.valore)) : null);

function quandoFinisce(r) {
  const alle = (iso) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  if (r.stato === 'prossimo') return r.inizio ? `gratis dal ${dataLunga(r.inizio)} alle ${alle(r.inizio)}` : 'in arrivo';
  if (!r.fine) return 'finché ci sono';
  const ore = (new Date(r.fine) - Date.now()) / 36e5;
  if (!r.fine.endsWith('Z')) return `fino al ${dataLunga(r.fine)}`;   // GamerPower: solo il giorno, senza fuso
  const oggi = oggiRoma(), giorno = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(r.fine));
  if (ore < 24 && giorno === oggi) return `scade oggi alle ${alle(r.fine)}`;
  if (ore < 48) return `scade ${giorno === oggi ? 'oggi' : 'domani'} alle ${alle(r.fine)}`;
  return `fino al ${dataLunga(r.fine)}`;
}

function cardRegalo(r) {
  const preso = el('button', { type: 'button', class: 'btn btn--ghost btn--piccolo regalo__preso', 'aria-pressed': String(!!r.preso),
    text: r.preso ? '✓ Preso' : 'L\'ho preso', 'aria-label': `${r.preso ? 'Togli il segno: non ho preso' : 'Segna come preso'} ${r.titolo}` });
  preso.addEventListener('click', async () => {
    preso.disabled = true;
    try {
      dati = await api('/api/regali/' + encodeURIComponent(r.id), { method: 'PATCH', body: JSON.stringify({ preso: !r.preso }) });
      disegna();
      $('#gratis-esito').textContent = r.preso ? `${r.titolo}: tolto il segno.` : `${r.titolo}: segnato come preso.`;
    } catch (err) { $('#gratis-esito').textContent = err.message; preso.disabled = false; }
  });
  const img = r.immagine ? el('img', { class: 'regalo__img', src: r.immagine, alt: '', loading: 'lazy', decoding: 'async', width: '460', height: '215' })
    : el('div', { class: 'regalo__img regalo__img--vuota', 'aria-hidden': 'true', text: '?' });
  if (r.immagine) img.addEventListener('error', () => img.replaceWith(el('div', { class: 'regalo__img regalo__img--vuota', 'aria-hidden': 'true', text: '🎁' })), { once: true });
  const etichette = el('ul', { class: 'gioco__chips' },
    r.in_lista ? el('li', { class: 'chip chip--gratis', text: '⭐ È nella tua lista' }) : null,
    r.nuovo && r.stato === 'ora' ? el('li', { class: 'chip', text: 'Nuovo' }) : null,
    r.piattaforma === 'switch' ? el('li', { class: 'chip', text: 'Switch' }) : null,
    r.nota ? el('li', { class: 'chip', text: r.nota }) : null);
  const titolo = r.link && r.stato === 'ora' ? el('a', { href: r.link, target: '_blank', rel: 'noopener', text: r.titolo }) : el('span', { text: r.titolo });
  const valore = valoreRegalo(r);
  return el('article', { class: 'regalo' + (r.preso ? ' is-preso' : '') + (r.in_lista ? ' is-tuo' : '') + (r.stato === 'prossimo' ? ' is-prossimo' : '') },
    img,
    el('div', { class: 'regalo__corpo' },
      el('h3', { class: 'regalo__titolo' }, titolo),
      el('p', { class: 'regalo__dove', text: `${r.negozio} · ${quandoFinisce(r)}` }),
      valore ? el('p', { class: 'regalo__valore', text: `di solito ${valore}` }) : null,
      etichette.childElementCount ? etichette : null,
      el('div', { class: 'regalo__azioni' },
        r.stato === 'ora' && r.link ? el('a', { class: 'btn btn--primary btn--piccolo', href: r.link, target: '_blank', rel: 'noopener', 'aria-label': `Prendi ${r.titolo} su ${r.negozio} (si apre il negozio)`, text: 'Prendilo' }) : null,
        r.stato === 'ora' ? preso : null)));
}

function disegnaRegali() {
  const box = $('#gratis-contenuto');
  const tutti = dati.regali || [];
  const nascondi = $('#nascondi-presi').checked;
  const ordina = (a, b) => (b.in_lista ? 1 : 0) - (a.in_lista ? 1 : 0) || (a.fonte === 'epic' ? 0 : 1) - (b.fonte === 'epic' ? 0 : 1) || (b.valore || 0) - (a.valore || 0);
  const ora = tutti.filter((r) => r.stato === 'ora' && !(nascondi && r.preso));
  const principali = ora.filter((r) => !r.minore || r.in_lista).sort(ordina);
  const minori = ora.filter((r) => r.minore && !r.in_lista).sort(ordina);
  const prossimi = tutti.filter((r) => r.stato === 'prossimo');
  const presi = tutti.filter((r) => r.preso).length;
  const parti = [];
  if (principali.length) parti.push(el('div', { class: 'regali' }, ...principali.map(cardRegalo)));
  if (prossimi.length) {
    parti.push(el('h3', { class: 'amico__sotto', text: 'In arrivo su Epic' }), el('div', { class: 'regali' }, ...prossimi.map(cardRegalo)));
  }
  if (minori.length) {
    parti.push(el('details', { class: 'regali__minori' },
      el('summary', { text: `Altri ${minori.length} regali dai negozi più piccoli (itch.io, IndieGala, Stove…)` }),
      el('div', { class: 'regali' }, ...minori.map(cardRegalo))));
  }
  if (!parti.length) {
    parti.push(el('div', { class: 'vuoto', text: tutti.length ? 'Hai già preso tutti i regali di adesso.' : 'In questo momento nessun negozio regala giochi interi, o le fonti non rispondono: ricontrollo più tardi.' }));
  }
  if (nascondi && presi) parti.push(el('p', { class: 'nota', text: `${presi} già ${presi === 1 ? 'preso nascosto' : 'presi nascosti'}.` }));
  box.replaceChildren(...parti);
}

// ── CLASSIFICA VOTO / PREZZO ─────────────────────────────────
// Arriva intera (uguale per tutti): cinque categorie, ognuna rifatta ogni 12 ore. L'ordine lo fa la pagina.
const SUFFICIENZA = 60;
const POSTI = 20;
let classifica = null;      // [{ id, nome, descrizione, preso, voci }]
let categoria = 'tripla-a';

function scegliCategoria(id) {
  categoria = id;
  for (const x of document.querySelectorAll('#cl-categorie .filtro')) x.setAttribute('aria-pressed', String(x.dataset.categoria === id));
  disegnaClassifica();
}

async function caricaClassifica() {
  if (classifica) return;
  const esito = $('#classifica-esito');
  try {
    const { categorie } = await api('/api/classifica');
    for (const c of categorie) for (const v of c.voci) v.valore = (v.voto - SUFFICIENZA) / v.prezzo;
    classifica = categorie;
    if (!classifica.some((c) => c.id === categoria)) categoria = classifica[0]?.id;
    $('#cl-categorie').replaceChildren(...classifica.map((c) => {
      const b = el('button', { type: 'button', class: 'filtro', 'data-categoria': c.id, 'aria-pressed': String(c.id === categoria), text: c.nome });
      b.addEventListener('click', () => scegliCategoria(c.id));
      return b;
    }));
    disegnaClassifica();
  } catch (err) {
    esito.textContent = `Classifica non disponibile: ${err.message}`;
    esito.classList.add('nota--errore');
  }
}

const punti = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const httpsOk = (u) => typeof u === 'string' && u.startsWith('https://');

function vociClassifica(c) {
  const ord = {
    valore: (a, b) => b.valore - a.valore,
    voto: (a, b) => b.voto - a.voto || a.prezzo - b.prezzo,
    prezzo: (a, b) => a.prezzo - b.prezzo || b.voto - a.voto,
  }[$('#cl-ordina').value];
  return [...c.voci].sort(ord).slice(0, POSTI);
}

function rigaClassifica(v, pos, inLista) {
  const alMinimo = v.minimo != null && v.sconto > 0 && v.prezzo <= v.minimo + 0.01;
  const info = [
    `PC · ${v.negozio || 'negozio'}`,
    eur.format(v.prezzo) + (v.sconto > 0 ? ` invece di ${eur.format(v.pieno)} (-${v.sconto}%)` : ''),
    v.scade ? `fino al ${dataLunga(v.scade)}` : null,
  ].filter(Boolean).join(' · ');
  const titolo = httpsOk(v.link) ? el('a', { href: v.link, target: '_blank', rel: 'noopener', text: v.titolo }) : el('span', { text: v.titolo });
  const nome = el('span', { class: 'voce-cl__nome' }, titolo, el('span', { class: 'voce-cl__info', text: info }));
  if (alMinimo) nome.append(el('span', { class: 'voce-cl__minimo', text: 'Minimo storico' }));

  let azione;
  if (!v.appid) {
    azione = el('span', { class: 'voce-cl__nota', text: 'non su Steam' });
  } else {
    const gia = inLista.has('steam:' + v.appid);
    azione = el('button', { type: 'button', class: 'btn btn--ghost btn--piccolo', text: gia ? '✓ Nella lista' : '+ Segui' });
    azione.disabled = gia;
    azione.setAttribute('aria-label', gia ? `${v.titolo} è già nella lista` : `Segui ${v.titolo}`);
    azione.addEventListener('click', () => segui({ piattaforma: 'steam', codice: v.appid, titolo: v.titolo }, azione, null, '#classifica-esito'));
  }
  const vuota = () => el('span', { class: 'riga-amico__vuota' });
  const img = httpsOk(v.immagine) ? el('img', { src: v.immagine, alt: '', loading: 'lazy', width: '92', height: '43' }) : vuota();
  if (img.tagName === 'IMG') img.addEventListener('error', () => img.replaceWith(vuota()), { once: true });
  return el('li', { class: 'voce-cl' + (alMinimo ? ' voce-cl--minimo' : '') },
    el('span', { class: 'voce-cl__pos', text: String(pos) }),
    img,
    nome,
    el('span', { class: 'voce-cl__numeri' },
      el('span', { class: 'voce-cl__voto', title: 'Metascore di Metacritic', text: String(v.voto) }),
      el('span', { class: 'voce-cl__valore', text: `${punti.format(v.valore)} pt/€` })),
    azione);
}

function disegnaClassifica() {
  if (!classifica) return;
  const c = classifica.find((x) => x.id === categoria);
  const esito = $('#classifica-esito');
  esito.classList.remove('nota--errore');
  $('#cl-descrizione').textContent = c?.descrizione || '';
  const voci = c ? vociClassifica(c) : [];
  const inLista = new Set(dati.giochi.map((g) => g.piattaforma + ':' + g.codice));
  $('#classifica-lista').replaceChildren(...voci.map((v, i) => rigaClassifica(v, i + 1, inLista)));
  esito.textContent = !c?.preso ? 'Questa categoria è in preparazione: riapri la pagina fra qualche minuto.'
    : voci.length ? `Prezzi del ${oraBreve(c.preso)}.` : 'Nessun gioco in questa categoria, per ora.';
}

// ── AMICI: RADAR CO-OP ───────────────────────────────────────
function rigaGioco(g, extra) {
  const piatt = nomePiattaforma(g);
  const prezzo = g.negozio ? eur.format(g.negozio.prezzo) + (g.negozio.sconto > 0 ? ` (-${g.negozio.sconto}%)` : '') : '—';
  const titolo = g.link ? el('a', { href: g.link, target: '_blank', rel: 'noopener', text: g.titolo }) : el('span', { text: g.titolo });
  const li = el('li', { class: 'riga-amico' },
    g.immagine ? el('img', { src: g.immagine, alt: '', loading: 'lazy', width: '92', height: '43' }) : el('span', { class: 'riga-amico__vuota' }),
    el('span', { class: 'riga-amico__nome' }, titolo,
      el('span', { class: 'riga-amico__info', text: [piatt, g.gruppo?.multi ? g.gruppo.etichetta : null, `${prezzo} su ${NEGOZI[g.piattaforma]}`].filter(Boolean).join(' · ') })),
    extra);
  return li;
}

function disegnaAmici() {
  $('#mio-codice').textContent = dati.lista?.codice_amico || '––––-––––';
  const box = $('#amici-lista');
  const amici = dati.amici || [];
  if (!amici.length) {
    box.replaceChildren(el('div', { class: 'vuoto' },
      el('strong', { text: 'Nessun amico collegato' }),
      'Manda il tuo codice a un amico che usa Prezzi giochi, oppure inserisci qui sopra il suo.'));
    return;
  }
  const perId = new Map(dati.giochi.map((g) => [g.id, g]));
  box.replaceChildren(...amici.map((a) => {
    const comuni = a.in_comune.map((id) => perId.get(id)).filter(Boolean)
      .sort((x, y) => (ORDINE_AZIONE[x.verdetto?.azione] ?? 9) - (ORDINE_AZIONE[y.verdetto?.azione] ?? 9));
    const scollega = el('button', { type: 'button', class: 'btn btn--togli btn--piccolo', text: 'Scollega' });
    scollega.setAttribute('aria-label', `Scollega ${a.nome}`);
    scollega.addEventListener('click', async () => {
      try {
        dati = await api(`/api/amici/${a.codice}`, { method: 'DELETE' });
        $('#amici-esito').textContent = `${a.nome} scollegato.`;
        disegna();
        $('#titolo-amici').focus();
      } catch (err) { $('#amici-esito').textContent = err.message; }
    });

    const caldi = comuni.filter((g) => g.verdetto?.azione === 'compra');
    const allarme = caldi.length
      ? el('p', { class: 'radar-allarme', text: `👥 ${caldi.map((g) => g.titolo).join(', ')}: lo volete in due ed è il momento di comprare. Organizzatevi!` })
      : null;

    const listaComuni = comuni.length
      ? el('ul', { class: 'righe-amico' }, ...comuni.map((g) => {
        const v = g.verdetto;
        if (a.hanno?.includes(g.id)) return rigaGioco(g, el('span', { class: 'mini-verdetto mini-verdetto--ha', text: `${a.nome} ce l'ha già` }));
        return rigaGioco(g, v ? el('span', { class: `mini-verdetto mini-verdetto--${v.azione}`, text: `${NOMI_AZIONE[v.azione]} · ${v.breve}` }) : null);
      }))
      : el('p', { class: 'nota', text: 'Ancora nessun gioco in comune.' });

    const insieme = a.da_giocare_insieme || [];
    const listaInsieme = insieme.length
      ? el('ul', { class: 'righe-amico' }, ...insieme.map((g) => {
        const btn = el('button', { type: 'button', class: 'btn btn--ghost btn--piccolo', text: '+ Segui' });
        btn.setAttribute('aria-label', `Segui anche tu ${g.titolo}`);
        btn.addEventListener('click', () => segui(g, btn, null, '#amici-esito'));
        const riga = rigaGioco(g, btn);
        if (g.ce_l_ha) $('.riga-amico__info', riga).append(` · ${a.nome} ce l'ha già: ti basta la tua copia`);
        return riga;
      }))
      : el('p', { class: 'nota', text: `Nella lista di ${a.nome} non ci sono altri giochi multigiocatore.` });

    return el('article', { class: 'amico' },
      el('header', { class: 'amico__testa' }, el('h3', { class: 'amico__nome', text: a.nome }), scollega),
      allarme,
      el('h4', { class: 'amico__sotto', text: `Li volete in due (${comuni.length})` }), listaComuni,
      el('h4', { class: 'amico__sotto', text: `${a.nome} vuole anche, e si gioca insieme` }), listaInsieme);
  }));
}

// ── INVITI ───────────────────────────────────────────────────
async function copia(testo, esito, ok = 'Link copiato.') {
  try { await navigator.clipboard.writeText(testo); $(esito).textContent = ok; }
  catch { $(esito).textContent = 'Copia non riuscita: seleziona il link e copialo a mano.'; }
}

async function postaInvito(percorso, corpo) {
  const r = await fetch(percorso, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.errore || 'Qualcosa non ha funzionato, riprova');
  return j;
}

// Chi apre …/#invito=<codice>: controlla l'invito, sceglie il nome, riceve il suo link personale.
async function apriInvito(codice) {
  $('#invito').hidden = false;
  $('#contatori').hidden = true;
  $('#ultimo-giro').textContent = 'Invito a Prezzi giochi';
  const testo = $('#invito-testo');
  try {
    const inv = await postaInvito('/api/inviti/controlla', { codice });
    testo.textContent = `${inv.da} ti invita a Prezzi giochi: una lista dei giochi che vuoi, PC, Switch e Xbox, con i prezzi controllati due volte al giorno, il consiglio «compra o aspetta», i giochi regalati e il radar dei giochi da fare insieme. Scegli il nome e crei la tua lista: sarà già collegata a quella di ${inv.da}.`;
    $('#invito-form').hidden = false;
    if (inv.per) $('#invito-nome').value = inv.per;
    $('#invito-gia').hidden = !localStorage.getItem(CHIAVE);
    $('#invito-nome').focus();
  } catch (err) {
    testo.textContent = err.message;
    return;
  }
  $('#invito-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#invito-form button');
    btn.disabled = true;
    $('#invito-esito').textContent = 'Creo la tua lista…';
    try {
      const r = await postaInvito('/api/inviti/accetta', { codice, nome: $('#invito-nome').value });
      localStorage.setItem(CHIAVE, r.token);
      history.replaceState(null, '', location.pathname);   // il codice d'invito non resta nella barra
      const link = `${location.origin}/#${r.token}`;
      $('#invito-form').hidden = true;
      $('#invito-esito').textContent = '';
      $('#titolo-invito').textContent = `Ciao ${r.nome}, la tua lista è pronta`;
      $('#invito-testo').textContent = `Sei già collegato a ${r.da}: vedrete i giochi che volete tutti e due e quelli da fare insieme.`;
      $('#invito-link').textContent = link;
      $('#invito-fatto').hidden = false;
      $('#invito-copia').addEventListener('click', () => copia(link, '#invito-copia-esito'));
      $('#titolo-invito').focus();
    } catch (err) {
      $('#invito-esito').textContent = err.message;
      btn.disabled = false;
    }
  });
}

function disegnaInviti() {
  const box = $('#inviti');
  const inv = dati.inviti;
  box.hidden = !inv;
  if (!inv) return;
  const parti = [];
  if (inv.aperti.length) {
    parti.push(el('h4', { class: 'amico__sotto', text: `In attesa (${inv.aperti.length})` }),
      el('ul', { class: 'righe-amico' }, ...inv.aperti.map((i) => {
        const annulla = el('button', { type: 'button', class: 'btn btn--togli btn--piccolo', text: 'Annulla', 'aria-label': `Annulla l'invito${i.per ? ' per ' + i.per : ''}` });
        annulla.addEventListener('click', () => azioneInvito(i.id, annulla, 'Invito annullato: quel link non funziona più.'));
        return el('li', { class: 'riga-amico riga-invito' },
          el('span', { class: 'riga-amico__nome', text: i.per ? `Per ${i.per}` : 'Invito senza nome' },
            el('span', { class: 'riga-amico__info', text: `vale fino al ${dataLunga(i.scade + 'Z')}` })),
          annulla);
      })),
      el('p', { class: 'nota', text: 'Il link di un invito si vede solo appena creato: se l\'hai perso, annullalo e creane un altro.' }));
  }
  if (inv.entrati.length) {
    parti.push(el('h4', { class: 'amico__sotto', text: `Entrati con un tuo invito (${inv.entrati.length} su ${inv.massimo})` }),
      el('ul', { class: 'righe-amico' }, ...inv.entrati.map((i) => {
        const togli = el('button', { type: 'button', class: 'btn btn--togli btn--piccolo', text: 'Togli accesso', 'aria-label': `Togli l'accesso a ${i.nome}` });
        let pronto = false, timer;
        togli.addEventListener('click', () => {
          if (!pronto) {   // due passi: la lista dell'amico si cancella davvero
            pronto = true;
            togli.textContent = 'Confermi? Cancella la sua lista';
            togli.setAttribute('aria-label', `Conferma: cancella la lista di ${i.nome}`);
            timer = setTimeout(() => { pronto = false; togli.textContent = 'Togli accesso'; togli.setAttribute('aria-label', `Togli l'accesso a ${i.nome}`); }, 6000);
            return;
          }
          clearTimeout(timer);
          azioneInvito(i.id, togli, `Accesso tolto: la lista di ${i.nome} è cancellata.`);
        });
        return el('li', { class: 'riga-amico riga-invito' },
          el('span', { class: 'riga-amico__nome', text: i.nome }, el('span', { class: 'riga-amico__info', text: `con la sua lista dal ${dataLunga(i.il)}` })),
          togli);
      })));
  }
  $('#inviti-lista').replaceChildren(...parti);
}

async function azioneInvito(id, btn, ok) {
  btn.disabled = true;
  try {
    dati = await api('/api/inviti/' + id, { method: 'DELETE' });
    disegna();
    $('#inviti-esito').textContent = ok;
  } catch (err) { $('#inviti-esito').textContent = err.message; btn.disabled = false; }
}

// ── AVVIO ────────────────────────────────────────────────────
async function aggiornaTutto() {
  const b = $('#aggiorna');
  b.disabled = true;
  b.setAttribute('aria-busy', 'true');
  avviso('Controllo i prezzi di tutti i giochi…');
  try {
    dati = await api('/api/aggiorna', { method: 'POST' });
    disegna();
    avviso('Prezzi aggiornati.');
  } catch (err) { avviso(err.message, true); }
  b.disabled = false;
  b.removeAttribute('aria-busy');
}

document.addEventListener('DOMContentLoaded', async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Un link personale o d'invito aperto mentre la pagina è già aperta (l'app Android riusa la
  // scheda) cambia solo il frammento, senza ricaricare: si ricarica per leggerlo.
  addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (h.startsWith('invito=') || /^[A-Za-z0-9_-]{30,80}$/.test(h)) location.reload();
  });
  $('#incolla-link').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#incolla-link-campo').value.trim();
    const t = (v.includes('#') ? v.slice(v.indexOf('#') + 1) : v).trim();
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(t)) { $('#incolla-esito').textContent = 'Non sembra un link personale: copialo tutto, compresa la parte dopo il #.'; return; }
    localStorage.setItem(CHIAVE, t);
    location.replace('/');
  });
  if (location.hash.startsWith('#invito=')) return apriInvito(location.hash.slice(8));
  if (!token()) return mostraSenzaLink();

  for (const b of $$('[data-vai]')) b.addEventListener('click', () => {
    apriVista(b.dataset.vai);
    if (b.dataset.vai === 'aggiungi') $('#cerca-q').focus({ preventScroll: true });
  });
  const dlg = $('#dettaglio');
  $('#dettaglio-chiudi').addEventListener('click', chiudiDettaglio);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); chiudiDettaglio(); });   // tasto Esc
  addEventListener('popstate', () => { if (dlg.open) chiudiDialogo(); });
  $('#cerca').addEventListener('submit', cerca);
  $$('input[name="piattaforma"]').forEach((r) => r.addEventListener('change', () => {
    $('#cerca-q').placeholder = { switch: 'es. Mario Kart World', xbox: 'es. Forza Horizon 5' }[r.value] || 'es. Hollow Knight Silksong';
    if ($('#cerca-q').value.trim().length >= 2) cerca();
  }));
  $('#aggiorna').addEventListener('click', aggiornaTutto);
  const np = $('#nascondi-presi');
  np.checked = localStorage.getItem(PREFS_PRESI) !== 'no';
  np.addEventListener('change', () => { localStorage.setItem(PREFS_PRESI, np.checked ? 'si' : 'no'); disegnaRegali(); });
  $('#ordina').addEventListener('change', disegna);
  $('#cl-ordina').addEventListener('change', disegnaClassifica);
  // La classifica si scarica solo quando ci si avvicina alla sezione (e a volte si rifà in quel momento).
  if ('IntersectionObserver' in window) {
    const oss = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { oss.disconnect(); caricaClassifica(); } }, { rootMargin: '800px' });
    oss.observe($('#classifica'));
  } else caricaClassifica();
  $$('.filtro').forEach((f) => f.addEventListener('click', () => {
    filtro = f.dataset.filtro;
    $$('.filtro').forEach((x) => x.setAttribute('aria-pressed', String(x === f)));
    disegna();
  }));
  $('#avvisi').addEventListener('change', async (e) => {
    try {
      dati = await api('/api/impostazioni', { method: 'POST', body: JSON.stringify({ avvisi: e.target.checked }) });
      riepilogo();
    } catch { e.target.checked = !e.target.checked; }
  });
  $('#keyshop').addEventListener('change', async (e) => {
    try {
      dati = await api('/api/impostazioni', { method: 'POST', body: JSON.stringify({ keyshop: e.target.checked }) });
      disegna();
    } catch { e.target.checked = !e.target.checked; }
  });
  $('#budget').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#budget-mese').value;
    try {
      dati = await api('/api/impostazioni', { method: 'POST', body: JSON.stringify({ budget: v === '' ? null : +v }) });
      $('#piano-esito').textContent = v === '' ? 'Piano senza limite di spesa.' : `Budget salvato: ${eur.format(+v)} al mese.`;
      disegna();
    } catch (err) { $('#piano-esito').textContent = err.message; }
  });
  $('#budget-togli').addEventListener('click', async () => {
    try {
      dati = await api('/api/impostazioni', { method: 'POST', body: JSON.stringify({ budget: null }) });
      $('#piano-esito').textContent = 'Piano senza limite di spesa.';
      disegna();
      $('#budget-mese').focus();
    } catch (err) { $('#piano-esito').textContent = err.message; }
  });
  $('#vedi-rimborsi').addEventListener('click', () => {
    filtro = 'comprati';
    $$('.filtro').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filtro === filtro)));
    disegna();
    $('#titolo-lista').focus();
  });
  $('#collega').addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = $('#codice-amico');
    try {
      dati = await api('/api/amici', { method: 'POST', body: JSON.stringify({ codice: c.value }) });
      $('#amici-esito').textContent = 'Amico collegato.';
      c.value = '';
      disegna();
    } catch (err) { $('#amici-esito').textContent = err.message; }
  });
  $('#copia-codice').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(dati.lista.codice_amico);
      $('#amici-esito').textContent = 'Codice copiato: mandalo al tuo amico.';
    } catch { $('#amici-esito').textContent = `Il tuo codice è ${dati.lista.codice_amico}`; }
  });
  $('#nuovo-codice').addEventListener('click', async () => {
    try {
      dati = await api('/api/amici/nuovo-codice', { method: 'POST' });
      $('#amici-esito').textContent = 'Codice cambiato. Gli amici già collegati restano collegati.';
      disegna();
    } catch (err) { $('#amici-esito').textContent = err.message; }
  });
  $('#invita').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#invita button');
    btn.disabled = true;
    try {
      const r = await api('/api/inviti', { method: 'POST', body: JSON.stringify({ per: $('#invita-per').value.trim() || null }) });
      dati = r.stato;
      disegna();
      const link = `${location.origin}/#invito=${r.codice}`;
      $('#invito-nuovo-link').textContent = link;
      $('#invito-nuovo-testo').textContent = `Ecco il link d'invito${r.per ? ' per ' + r.per : ''}: mandaglielo in privato. Vale una volta sola, fino al ${dataLunga(r.scade + 'Z')}.`;
      $('#invito-nuovo').hidden = false;
      $('#invita-per').value = '';
      $('#inviti-esito').textContent = '';
      const cond = $('#invito-nuovo-condividi');
      cond.hidden = !navigator.share;
      cond.onclick = () => navigator.share({ title: 'Prezzi giochi', text: 'Ti invito su Prezzi giochi: apri il link e crea la tua lista dei giochi.', url: link }).catch(() => {});
      $('#invito-nuovo-copia').onclick = () => copia(link, '#inviti-esito');
      $('#invito-nuovo-copia').focus();
    } catch (err) { $('#inviti-esito').textContent = err.message; }
    btn.disabled = false;
  });

  $('#copia-link').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/#${token()}`);
      $('#copia-esito').textContent = 'Link copiato.';
    } catch {
      $('#copia-esito').textContent = 'Copia non riuscita: il link è quello con cui hai aperto la pagina la prima volta.';
    }
  });

  try {
    dati = await api('/api/stato');
    $('#area-lista').hidden = false;
    $('#area-scopri').hidden = false;
    $('#impostazioni').hidden = false;
    $('#aggiorna').hidden = false;
    mostraViste();
    disegna();
  } catch (err) {
    if (!$('#senza-link').hidden) return;
    // Senza rete: gli ultimi dati visti su questo dispositivo, dichiarati come tali.
    const ultimi = (() => { try { return JSON.parse(localStorage.getItem(ULTIMI)); } catch { return null; } })();
    if (ultimi?.dati && ultimi.lista === token()) {
      senzaRete = true;
      dati = ultimi.dati;
      $('#area-lista').hidden = false;
      $('#area-scopri').hidden = false;
      mostraViste();
      disegna();
      $('#ultimo-giro').textContent = `Senza connessione: dati salvati il ${oraBreve(new Date(ultimi.quando).toISOString().slice(0, 16))}. I pulsanti funzionano quando torna la rete.`;
      $('#ultimo-giro').classList.add('is-vecchio');
    } else {
      $('#ultimo-giro').textContent = 'Il server non risponde, riprova tra poco.';
    }
  }
});
