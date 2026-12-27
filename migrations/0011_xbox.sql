-- Xbox. La colonna "piattaforma" accettava solo steam e switch: SQLite non cambia un CHECK e la tabella
-- si ricostruisce. ATTENZIONE all'ordine: seguiti e storico hanno ON DELETE CASCADE su giochi, quindi
-- si copiano e si tolgono PRIMA di giochi. Così togliere la vecchia giochi non cancella niente a cascata.
-- In più: secondo gemello (steam→xbox, switch→xbox, xbox→switch); il primo resta PC↔Switch (xbox→steam).
PRAGMA defer_foreign_keys = true;

CREATE TABLE giochi_nuova (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  piattaforma TEXT NOT NULL CHECK (piattaforma IN ('steam', 'switch', 'xbox')),
  codice TEXT NOT NULL,            -- appid Steam, nsuid eShop o id prodotto Microsoft
  titolo TEXT NOT NULL,
  immagine TEXT,
  link TEXT,
  sistema TEXT,
  cs_id TEXT,
  stato TEXT NOT NULL DEFAULT 'attesa',
  dati TEXT,
  aggiornato TEXT,
  pc TEXT,
  avvisato TEXT,
  gruppo TEXT,
  gemello TEXT,
  gemello_cercato TEXT,
  gemello_prezzo TEXT,
  stagioni TEXT,
  itad_id TEXT,
  stagioni_preso TEXT,
  voto INTEGER,
  voto_preso TEXT,
  lingua TEXT,
  abbonamenti TEXT,
  bundle TEXT,
  bundle_preso TEXT,
  rialzo TEXT,
  gemello2 TEXT,                   -- come gemello, per la terza piattaforma
  gemello2_cercato TEXT,
  gemello2_prezzo TEXT,
  UNIQUE (piattaforma, codice)
);
INSERT INTO giochi_nuova (id, piattaforma, codice, titolo, immagine, link, sistema, cs_id, stato, dati, aggiornato, pc, avvisato,
  gruppo, gemello, gemello_cercato, gemello_prezzo, stagioni, itad_id, stagioni_preso, voto, voto_preso, lingua, abbonamenti, bundle, bundle_preso, rialzo)
SELECT id, piattaforma, codice, titolo, immagine, link, sistema, cs_id, stato, dati, aggiornato, pc, avvisato,
  gruppo, gemello, gemello_cercato, gemello_prezzo, stagioni, itad_id, stagioni_preso, voto, voto_preso, lingua, abbonamenti, bundle, bundle_preso, rialzo
FROM giochi;

CREATE TABLE seguiti_nuova (
  lista_id TEXT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  gioco_id INTEGER NOT NULL REFERENCES giochi_nuova(id) ON DELETE CASCADE,
  obiettivo REAL,
  aggiunto TEXT NOT NULL DEFAULT (date('now')),
  gemello_no INTEGER NOT NULL DEFAULT 0,
  comprato_il TEXT,
  comprato_prezzo REAL,
  comprato_dove TEXT,              -- steam | altro | eshop | xbox
  rimborso_avvisato REAL,
  priorita INTEGER NOT NULL DEFAULT 0,
  gemello2_no INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lista_id, gioco_id)
);
INSERT INTO seguiti_nuova (lista_id, gioco_id, obiettivo, aggiunto, gemello_no, comprato_il, comprato_prezzo, comprato_dove, rimborso_avvisato, priorita)
SELECT lista_id, gioco_id, obiettivo, aggiunto, gemello_no, comprato_il, comprato_prezzo, comprato_dove, rimborso_avvisato, priorita FROM seguiti;

CREATE TABLE storico_nuova (
  gioco_id INTEGER NOT NULL REFERENCES giochi_nuova(id) ON DELETE CASCADE,
  d TEXT NOT NULL,
  eur REAL,
  usd REAL,
  PRIMARY KEY (gioco_id, d)
);
INSERT INTO storico_nuova (gioco_id, d, eur, usd) SELECT gioco_id, d, eur, usd FROM storico;

DROP TABLE storico;
DROP TABLE seguiti;
DROP TABLE giochi;
ALTER TABLE giochi_nuova RENAME TO giochi;
ALTER TABLE seguiti_nuova RENAME TO seguiti;
ALTER TABLE storico_nuova RENAME TO storico;
