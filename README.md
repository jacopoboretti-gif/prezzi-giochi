# Prezzi giochi

Una lista dei giochi da comprare che controlla i prezzi da sola, due volte al giorno.

- **PC**: prezzo in euro del negozio Steam italiano, migliore offerta in euro per l'Italia fra i
  negozi ufficiali (Steam, GOG, Epic, Humble, Fanatical, Green Man Gaming…, niente key shop) e
  **minimo storico in euro**, da [IsThereAnyDeal](https://isthereanydeal.com/) (serve una chiave
  gratuita). Senza chiave, o se ITAD non risponde, valgono i dati di
  [CheapShark](https://www.cheapshark.com/) in dollari del mercato USA.
- **Nintendo Switch e Switch 2**: prezzo, sconto e data di fine dello sconto dal Nintendo eShop
  italiano. Per Nintendo non c'è una fonte gratuita del minimo storico: vale il minimo visto
  da quando il gioco è in una lista.
- **Xbox**: prezzo, sconto e data di fine dello sconto dal catalogo pubblico del Microsoft Store italiano
  (non documentato: se non risponde restano gli ultimi dati) e presenza nel Game Pass per console. Vale
  il minimo visto, come per Switch.
- Storico dei prezzi, prezzo obiettivo per gioco, avvisi Telegram facoltativi.
- Una lista per persona, ognuna con il suo link segreto. Niente account né password.

Tre cose in più rispetto ai soliti siti di prezzi:

- **Compra o aspetta.** Ogni gioco ha un consiglio in parole, col motivo: minimo storico, quanto
  manca al minimo, scadenza dello sconto Nintendo, prezzo obiettivo e le **date ufficiali dei
  saldi Steam** pubblicate da Valve (`src/calendario.js`: le date future non ancora annunciate
  sono segnate come stimate). Niente previsioni inventate: solo dati verificabili.
- **PC, Switch e Xbox nella stessa card.** Se lo stesso gioco esiste anche su un'altra piattaforma, la
  card mostra il prezzo dell'altra versione in euro e dove conviene oggi. L'abbinamento vale solo
  per titoli identici; se è sbagliato si nasconde con un clic.
- **Radar co-op fra amici.** Ogni lista ha un codice amico (`XXXX-XXXX`). Due liste collegate
  vedono i giochi che vogliono tutti e due, i giochi multigiocatore dell'altro (da Steam e
  Nintendo), e l'avviso Telegram dice «lo vuole anche Marco: compratelo insieme». Un amico vede
  solo i giochi in comune e quelli multigiocatore, non il resto della lista. Se l'amico un gioco
  multigiocatore ce l'ha già, il verdetto lo dice: basta la tua copia per giocare insieme.

E altre tre che non abbiamo trovato altrove:

