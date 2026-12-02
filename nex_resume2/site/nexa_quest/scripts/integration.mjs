import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.NEXA_TEST_URL || 'http://127.0.0.1:3000';
const suffix = randomUUID().slice(0, 12);
const email = `nexa-teste-${suffix}@example.com`;
const senha = `NexaQuest-${suffix}!`;
const account = { nome: 'Jogador de teste', email, senha, cpf: '52998224725', privacidade: true };
const auth = { cookie: null, csrf: null };
let accountCreated = false;
let accountDeleted = false;

async function request(method, path, { body, session, includeCsrf = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session?.cookie) headers.Cookie = session.cookie;
  if (session?.csrf && includeCsrf) headers['X-CSRF-Token'] = session.csrf;

  const response = await fetch(new URL(path, base), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
    redirect: 'manual',
  });
  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json() : await response.text();

  return { method, path, status: response.status, data, cookies: response.headers.getSetCookie() };
}

function expect(response, expected) {
  assert.equal(
    response.status,
    expected,
    `${response.method} ${response.path} respondeu ${response.status} (esperado ${expected}). ${response.data?.erro || ''}`,
  );
  if (response.status >= 400) assert.equal(typeof response.data.erro, 'string');
  return response.data;
}

function login(response, expected) {
  const data = expect(response, expected);
  const header = response.cookies.find(cookie => cookie.startsWith('nexa_sessao='));
  assert.ok(header?.includes('HttpOnly'), 'O cookie de sessão precisa ser HttpOnly.');
  assert.ok(typeof data.csrf === 'string' && data.csrf.length > 0);
  auth.cookie = header.split(';', 1)[0];
  auth.csrf = data.csrf;
  return data.usuario;
}

function api(method, path, body) {
  return request(method, path, { body, session: auth });
}

function missionPath(jornada, missao) {
  return `/api/jornadas/${jornada.id_jornada}/missoes/${missao.id_missao}`;
}

async function dashboard() {
  return expect(await api('GET', '/api/me/painel'), 200);
}

async function checkAccount() {
  const anonymous = expect(await request('GET', '/api/auth/sessao'), 200);
  assert.equal(anonymous.usuario, null);
  expect(await request('GET', '/api/me/painel'), 401);

  const registration = await request('POST', '/api/auth/cadastro', { body: account });
  accountCreated = registration.status === 201;
  const usuario = login(registration, 201);
  assert.equal(usuario.nome_jogador, account.nome);
  assert.equal(usuario.email, email);
  assert.ok(Number.isInteger(usuario.id_usuario));
  assert.equal(Object.hasOwn(usuario, 'senha'), false);

  expect(await request('POST', '/api/auth/cadastro', { body: { ...account, email: email.toUpperCase() } }), 409);
  expect(await request('POST', '/api/auth/login', { body: { email, senha: 'Senha-incorreta!' } }), 401);
  expect(await request('PATCH', '/api/usuarios/me', {
    session: auth,
    includeCsrf: false,
    body: { nome_jogador: 'Sem token' },
  }), 403);

  const session = expect(await api('GET', '/api/auth/sessao'), 200);
  assert.equal(session.usuario.id_usuario, usuario.id_usuario);
  assert.equal(session.csrf, auth.csrf);
  console.log('Cadastro, e-mail duplicado, sessão, autorização e proteção CSRF validados.');
}

