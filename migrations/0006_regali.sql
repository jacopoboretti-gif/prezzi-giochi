-- Giochi regalati (Epic Games Store e GamerPower), condivisi fra le liste.
CREATE TABLE regali (
  id TEXT PRIMARY KEY,              -- "epic-<id offerta>" o "gp-<id GamerPower>"
  fonte TEXT NOT NULL,              -- epic | gamerpower
  titolo TEXT NOT NULL,
  negozio TEXT,                     -- dove si prende: Epic Games Store, Steam, GOG, itch.io…
  piattaforma TEXT NOT NULL,        -- pc | switch
  immagine TEXT,
  link TEXT,
  valore REAL,                      -- prezzo pieno, se noto
  valuta TEXT,
  inizio TEXT,
  fine TEXT,                        -- ISO; null se la fonte non lo dice
  stato TEXT NOT NULL,              -- ora | prossimo
  nota TEXT,
  primo TEXT NOT NULL,              -- prima volta visto
  visto TEXT NOT NULL,              -- ultima volta visto
  avvisato INTEGER NOT NULL DEFAULT 0
);
-- Regali già presi, lista per lista.
CREATE TABLE regali_presi (
  lista_id TEXT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  regalo_id TEXT NOT NULL,
  il TEXT NOT NULL DEFAULT (date('now')),
  PRIMARY KEY (lista_id, regalo_id)
);
