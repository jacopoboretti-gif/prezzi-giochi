-- Una lista per persona. L'id è l'hash SHA-256 del link segreto: il link vero non sta nel database.
CREATE TABLE liste (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  creata TEXT NOT NULL DEFAULT (date('now')),
  telegram_chat TEXT,              -- facoltativo, lo imposta solo il proprietario del Worker
  avvisi INTEGER NOT NULL DEFAULT 0
);

-- Giochi condivisi fra le liste: ogni prezzo si scarica una volta sola.
CREATE TABLE giochi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  piattaforma TEXT NOT NULL CHECK (piattaforma IN ('steam', 'switch')),
  codice TEXT NOT NULL,            -- appid Steam o nsuid eShop
  titolo TEXT NOT NULL,
  immagine TEXT,
  link TEXT,
  sistema TEXT,                    -- "Nintendo Switch", "Nintendo Switch 2", null per Steam
  cs_id TEXT,                      -- id CheapShark (solo Steam)
  stato TEXT NOT NULL DEFAULT 'attesa',
  dati TEXT,                       -- JSON con prezzi e offerte dell'ultimo controllo
  aggiornato TEXT,
  UNIQUE (piattaforma, codice)
);

CREATE TABLE seguiti (
  lista_id TEXT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  gioco_id INTEGER NOT NULL REFERENCES giochi(id) ON DELETE CASCADE,
  obiettivo REAL,
  aggiunto TEXT NOT NULL DEFAULT (date('now')),
  PRIMARY KEY (lista_id, gioco_id)
);

-- Un punto al giorno per gioco: il prezzo più basso visto quel giorno.
CREATE TABLE storico (
  gioco_id INTEGER NOT NULL REFERENCES giochi(id) ON DELETE CASCADE,
  d TEXT NOT NULL,
  eur REAL,
  usd REAL,
  PRIMARY KEY (gioco_id, d)
);

CREATE TABLE meta (chiave TEXT PRIMARY KEY, valore TEXT);
