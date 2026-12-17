-- Italiano, abbonamenti, bundle e prezzo pieno alzato.
ALTER TABLE giochi ADD COLUMN lingua TEXT;          -- Steam: audio | testi | no · Switch: si | no · null = non ancora visto
ALTER TABLE giochi ADD COLUMN abbonamenti TEXT;     -- JSON [{nome, esce}] da IsThereAnyDeal, null = in nessuno
ALTER TABLE giochi ADD COLUMN bundle TEXT;          -- JSON {attivo, passati} da IsThereAnyDeal
ALTER TABLE giochi ADD COLUMN bundle_preso TEXT;    -- AAAA-MM-GG dell'ultimo controllo dei bundle
ALTER TABLE giochi ADD COLUMN rialzo TEXT;          -- JSON {data, da, a}: ultimo aumento del prezzo pieno
