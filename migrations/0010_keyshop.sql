-- Prezzo più basso nei key shop (da GG.deals): si vede solo nelle liste che lo accendono.
ALTER TABLE liste ADD COLUMN keyshop INTEGER NOT NULL DEFAULT 0;
