// Prezzi giochi — logica della pagina. Niente librerie: DOM, fetch, SVG.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const usdFmt = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (x) => '$ ' + usdFmt.format(x);
const dataBreve = (iso) => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
const oraBreve = (iso) => new Date(iso + (iso.length === 16 ? 'Z' : '')).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ORDINE_STATO = { minimo: 0, visto: 1, vicino: 2, sconto: 3, pieno: 4, attesa: 5 };
const NOMI_STATO = { minimo: 'Minimo storico', visto: 'Minimo visto', vicino: 'Vicino al minimo', sconto: 'In offerta', pieno: 'Prezzo pieno', attesa: 'In attesa' };
const CHIAVE = 'prezzi-giochi:link';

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

function mostraSenzaLink() {
  $('#senza-link').hidden = false;
  $('#area-lista').hidden = true;
  $('#impostazioni').hidden = true;
  $('#aggiorna').hidden = true;
  $('#contatori').hidden = true;
  $('#ultimo-giro').textContent = 'Serve il link personale della lista';
}

// ── RIEPILOGO IN CIMA ────────────────────────────────────────
function riepilogo() {
  const g = dati.giochi;
  $('#n-seguiti').textContent = g.length;
  $('#n-minimo').textContent = g.filter((x) => x.stato === 'minimo' || x.stato === 'visto').length;
  $('#n-sconto').textContent = g.filter((x) => x.stato !== 'pieno' && x.stato !== 'attesa').length;
  const risparmio = g.reduce((s, x) => s + (x.negozio ? x.negozio.pieno - x.negozio.prezzo : 0), 0);
  $('#n-risparmio').textContent = eur.format(risparmio);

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
  $('#avvisi').checked = !!dati.lista?.avvisi;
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
  const sw = g.piattaforma === 'switch';
  const dove = sw ? 'eShop' : 'Steam';
  n.dataset.stato = g.stato;
  n.dataset.piattaforma = g.piattaforma;

  const img = $('.gioco__img', n);
  if (g.immagine) img.src = g.immagine; else img.remove();
  img.addEventListener('error', () => img.remove(), { once: true });
  const st = $('.gioco__stato', n);
  st.textContent = NOMI_STATO[g.stato] || g.stato;
  st.classList.add('stato--' + g.stato);
  $('.gioco__sistema', n).textContent = sw ? (g.sistema === 'Nintendo Switch 2' ? 'Switch 2' : 'Switch') : 'PC';
  const link = $('.gioco__link', n);
  if (g.link) link.href = g.link; else link.removeAttribute('href');
  link.textContent = g.titolo;

  // Prezzo nel negozio italiano (Steam o eShop), in euro
  const pr = $('.prezzo', n);
  const ng = g.negozio;
  if (ng) {
    pr.textContent = eur.format(ng.prezzo);
    if (ng.sconto > 0) {
      $('.prezzo__pieno', n).textContent = eur.format(ng.pieno);
      $('.prezzo__sconto', n).textContent = `-${ng.sconto}%`;
    }
    $('.gioco__fonte', n).textContent = sw
      ? (ng.fine ? `su eShop Italia · sconto fino al ${dataBreve(ng.fine)}` : 'su eShop Italia')
      : 'su Steam Italia';
  } else {
    pr.textContent = g.stato === 'attesa' ? 'Prezzi in arrivo…' : `Non in vendita su ${dove} o gratis`;
    pr.classList.add('prezzo--assente');
    $('.gioco__fonte', n).remove();
  }

  // PC: offerte fra tutti i negozi ufficiali (CheapShark, dollari)
  const cs = g.cheapshark || {};
  const b = cs.migliore, atl = cs.minimo;
  const off = $('.offerta', n);
  if (b) {
    off.href = b.link;
    $('.offerta__prezzo', off).textContent = usd(b.prezzo);
    $('.offerta__negozio', off).textContent = 'su ' + b.negozio;
    if (b.sconto > 0) $('.offerta__sconto', off).textContent = `-${b.sconto}%`;
    off.setAttribute('aria-label', `Migliore offerta: ${usd(b.prezzo)} su ${b.negozio}${b.sconto > 0 ? ', sconto ' + b.sconto + '%' : ''} (si apre il negozio)`);
  } else {
    off.replaceWith(sw || g.cheapshark ? '' : el('p', { class: 'nota', text: 'Offerte degli altri negozi e minimo storico: in arrivo col prossimo controllo (9:00 o 19:30).' }));
  }

  if (atl) {
    $('.riga--atl dd', n).append(usd(atl.prezzo), el('small', { text: ` ${dataBreve(atl.data)}` }));
  } else $('.riga--atl', n).remove();

  const mv = g.minimo_visto;
  $('.riga--visto dt', n).textContent = `Minimo visto su ${dove}`;
  $('.riga--visto dd', n).append(
    mv ? eur.format(mv.prezzo) : '—',
    mv ? el('small', { text: ` dal ${dataBreve(mv.da)}` }) : null,
  );

  // Barra: quanto manca al minimo storico (stessa valuta)
  const dist = $('.distanza', n);
  if (b && atl && b.pieno > atl.prezzo) {
    const quota = Math.max(0, Math.min(1, (b.prezzo - atl.prezzo) / (b.pieno - atl.prezzo)));
    $('.distanza__riempi', dist).style.setProperty('--quota', Math.max(2, quota * 100) + '%');
    const manca = b.prezzo - atl.prezzo;
    $('.distanza__testo', dist).textContent = manca <= 0.01
      ? 'Offerta migliore = minimo storico'
      : `${usd(manca)} sopra il minimo storico (${Math.round((manca / atl.prezzo) * 100)}%)`;
  } else if (sw && ng && mv && ng.pieno > mv.prezzo) {
    const quota = Math.max(0, Math.min(1, (ng.prezzo - mv.prezzo) / (ng.pieno - mv.prezzo)));
    $('.distanza__riempi', dist).style.setProperty('--quota', Math.max(2, quota * 100) + '%');
    const manca = ng.prezzo - mv.prezzo;
    $('.distanza__testo', dist).textContent = manca <= 0.001
      ? 'Al prezzo più basso visto finora'
      : `${eur.format(manca)} sopra il minimo visto`;
  } else dist.remove();

  $('.andamento', n).replaceWith(grafico(g.storico || [], dove));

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

  const togli = $('.btn--togli', n);
  togli.setAttribute('aria-label', `Togli ${g.titolo} dalla lista`);
  togli.addEventListener('click', async () => {
    try {
      dati = await api(`/api/giochi/${g.id}`, { method: 'DELETE' });
      avviso(`${g.titolo} tolto dalla lista`);
      disegna();
      $('#titolo-lista').focus();
    } catch (err) { avviso(err.message, true); }
  });
  return n;
}