- **Guardiano del rimborso.** «L'ho comprato» con prezzo e data: per 14 giorni il gioco resta
  sorvegliato e, se su Steam scende, arriva l'avviso. Steam rimborsa entro 14 giorni con meno di
  2 ore di gioco, e Valve scrive che rimborsare per ricomprare ai saldi non è un abuso
  ([politica dei rimborsi](https://store.steampowered.com/steam_refunds)). L'eShop di norma non
  rimborsa, e la pagina lo dice.
- **Quanto costerà ai saldi.** Dallo storico dei prezzi (IsThereAnyDeal, con chiave) si guarda il
  prezzo più basso raggiunto nella stessa stagione di saldi degli anni scorsi, con finestre larghe
  perché le date passate non coincidono in tutte le fonti (`src/stima.js`). Se oggi costa già
  quanto ai saldi, il verdetto dice di comprare.
- **Piano acquisti col budget.** Budget mensile, priorità ★ per gioco: il piano dice cosa comprare
  adesso e cosa a quali saldi, prima le priorità e i giochi che vuole anche un amico; quando il
  budget di un mese finisce il gioco slitta ai saldi successivi (`src/piano.js`). Gli acquisti
  segnati contano nella spesa del mese.
- **Classifica voto/prezzo.** Cinque categorie di giochi PC (tripla A, indie, usciti da poco,
  capolavori, sotto 5 €), 20 per categoria, col miglior rapporto fra **Metascore di Metacritic** (solo
  critica) e prezzo migliore di oggi in Italia fra i negozi ufficiali, anche fuori offerta. Valore =
  (voto − 60) ÷ prezzo. Le categorie servono perché in un elenco unico vincerebbero sempre i classici a
  1 €; dentro ogni categoria entrano i giochi più seguiti su IsThereAnyDeal, quindi titoli conosciuti.
  «+ Segui» aggiunge un gioco alla lista. Le card mostrano lo stesso voto (per i giochi Switch quello
  della versione PC, dal gemello Steam).

- **In che lingua.** Ogni card dice se il gioco è in italiano: su Steam con l'audio completo
  («Audio in italiano», come lo dichiara lo sviluppatore) o solo testi e sottotitoli; su Switch solo
  se l'italiano c'è, perché Nintendo non distingue. Filtro «In italiano» nella lista.
- **Abbonamenti e bundle.** Da IsThereAnyDeal: se un gioco PC è in Game Pass, EA Play, Ubisoft+…, e
  se è in un bundle adesso o lo è stato a meno del prezzo di oggi. Il verdetto lo dice (`src/extra.js`,
  aggiornato quando si apre la pagina, pochi giochi per volta).
- **Prezzo pieno alzato.** Se Steam o l'eShop alzano il prezzo pieno lo si segna (dai controlli e dallo
  storico ITAD) e parte un avviso Telegram. Le
  [regole di Steamworks](https://partner.steamgames.com/doc/marketing/discounts) vietano gli sconti per
  30 giorni dopo un aumento, saldi stagionali compresi: il verdetto dice da quando può tornare in sconto
  e quali saldi salta, e quanto si risparmia davvero se uno sconto parte dal prezzo alzato.

Gira su Cloudflare Workers (piano gratuito) con un database D1. Nessuna libreria nella pagina:
HTML, CSS e JavaScript scritti a mano.

## Come è fatto

```
public/                 la pagina (HTML, CSS, JS, font JetBrains Mono, intestazioni di sicurezza)
src/index.js            Worker: API della pagina + controllo programmato (9:00 e 19:30 ora italiana d'inverno)
src/fonti.js            Steam e Nintendo: prezzi, ricerca, schede, giochi gemelli, modalità multigiocatore
src/verdetto.js         il consiglio «compra o aspetta»
src/calendario.js       date dei saldi Steam (da aggiornare quando Valve ne annuncia di nuove)
src/rimborso.js         guardiano del rimborso
src/stima.js            minimi passati per stagione di saldi e stima
src/piano.js            piano acquisti col budget
src/regali.js           giochi regalati (Epic Games Store + GamerPower + Amazon Prime da LootScraper)
src/classifica.js       classifica voto/prezzo e voti Metacritic dei giochi seguiti
src/extra.js            italiano, abbonamenti e bundle dei giochi seguiti (quando si apre la pagina)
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

**La classifica.** L'elenco offerte di IsThereAnyDeal si può filtrare per Metascore: per ogni voto
della categoria (da 80, o da 90 per i capolavori, fino a 100) il Worker chiede i giochi più seguiti
con i filtri della categoria (prezzo pieno, data di uscita, prezzo di oggi), così il voto è esatto
senza aprire la scheda di ogni gioco. Una categoria costa circa 21 richieste: se ne rifà una per volta,
la più vecchia, quando qualcuno apre la sezione e quella ha più di 12 ore (`src/classifica.js`).
Nella stessa esecuzione si leggono i voti di al massimo 10 giochi seguiti. Così si resta nei limiti
del piano gratuito (50 richieste per esecuzione) e di ITAD (100 ogni 5 minuti).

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

Inviti: una lista col permesso (`puo_invitare = 1`, si dà a mano nel database) vede nella sezione
Amici il riquadro «Invita un amico». Ogni link d'invito (`…/#invito=<codice>`) vale una volta sola e
scade dopo 14 giorni; chi lo apre sceglie il nome e riceve il suo link personale, già collegato come
amico. Nel database ci sono solo gli hash dei codici. Limiti: 10 inviti in attesa e 25 amici per lista;
«Togli accesso» cancella la lista dell'amico. Le liste invitate non possono invitare a loro volta.

App sul telefono: la pagina è un'app web installabile (`manifest.webmanifest`, icone in
`public/icone/`, `sw.js`). Android: Chrome → «Installa app»; iPhone: Safari → Condividi →
«Aggiungi alla schermata Home», poi nell'app si incolla il link personale (le app aggiunte alla
Home su iPhone non vedono ciò che ricorda Safari). Senza rete si apre con gli ultimi dati visti.

