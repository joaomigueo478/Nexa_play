import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const previewPort = 53199;
const previewDatabase = {
  DB_HOST: '127.0.0.1', DB_PORT: '53306', DB_NAME: 'nexa_play_teste',
  DB_USER: 'root', DB_PASSWORD: '', HOST: '127.0.0.1', PORT: String(previewPort), COOKIE_SECURE: 'false',
};
const hasConfig = existsSync('.env');

async function getJson(url, path) {
  try {
    const response = await fetch(new URL(path, url), { signal: AbortSignal.timeout(800) });
    if (response.ok) return await response.json();
  } catch {
    return null;
  }
  return null;
}

async function checkServer(url) {
  const spec = await getJson(url, '/api/openapi.json');
  if (spec?.info?.title !== 'NexaQuest API') return 'ausente';
  const health = await getJson(url, '/api/saude');
  return health?.status === 'ok' ? 'pronto' : 'sem-banco';
}

async function checkPreviewDatabase() {
  const { createConnection } = await import('mysql2/promise');
  const connection = await createConnection({
    host: previewDatabase.DB_HOST, port: Number(previewDatabase.DB_PORT),
    database: previewDatabase.DB_NAME, user: previewDatabase.DB_USER, password: previewDatabase.DB_PASSWORD,
    connectTimeout: 1200,
  });
  try {
    const [[level]] = await connection.query('SELECT numero FROM Nivel WHERE numero = 1');
    if (!level) throw new Error('Nível inicial indisponível.');
  } finally {
    await connection.end();
  }
}

async function startPreviewDatabase() {
  try {
    await checkPreviewDatabase();
    return;
  } catch (error) {
    if (error.code !== 'ECONNREFUSED') {
      throw new Error('O banco da prévia não respondeu como esperado. Confira a conexão MySQL.');
    }
  }

  const dataName = existsSync('.nexa-previa') ? readFileSync('.nexa-previa', 'utf8').trim() : '';
  const dataDir = join(tmpdir(), dataName);
  if (!/^nexa-mysql-[a-f0-9]{32}$/.test(dataName) || !existsSync(join(dataDir, previewDatabase.DB_NAME))) {
    throw new Error('O banco isolado da prévia não foi encontrado. Configure o .env conforme o README.md.');
  }

  const executable = process.env.NEXA_MYSQLD
    || join(process.env.ProgramFiles || 'C:/Program Files', 'MySQL', 'MySQL Server 8.0', 'bin', 'mysqld.exe');
  const log = join(dataDir, 'nexa-previa.err');
  const mysql = spawn(executable, [
    '--no-defaults',
    `--datadir=${dataDir}`,
    `--bind-address=${previewDatabase.DB_HOST}`,
    `--port=${previewDatabase.DB_PORT}`,
    '--mysqlx=OFF',
    '--skip-log-bin',
    `--log-error=${log}`,
  ], { detached: true, windowsHide: true, stdio: 'ignore' });
  let launchError;
  mysql.on('error', (error) => { launchError = error; });
  mysql.unref();

  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await checkPreviewDatabase();
      return;
    } catch {
      if (launchError || mysql.exitCode !== null) break;
      await delay(300);
    }
  }
  if (launchError) throw launchError;
  throw new Error(`Não foi possível ligar o MySQL isolado. Confira ${log}.`);
}

async function startServer(url, env) {
  if (!existsSync('node_modules/express/package.json') || !existsSync('node_modules/mysql2/package.json')) {
    throw new Error('As dependências não estão instaladas. Na pasta do projeto, execute npm.cmd ci e abra de novo.');
  }
  mkdirSync('.nexa-logs', { recursive: true });
  const log = openSync('.nexa-logs/servidor.log', 'a');
  const server = spawn(process.execPath, ['nex_resume2/site/nexa_quest/server/index.js'], {
    env, detached: true, windowsHide: true, stdio: ['ignore', log, log],
  });
  closeSync(log);
  let launchError;
  server.on('error', (error) => { launchError = error; });
  server.unref();

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const state = await checkServer(url);
    if (state === 'pronto') return;
    if (state === 'sem-banco') break;
    if (launchError || server.exitCode !== null) break;
    await delay(250);
  }
  throw new Error('O servidor não ficou pronto. Confira o banco configurado e o arquivo .nexa-logs/servidor.log.');
}

function openBrowser(url) {
  return new Promise((resolve, reject) => {
    const browser = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'start', '', url], { windowsHide: true });
    browser.on('error', reject);
    browser.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`O navegador não abriu automaticamente. Acesse ${url}.`));
    });
  });
}

try {
  if (hasConfig) process.loadEnvFile('.env');
  const port = hasConfig ? Number(process.env.PORT || 3000) : previewPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Confira o PORT configurado no arquivo .env.');

  const url = `http://127.0.0.1:${port}/`;
  let state = await checkServer(url);
  if (!hasConfig && state !== 'pronto') {
    await startPreviewDatabase();
    state = await checkServer(url);
  }
  if (state === 'sem-banco') throw new Error('O NexaQuest está aberto, mas o banco não respondeu. Confira a conexão MySQL.');
  if (state === 'ausente') await startServer(url, hasConfig ? process.env : { ...process.env, ...previewDatabase });

  console.log(`NexaQuest disponível em ${url}`);
  if (!process.argv.includes('--sem-navegador')) await openBrowser(url);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
