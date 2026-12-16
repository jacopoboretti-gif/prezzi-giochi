-- Inviti: chi ha il permesso crea link monouso; chi lo apre si crea da solo la sua lista.
ALTER TABLE liste ADD COLUMN puo_invitare INTEGER NOT NULL DEFAULT 0;
ALTER TABLE liste ADD COLUMN invitata_da TEXT;
CREATE TABLE inviti (
  id TEXT PRIMARY KEY,               -- hash SHA-256 del codice d'invito (il codice non si salva)
  da TEXT NOT NULL REFERENCES liste(id) ON DELETE CASCADE,
  per TEXT,                          -- promemoria di chi invita, es. "Marco"
  creato TEXT NOT NULL,
  scade TEXT NOT NULL,
  usato_il TEXT,
  lista_id TEXT                      -- la lista nata dall'invito
);
CREATE INDEX inviti_da ON inviti (da);
