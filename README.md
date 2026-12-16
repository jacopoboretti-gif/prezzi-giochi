# Prezzi giochi

Una lista dei giochi da comprare che controlla i prezzi da sola, due volte al giorno.

- **PC**: prezzo in euro del negozio Steam italiano, migliore offerta fra i negozi ufficiali
  (Steam, GOG, Epic, Humble, Fanatical, Green Man Gaming…, niente key shop) e **minimo storico**
  di sempre, da [CheapShark](https://www.cheapshark.com/).
- **Nintendo Switch e Switch 2**: prezzo, sconto e data di fine dello sconto dal Nintendo eShop
  italiano. Per Nintendo non c'è una fonte gratuita del minimo storico: vale il minimo visto
  da quando il gioco è in una lista.
- Storico dei prezzi, prezzo obiettivo per gioco, avvisi Telegram facoltativi.
- Una lista per persona, ognuna con il suo link segreto. Niente account né password.

Gira su Cloudflare Workers (piano gratuito) con un database D1. Nessuna libreria nella pagina:
HTML, CSS e JavaScript scritti a mano.

## Come è fatto

```
public/                 la pagina (HTML, CSS, JS, font JetBrains Mono, intestazioni di sicurezza)
src/index.js            Worker: API della pagina + controllo programmato (9:00 e 19:30 ora italiana d'inverno)
migrations/             schema del database D1
strumenti/
  nuova-lista.mjs       crea una lista e stampa il suo link personale
  cheapshark.mjs        scarica le offerte PC (gira su GitHub Actions)
.github/workflows/      i due passaggi giornalieri di cheapshark.mjs
```

**Perché GitHub Actions.** CheapShark non accetta richieste dai Worker Cloudflare. Venti minuti
prima di ogni controllo, un'azione di GitHub scarica le offerte PC e le consegna al Worker su
`/api/interno/pc`, protetto dalla chiave `CHIAVE_INTERNA`. Steam e Nintendo li interroga il Worker
direttamente.

**Il link segreto.** Il link di una lista è `https://…/#<token>`. Il token sta nel frammento, quindi
non arriva nei log né nei referrer. La pagina lo conserva nel dispositivo e lo manda
nell'intestazione `Authorization`. Nel database c'è solo il suo hash SHA-256.

## Metterlo in piedi

```bash
npm install
npx wrangler d1 create prezzi-giochi          # copia database_id in wrangler.jsonc
npm run db:remoto                              # crea le tabelle
npx wrangler secret put CHIAVE_INTERNA         # una stringa casuale lunga
npm run deploy                                 # poi scrivi l'indirizzo del Worker nel file .indirizzo
gh secret set CHIAVE_INTERNA                   # la stessa stringa, per GitHub Actions
gh secret set PREZZI_URL                       # l'indirizzo del Worker
npm run nuova-lista -- "Nome"                  # stampa il link personale
```

Avvisi Telegram (facoltativi): `npx wrangler secret put TELEGRAM_BOT_TOKEN`, poi crea la lista con
la chat nella variabile `TELEGRAM_CHAT`. L'interruttore compare nella pagina solo per le liste
con una chat.

In locale: `npm run db:locale`, `npm run nuova-lista -- "Prova" --locale`, `npm run dev`
(porta 8792; il controllo programmato si prova con `curl localhost:8792/__scheduled`).

## Limiti

- I prezzi CheapShark sono del mercato USA, in dollari: la pagina confronta dollari con dollari.
- GitHub sospende le azioni programmate dopo 60 giorni senza attività nel repository: in quel caso
  si riattivano dalla scheda Actions.
- Carattere: JetBrains Mono, licenza SIL Open Font License 1.1.
- Progetto personale, non affiliato con Valve, Nintendo o CheapShark.