const sconto = (g) => Math.max(g.negozio?.sconto || 0, g.cheapshark?.migliore?.sconto || 0);

function ordina(a, b) {
  const m = $('#ordina').value;
  if (m === 'nome') return a.titolo.localeCompare(b.titolo, 'it');
  if (m === 'prezzo') return (a.negozio?.prezzo ?? 1e9) - (b.negozio?.prezzo ?? 1e9);
  if (m === 'sconto') return sconto(b) - sconto(a);
  if (m === 'aggiunto') return (b.aggiunto || '').localeCompare(a.aggiunto || '');
  return (ORDINE_STATO[a.stato] ?? 9) - (ORDINE_STATO[b.stato] ?? 9) || sconto(b) - sconto(a);
}

function disegna() {
  riepilogo();
  const griglia = $('#griglia');
  const tutti = dati.giochi;
  const piatt = $('#piattaforma').value;
  const visibili = tutti
    .filter((g) => piatt === 'tutte' || g.piattaforma === piatt)
    .filter((g) => filtro === 'tutti'
      || (filtro === 'minimo' && ['minimo', 'visto', 'vicino'].includes(g.stato))
      || (filtro === 'sconto' && g.stato !== 'pieno' && g.stato !== 'attesa')
      || (filtro === 'pieno' && g.stato === 'pieno'))
    .sort(ordina);
  griglia.replaceChildren(...visibili.map(card));
  if (!tutti.length) {
    griglia.append(el('div', { class: 'vuoto' },
      el('strong', { text: 'La lista è vuota' }),
      'Cerca un gioco qui sopra, per PC o per Switch, e aggiungilo: da quel momento il prezzo si controlla due volte al giorno.'));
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
  const nomeNegozio = p === 'switch' ? 'Nintendo eShop' : 'Steam';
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

async function segui(r, btn, li) {
  btn.disabled = true;
  btn.textContent = 'Aggiungo…';
  try {
    dati = await api('/api/giochi', { method: 'POST', body: JSON.stringify({ piattaforma: r.piattaforma, codice: r.codice }) });
    btn.textContent = '✓ Nella lista';
    li.classList.add('is-gia');
    $('#cerca-esito').textContent = `${r.titolo} aggiunto alla lista.`;
    disegna();
  } catch (err) {
    btn.disabled = false;
    btn.textContent = '+ Segui';
    $('#cerca-esito').textContent = err.message;
  }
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
  if (!token()) return mostraSenzaLink();

  $('#cerca').addEventListener('submit', cerca);
  $$('input[name="piattaforma"]').forEach((r) => r.addEventListener('change', () => {
    $('#cerca-q').placeholder = r.value === 'switch' ? 'es. Mario Kart World' : 'es. Hollow Knight Silksong';
    if ($('#cerca-q').value.trim().length >= 2) cerca();
  }));
  $('#aggiorna').addEventListener('click', aggiornaTutto);
  $('#ordina').addEventListener('change', disegna);
  $('#piattaforma').addEventListener('change', disegna);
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
    $('#impostazioni').hidden = false;
    $('#aggiorna').hidden = false;
    disegna();
  } catch (err) {
    if ($('#senza-link').hidden) $('#ultimo-giro').textContent = 'Il server non risponde, riprova tra poco.';
  }
});
