import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { lockSequence, nextId, pool, sql, transaction } from './db.js';
import { HttpError, integer, normalizeEmail, object, text } from './http.js';

const deriveKey = promisify(scrypt);
const cookieName = 'nexa_sessao';
const sessionDuration = 7 * 24 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
};
const mockHash = `scrypt:${'0'.repeat(32)}:${'0'.repeat(128)}`;

function secret() {
  return randomBytes(32).toString('hex');
}

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function password(value, name = 'A senha') {
  return text(value, name, 128, { min: 8, trim: false });
}

export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(value, salt, 64);
  return `scrypt:${salt}:${key.toString('hex')}`;
}

async function checkPassword(value, hash) {
  const valid = typeof hash === 'string' && /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash);
  const [, salt, key] = (valid ? hash : mockHash).split(':');
  const matches = timingSafeEqual(await deriveKey(value, salt, 64), Buffer.from(key, 'hex'));
  return valid && matches;
}

function validCpf(value) {
  if (typeof value !== 'string' || !/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  if (/^(\d)\1{10}$/.test(digits)) return false;
  function checkDigit(index) {
    const total = [...digits.slice(0, index)]
      .reduce((sum, digit, position) => sum + Number(digit) * (index + 1 - position), 0);
    return (total * 10 % 11) % 10;
  }
  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10]);
}

export const userFields = "u.id_usuario, u.nome_jogador, u.email, COALESCE(c.papel, 'jogador') AS papel";
const users = 'Usuario u LEFT JOIN Usuario_Configuracao c ON c.id_usuario = u.id_usuario';

async function openSession(connection, userId) {
  const token = secret();
  const csrf = secret();
  await sql(connection, 'DELETE FROM Sessao WHERE id_usuario = ? AND expira_em <= UTC_TIMESTAMP()', [userId]);
  await sql(connection, 'INSERT INTO Sessao (token_hash, id_usuario, csrf, expira_em) VALUES (?, ?, ?, ?)', [
    digest(token), userId, csrf, new Date(Date.now() + sessionDuration),
  ]);
  return { token, csrf };
}

function setSession(response, result, status = 200) {
  response.cookie(cookieName, result.token, { ...cookieOptions, maxAge: sessionDuration });
  response.status(status).json({ usuario: result.usuario, csrf: result.csrf });
}

export async function loadSession(request, response, next) {
  const token = request.headers.cookie?.match(/(?:^|;\s*)nexa_sessao=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (token) {
    const tokenHash = digest(token);
    const [row] = await sql(pool, `
      SELECT ${userFields}, s.csrf
      FROM ${users} JOIN Sessao s ON u.id_usuario = s.id_usuario
      WHERE s.token_hash = ? AND s.expira_em > UTC_TIMESTAMP()
    `, [tokenHash]);
    if (row) {
      const { csrf, ...usuario } = row;
      request.auth = { usuario, csrf, tokenHash };
    }
  }
  next();
}

export function requireUser(request, _response, next) {
  if (!request.auth) throw new HttpError(401, 'Entre na sua conta para continuar.');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const token = request.get('X-CSRF-Token');
    if (!token || !/^[a-f0-9]{64}$/.test(token)
      || !timingSafeEqual(Buffer.from(token), Buffer.from(request.auth.csrf))) {
      throw new HttpError(403, 'Atualize a página e tente novamente.');
    }
  }
  next();
}

export function requireAdmin(request, _response, next) {
  if (request.auth.usuario.papel !== 'admin') {
    throw new HttpError(403, 'Esta operação é restrita à administração.');
  }
  next();
}