async function checkProgress() {
  const initial = await dashboard();
  assert.equal(initial.xp, 0);
  assert.equal(initial.nivel.numero, 1);

  // These IDs and correct answers come from the demonstration seed.
  const first = initial.jornadas.find(jornada => jornada.id_jornada === 1);
  const locked = initial.jornadas.find(jornada => jornada.id_jornada === 2);
  assert.equal(first.bloqueada, false);
  assert.equal(locked.bloqueada, true);
  expect(await api('GET', missionPath(locked, locked.missoes[0])), 403);

  const firstMission = first.missoes.find(missao => missao.id_missao === 1);
  const path = missionPath(first, firstMission);
  const detail = expect(await api('GET', path), 200);
  assert.ok(detail.enunciado.length > 0);
  assert.ok(detail.opcoes.some(opcao => opcao.id === 1));
  assert.ok(detail.opcoes.every(opcao => !Object.hasOwn(opcao, 'correta')));

  expect(await api('POST', `${path}/responder`, { opcao: 1 }), 409);
  const start = expect(await api('POST', `${path}/iniciar`), 200);
  assert.equal(start.status, 'em_andamento');
  expect(await api('POST', `${path}/responder`, { opcao: 5 }), 400);
  const wrongChoice = detail.opcoes.find(opcao => opcao.id !== 1);
  const wrong = expect(await api('POST', `${path}/responder`, { opcao: wrongChoice.id }), 200);
  assert.equal(wrong.correta, false);
  assert.equal(wrong.xp_recebido, 0);
  assert.equal((await dashboard()).xp, 0);

  const responses = await Promise.all(Array.from({ length: 6 }, () => (
    api('POST', `${path}/responder`, { opcao: 1 })
  )));
  const solved = responses.map(response => {
    const result = expect(response, 200);
    assert.equal(result.correta, true);
    assert.equal(result.status, 'concluida');
    assert.equal(typeof result.xp_recebido, 'number');
    return result.xp_recebido;
  });
  assert.equal(solved.filter(xp => xp > 0).length, 1);
  assert.equal(solved.reduce((total, xp) => total + xp, 0), 60);
  assert.equal((await dashboard()).xp, 60);

  const repeated = expect(await api('POST', `${path}/responder`, { opcao: 1 }), 200);
  assert.equal(repeated.xp_recebido, 0);
  assert.equal((await dashboard()).xp, 60);

  const secondPath = missionPath(first, first.missoes.find(missao => missao.id_missao === 2));
  expect(await api('POST', `${secondPath}/iniciar`), 200);
  const second = expect(await api('POST', `${secondPath}/responder`, { opcao: 5 }), 200);
  assert.equal(second.correta, true);
  assert.equal(second.xp_recebido, 60);

  const completed = await dashboard();
  assert.equal(completed.xp, 120);
  assert.equal(completed.nivel.numero, 2);
  assert.equal(completed.jornadas.find(jornada => jornada.id_jornada === 1).concluida, true);
  assert.equal(completed.jornadas.find(jornada => jornada.id_jornada === 2).bloqueada, false);
  expect(await api('GET', missionPath(locked, locked.missoes[0])), 200);
  const earned = completed.conquistas.filter(conquista => conquista.conquistada_em);
  assert.deepEqual(earned.map(conquista => conquista.id_conquista).sort((a, b) => a - b), [1, 2]);
  console.log('Missões, crédito único de XP concorrente, nível, desbloqueio e conquistas validados.');
  return completed;
}

async function checkShare(dashboardData) {
  const badge = dashboardData.conquistas.find(conquista => conquista.id_conquista === 1);
  const created = expect(await api('POST', `/api/me/conquistas/${badge.id_conquista}/compartilhamentos`), 201);
  assert.ok(typeof created.token === 'string' && created.token.length > 0);
  assert.equal(new URL(created.url, base).searchParams.get('token'), created.token);

  const publicPath = `/api/compartilhamentos/${created.token}`;
  const badgeView = expect(await request('GET', publicPath), 200);
  assert.equal(badgeView.nome_jogador, account.nome);
  assert.equal(badgeView.titulo, badge.titulo);
  assert.equal(Object.hasOwn(badgeView, 'email'), false);

  expect(await api('DELETE', `/api/me/compartilhamentos/${created.token}`), 204);
  expect(await request('GET', publicPath), 404);
  console.log('Compartilhamento público e revogação do link validados.');
}

async function checkProfileAndLogout(xp) {
  const nome = 'Jogador atualizado';
  expect(await api('PATCH', '/api/usuarios/me', { nome_jogador: nome }), 200);
  const profile = expect(await api('GET', '/api/auth/sessao'), 200);
  assert.equal(profile.usuario.nome_jogador, nome);

  const previousSession = { ...auth };
  expect(await api('POST', '/api/auth/logout'), 204);
  const closed = expect(await request('GET', '/api/auth/sessao', { session: previousSession }), 200);
  assert.equal(closed.usuario, null);
  expect(await request('GET', '/api/me/painel', { session: previousSession }), 401);

  const usuario = login(await request('POST', '/api/auth/login', { body: { email, senha } }), 200);
  assert.equal(usuario.nome_jogador, nome);
  assert.equal((await dashboard()).xp, xp);
  console.log('Perfil atualizado, sessão revogada e progresso preservado após novo login.');
}

async function checkDeletion() {
  const result = await api('DELETE', '/api/usuarios/me', { senha_atual: senha });
  accountDeleted = result.status === 204;
  expect(result, 204);
  expect(await request('POST', '/api/auth/login', { body: { email, senha } }), 401);
  expect(await api('GET', '/api/me/painel'), 401);
  console.log('Conta de teste removida e acesso revogado.');
}

async function cleanup() {
  const session = await api('GET', '/api/auth/sessao');
  if (!session.data.usuario) {
    login(await request('POST', '/api/auth/login', { body: { email, senha } }), 200);
  }
  expect(await api('DELETE', '/api/usuarios/me', { senha_atual: senha }), 204);
}

try {
  await checkAccount();
  const progress = await checkProgress();
  await checkShare(progress);
  await checkProfileAndLogout(progress.xp);
  await checkDeletion();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (accountCreated && !accountDeleted) {
    try {
      await cleanup();
    } catch (error) {
      console.error(`Não foi possível remover a conta de teste ${email}.`, error.message);
    }
  }
}
