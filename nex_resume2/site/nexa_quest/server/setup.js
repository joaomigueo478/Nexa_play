import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { connectionOptions, database, pool } from './db.js';

const modes = new Set(process.argv.slice(2));
if ([...modes].some((mode) => !['--demo', '--existente'].includes(mode))) {
  throw new Error('Uso: npm run db:init -- [--demo] [--existente]');
}
const source = await readFile(new URL('../../../sql/nex_sql.sql', import.meta.url), 'utf8');
const sections = source.split(/^-- (?:Tabelas complementares|Catálogo de demonstração)\r?$/m);
if (sections.length !== 3) throw new Error('Seções de nex_sql.sql não encontradas.');
const [base, complementos, demonstracao] = sections;
const existente = modes.has('--existente');
const statement = [
  existente ? '' : base,
  complementos,
  modes.has('--demo') ? `SET @nexa_demo = 1;${demonstracao}` : '',
].join('\n')
  .replace(/^CREATE DATABASE IF NOT EXISTS nexa_play\b/m, `CREATE DATABASE IF NOT EXISTS \`${database}\``)
  .replace(/^USE nexa_play;/m, `USE \`${database}\`;`);

const options = { ...connectionOptions, multipleStatements: true };
if (!existente) delete options.database;
const connection = await mysql.createConnection(options);
try {
  await connection.query(statement);
  console.log(`nex_sql.sql aplicado em ${database}.`);
} finally {
  await connection.end();
  await pool.end();
}