const buckets = new Map();
const attemptWindow = 60_000;
function limitAttempts(request, _response, next) {
  const now = Date.now();
  for (const [ip, bucket] of buckets) {
    if (bucket.resetAt > now) break;
    buckets.delete(ip);
  }
  if (!buckets.has(request.ip)) {
    if (buckets.size >= 10000) throw new HttpError(429, 'Muitas tentativas. Aguarde um minuto.');
    buckets.set(request.ip, { count: 0, resetAt: now + attemptWindow });
  }
  const bucket = buckets.get(request.ip);
  if (++bucket.count > 25) throw new HttpError(429, 'Muitas tentativas. Aguarde um minuto.');
  next();
}

export const authRouter = Router();

authRouter.get('/sessao', (request, response) => {
  response.json({ usuario: request.auth?.usuario ?? null, csrf: request.auth?.csrf ?? null });
});

authRouter.post('/cadastro', limitAttempts, async (request, response) => {
  const body = object(request.body);
  const nome = text(body.nome, 'O nome', 30);
  const email = normalizeEmail(body.email);
  const senha = password(body.senha);
  if (!validCpf(body.cpf)) throw new HttpError(400, 'Informe um CPF válido.');
  if (body.privacidade !== true) throw new HttpError(400, 'Aceite os termos para continuar.');
  const hash = await hashPassword(senha);
  const result = await transaction(async (connection) => {
    await lockSequence(connection, 'Usuario');
    await ensureEmailAvailable(connection, email);
    const id = await nextId(connection, 'Usuario', 'id_usuario');
    await sql(connection, 'INSERT INTO Usuario (id_usuario, nome_jogador, email, senha) VALUES (?, ?, ?, ?)', [
      id, nome, email, hash,
    ]);
    const usuario = { id_usuario: id, nome_jogador: nome, email, papel: 'jogador' };
    if (request.auth) await sql(connection, 'DELETE FROM Sessao WHERE token_hash = ?', [request.auth.tokenHash]);
    return { usuario, ...await openSession(connection, usuario.id_usuario) };
  });
  setSession(response, result, 201);
});

authRouter.post('/login', limitAttempts, async (request, response) => {
  const body = object(request.body);
  const email = normalizeEmail(body.email);
  const senha = text(body.senha, 'A senha', 128, { trim: false });
  const [user, duplicate] = await sql(pool, `
    SELECT ${userFields}, u.senha FROM ${users} WHERE LOWER(TRIM(u.email)) = ? LIMIT 2
  `, [email]);
  if (!await checkPassword(senha, user?.senha) || duplicate) throw new HttpError(401, 'E-mail ou senha incorretos.');
  const result = await transaction(async (connection) => {
    const [current] = await sql(connection, 'SELECT senha, email FROM Usuario WHERE id_usuario = ? FOR UPDATE', [user.id_usuario]);
    if (current?.senha !== user.senha || current.email !== user.email) {
      throw new HttpError(401, 'E-mail ou senha incorretos.');
    }
    const [usuario] = await sql(connection, `SELECT ${userFields} FROM ${users} WHERE u.id_usuario = ?`, [user.id_usuario]);
    if (request.auth) await sql(connection, 'DELETE FROM Sessao WHERE token_hash = ?', [request.auth.tokenHash]);
    return { usuario, ...await openSession(connection, usuario.id_usuario) };
  });
  setSession(response, result);
});

authRouter.post('/logout', requireUser, async (request, response) => {
  await sql(pool, 'DELETE FROM Sessao WHERE token_hash = ?', [request.auth.tokenHash]);
  response.clearCookie(cookieName, cookieOptions).status(204).end();
});

export const accountRouter = Router();
accountRouter.use(requireUser);

async function ensureEmailAvailable(connection, email, id = null) {
  const [existing] = await sql(connection, `
    SELECT id_usuario FROM Usuario
    WHERE LOWER(TRIM(email)) = ? AND (? IS NULL OR id_usuario <> ?) LIMIT 1
  `, [email, id, id]);
  if (existing) throw new HttpError(409, 'Já existe uma conta com esse e-mail.');
}

accountRouter.get('/me', (request, response) => response.json(request.auth.usuario));

