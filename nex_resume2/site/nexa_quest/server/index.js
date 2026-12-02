import { fileURLToPath } from 'node:url';
import express from 'express';
import { accountRouter, authRouter, loadSession, usersAdminRouter } from './auth.js';
import { adminCatalog, publicCatalog } from './catalog.js';
import { pool, sql } from './db.js';
import { missionRouter, playerRouter, publicShare } from './game.js';
import { errorHandler, HttpError, normalizeEmail, object, text } from './http.js';
import { openapi } from './openapi.js';

const app = express();
const templates = fileURLToPath(new URL('../templates/', import.meta.url));
const aliases = {
  '/': 'inicio.html',
  '/produtos.html': 'produto.html',
};

app.disable('x-powered-by');
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
app.use((_request, response, next) => {
  response.set('X-Content-Type-Options', 'nosniff');
  response.set('Referrer-Policy', 'same-origin');
  next();
});

app.use('/static', express.static(fileURLToPath(new URL('../static/', import.meta.url))));
app.get('/api/openapi.json', (_request, response) => response.json(openapi));
app.get('/api/saude', async (_request, response) => {
  try {
    const [level] = await sql(pool, 'SELECT numero FROM Nivel WHERE numero = 1');
    if (!level) throw new Error('Nível inicial ausente.');
    response.json({ status: 'ok' });
  } catch {
    response.status(503).json({ erro: 'Banco de dados indisponível ou ainda sem migração.' });
  }
});

app.use('/api', express.json({ limit: '24kb' }));
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
app.get('/api/compartilhamentos/:token', publicShare);
app.post('/api/contatos', async (request, response) => {
  const body = object(request.body);
  const nome = text(body.nome, 'O nome', 100);
  const email = normalizeEmail(body.email);
  const mensagem = text(body.mensagem, 'A mensagem', 4000);
  await sql(pool, 'INSERT INTO Contato (nome, email, mensagem, criado_em) VALUES (?, ?, ?, UTC_TIMESTAMP())', [
    nome, email, mensagem,
  ]);
  response.status(201).json({ mensagem: 'Mensagem registrada.' });
});
app.use('/api', loadSession);
app.use('/api/auth', authRouter);
app.use('/api/usuarios', accountRouter);
app.use('/api/admin/usuarios', usersAdminRouter);
app.use('/api/me', playerRouter);
app.use('/api/jornadas', missionRouter);
app.use('/api/admin', adminCatalog);
app.use('/api', publicCatalog);
app.use('/api', (_request, _response, next) => next(new HttpError(404, 'Recurso não encontrado.')));

for (const [route, page] of Object.entries(aliases)) {
  app.get(route, (_request, response) => response.sendFile(page, { root: templates }));
}

app.get('/inscricao.html', loadSession, (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  if (!request.auth) return next();
  const destino = request.query.retorno === 'atividade' ? '/atividade.html' : '/usuario.html';
  return response.redirect(303, destino);
});

app.get(['/usuario.html', '/atividade.html'], (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

app.use(express.static(templates, { index: false }));
app.use((_request, _response, next) => next(new HttpError(404, 'Página não encontrada.')));
app.use(errorHandler);

const host = process.env.HOST || (process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1');
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, host, () => console.log(`NexaQuest em http://${host}:${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => pool.end()));
}
