#!/usr/bin/env node
// Crea una lista nuova e stampa il suo link personale.
//
//   npm run nuova-lista -- "Marco"            lista sul database online
//   npm run nuova-lista -- "Marco" --locale   lista sul database di prova (wrangler dev)
//
// Avvisi Telegram: passare la chat nella variabile TELEGRAM_CHAT (mai sulla riga di comando),
// e il token del bot come segreto del Worker: npx wrangler secret put TELEGRAM_BOT_TOKEN
//
// Il link viene stampato una volta sola: nel database c'è solo il suo hash.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const arg = process.argv.slice(2);
const locale = arg.includes('--locale');
const nome = arg.find((a) => !a.startsWith('--'));
if (!nome || nome.length > 40) {
  console.error('Uso: npm run nuova-lista -- "Nome" [--locale]');
  process.exit(1);
}

const token = randomBytes(32).toString('base64url');
const id = createHash('sha256').update(token).digest('hex');
const chat = process.env.TELEGRAM_CHAT || null;
const sql = (v) => (v == null ? 'NULL' : `'${String(v).replaceAll("'", "''")}'`);

execFileSync('npx', [
  'wrangler', 'd1', 'execute', 'prezzi-giochi', locale ? '--local' : '--remote', '--command',
  `INSERT INTO liste (id, nome, telegram_chat, avvisi) VALUES (${sql(id)}, ${sql(nome)}, ${sql(chat)}, ${chat ? 1 : 0})`,
], { stdio: ['ignore', 'ignore', 'inherit'] });

// L'indirizzo online sta in .indirizzo (fuori da git) o nella variabile PREZZI_URL.
let base = 'http://localhost:8792';
if (!locale) {
  try { base = process.env.PREZZI_URL || readFileSync(new URL('../.indirizzo', import.meta.url), 'utf8').trim(); }
  catch { base = 'https://<indirizzo-del-worker>'; }
}
console.log(`\nLista di ${nome} creata${chat ? ' (avvisi Telegram attivi)' : ''}.`);
console.log(`Link personale, da tenere privato:\n\n  ${base}/#${token}\n`);
