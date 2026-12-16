-- Guardiano del rimborso: un gioco segnato come comprato resta sorvegliato per la finestra di rimborso.
ALTER TABLE seguiti ADD COLUMN comprato_il TEXT;          -- AAAA-MM-GG
ALTER TABLE seguiti ADD COLUMN comprato_prezzo REAL;      -- € pagati
ALTER TABLE seguiti ADD COLUMN comprato_dove TEXT;        -- steam | altro | eshop
ALTER TABLE seguiti ADD COLUMN rimborso_avvisato REAL;    -- ultimo prezzo per cui è partito l'avviso

-- Piano acquisti: priorità per gioco e budget mensile per lista.
ALTER TABLE seguiti ADD COLUMN priorita INTEGER NOT NULL DEFAULT 0;
ALTER TABLE liste ADD COLUMN budget REAL;

-- Stima del prezzo ai saldi: minimi passati per stagione di saldi (da IsThereAnyDeal, quando c'è la chiave).
ALTER TABLE giochi ADD COLUMN stagioni TEXT;              -- JSON {inverno:[{anno,minimo}], …, valuta, preso}
