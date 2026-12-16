-- Radar co-op fra amici, gemelli PC/Switch, dati multigiocatore.

ALTER TABLE giochi ADD COLUMN gruppo TEXT;           -- JSON {multi, coop, etichetta}
ALTER TABLE giochi ADD COLUMN gemello TEXT;          -- JSON {piattaforma, codice, titolo, link, sistema} o null
ALTER TABLE giochi ADD COLUMN gemello_cercato TEXT;  -- data dell'ultima ricerca del gemello
ALTER TABLE giochi ADD COLUMN gemello_prezzo TEXT;   -- JSON del prezzo del gemello all'ultimo controllo

ALTER TABLE seguiti ADD COLUMN gemello_no INTEGER NOT NULL DEFAULT 0;  -- "non è lo stesso gioco"

-- Codice amico: si dà a chi si vuole collegare. Non apre la lista, serve solo a collegarsi.
ALTER TABLE liste ADD COLUMN codice_amico TEXT;
CREATE UNIQUE INDEX liste_codice_amico ON liste (codice_amico);

-- Amicizia salvata nei due versi (a→b e b→a).
CREATE TABLE amicizie (
  a TEXT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  b TEXT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  creata TEXT NOT NULL DEFAULT (date('now')),
  PRIMARY KEY (a, b)
);