accountRouter.patch('/me', async (request, response) => {
  const body = object(request.body);
  const id = request.auth.usuario.id_usuario;
  const changes = {};
  if (body.nome_jogador !== undefined) changes.nome_jogador = text(body.nome_jogador, 'O nome', 30);
  if (body.email !== undefined) changes.email = normalizeEmail(body.email);
  if (body.nova_senha !== undefined) changes.senha = await hashPassword(password(body.nova_senha, 'A nova senha'));
  if (!Object.keys(changes).length) throw new HttpError(400, 'Informe pelo menos um campo para atualizar.');
  const usuario = await transaction(async (connection) => {
    if (changes.email !== undefined) await lockSequence(connection, 'Usuario');
    const [user] = await sql(connection, 'SELECT senha FROM Usuario WHERE id_usuario = ? FOR UPDATE', [id]);
    if (!user) throw new HttpError(401, 'Entre na sua conta para continuar.');
    if (changes.email !== undefined || changes.senha !== undefined) {
      const current = text(body.senha_atual, 'A senha atual', 128, { trim: false });
      if (!await checkPassword(current, user.senha)) throw new HttpError(403, 'Senha atual incorreta.');
    }
    if (changes.email !== undefined) await ensureEmailAvailable(connection, changes.email, id);
    const fields = Object.keys(changes).map((key) => `${key} = ?`).join(', ');
    await sql(connection, `UPDATE Usuario SET ${fields} WHERE id_usuario = ?`, [...Object.values(changes), id]);
    if (changes.senha || changes.email) {
      await sql(connection, 'DELETE FROM Sessao WHERE id_usuario = ? AND token_hash <> ?', [id, request.auth.tokenHash]);
    }
    const [updated] = await sql(connection, `SELECT ${userFields} FROM ${users} WHERE u.id_usuario = ?`, [id]);
    return updated;
  });
  response.json(usuario);
});

async function removeUser(connection, id) {
  await sql(connection, 'DELETE FROM Progresso_Usuario WHERE id_usuario = ?', [id]);
  await sql(connection, 'DELETE FROM Usuario WHERE id_usuario = ?', [id]);
}

accountRouter.delete('/me', async (request, response) => {
  const current = text(object(request.body).senha_atual, 'A senha atual', 128, { trim: false });
  const id = request.auth.usuario.id_usuario;
  await transaction(async (connection) => {
    const [user] = await sql(connection, 'SELECT senha FROM Usuario WHERE id_usuario = ? FOR UPDATE', [id]);
    if (!user || !await checkPassword(current, user.senha)) throw new HttpError(403, 'Senha atual incorreta.');
    await removeUser(connection, id);
  });
  response.clearCookie(cookieName, cookieOptions).status(204).end();
});

export const usersAdminRouter = Router();
usersAdminRouter.use(requireUser, requireAdmin);
usersAdminRouter.get('/', async (_request, response) => {
  response.json(await sql(pool, `SELECT ${userFields} FROM ${users} ORDER BY u.id_usuario`));
});
usersAdminRouter.get('/:id', async (request, response) => {
  const id = integer(request.params.id, 'ID de usuário');
  const [user] = await sql(pool, `SELECT ${userFields} FROM ${users} WHERE u.id_usuario = ?`, [id]);
  if (!user) throw new HttpError(404, 'Usuário não encontrado.');
  response.json(user);
});
usersAdminRouter.delete('/:id', async (request, response) => {
  const id = integer(request.params.id, 'ID de usuário');
  if (id === request.auth.usuario.id_usuario) throw new HttpError(409, 'Exclua sua conta pela página de perfil.');
  await transaction(async (connection) => {
    const [user] = await sql(connection, 'SELECT id_usuario FROM Usuario WHERE id_usuario = ? FOR UPDATE', [id]);
    if (!user) throw new HttpError(404, 'Usuário não encontrado.');
    await removeUser(connection, id);
  });
  response.status(204).end();
});