App Android (APK da installare a mano, niente Play Store): `android/` è una Trusted Web Activity
([android-browser-helper](https://github.com/GoogleChrome/android-browser-helper)). Apre la pagina
online a schermo intero dentro Chrome: un deploy aggiorna anche l'app, e la lista resta nei dati di
Chrome. Il link personale aperto da Telegram apre direttamente l'app. La barra dell'indirizzo sparisce
solo se `public/.well-known/assetlinks.json` contiene l'impronta SHA-256 della chiave di firma.
La chiave sta fuori dal repo, in `~/.config/prezzi-giochi-android/` (`firma.jks` + `firma.properties`):
senza quella chiave un'APK nuova non si installa sopra la vecchia (si disinstalla e si reinstalla,
la lista non si perde perché sta in Chrome). Per ricostruirla servono JDK 17 e Android SDK 36:

```bash
cd android
JAVA_HOME=~/.local/share/android-build/jdk-17 ANDROID_HOME=~/Android/Sdk ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Giochi regalati: la sezione «Gratis» elenca i giochi interi regalati adesso per PC e Switch.
Epic Games Store dalla sua fonte ufficiale (anche quelli della settimana dopo), gli altri negozi
da [GamerPower](https://www.gamerpower.com/) (API gratuita, chiede un link a GamerPower.com:
è nel piè di pagina). I giochi PC regalati agli abbonati Amazon Prime (riscatto su Epic, GOG o
Amazon Games) dal feed pubblico di [LootScraper](https://github.com/eikowagenknecht/lootscraper)
(MIT, link nel piè di pagina), perché Amazon non pubblica un elenco suo: la card dice «Serve Prime»,
e la scadenza è solo il giorno, come la scrive Amazon («Ends Jan 8»). Nessuna chiave. Se un gioco della lista è regalato, la card dice «Gratis»
e il gioco esce dal piano acquisti; con gli avvisi attivi arriva un messaggio Telegram per ogni
regalo nuovo (al massimo 6 per messaggio, prima quelli della lista).

IsThereAnyDeal (consigliato): registra un'app su isthereanydeal.com/apps/my/, poi
`npx wrangler secret put ITAD_KEY` e, per le prove in locale, la riga `ITAD_KEY=…` in `.dev.vars`.
Regole d'uso dell'API: uso personale consentito, uso privato oltre il personale solo con il loro
consenso, dati non modificati, citare IsThereAnyDeal (la pagina lo fa nel piè di pagina).

Key shop (facoltativo): crea la chiave nelle impostazioni di [GG.deals](https://gg.deals/api/), poi
`npx wrangler secret put GGDEALS_KEY` (in locale, `GGDEALS_KEY=…` in `.dev.vars`). Ogni lista accende
la riga dalle impostazioni; di base è spenta. L'API dà solo il prezzo più basso fra i key shop, senza
il nome del negozio. Se costa meno dei negozi ufficiali conta per obiettivo, piano e avvisi. GG.deals va citata con un link.

Avvisi Telegram (facoltativi): `npx wrangler secret put TELEGRAM_BOT_TOKEN`, poi crea la lista con
la chat nella variabile `TELEGRAM_CHAT`. L'interruttore compare nella pagina solo per le liste
con una chat.

In locale: `npm run db:locale`, `npm run nuova-lista -- "Prova" --locale`, `npm run dev`
(porta 8792; il controllo programmato si prova con `curl localhost:8792/__scheduled`).

## Limiti

- Senza IsThereAnyDeal i prezzi delle offerte PC sono quelli CheapShark del mercato USA, in
  dollari: la pagina confronta dollari con dollari.
- Il calendario dei saldi Steam va aggiornato a mano in `src/calendario.js`.
- Classifica solo PC: per Switch non c'è una fonte gratuita con voto e prezzo insieme. Il voto nelle
  card arriva al successivo aggiornamento della classifica; per Switch è quello della versione PC e
  manca per i giochi senza gemello Steam.
- I regali Amazon Prime dipendono da LootScraper, un progetto di una persona: se il feed si ferma,
  spariscono dalla sezione «Gratis» e il resto funziona. La data di fine può sbagliare di un giorno
  (lo dice LootScraper stesso: Amazon mostra solo «Ends in x days»).
- GitHub sospende le azioni programmate dopo 60 giorni senza attività nel repository: in quel caso
  si riattivano dalla scheda Actions.
- Carattere: JetBrains Mono, licenza SIL Open Font License 1.1.
- Progetto personale, non affiliato con Valve, Nintendo o CheapShark.
