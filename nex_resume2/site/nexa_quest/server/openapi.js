const string = { type: 'string' };
const integer = { type: 'integer' };
const boolean = { type: 'boolean' };
const id = { ...integer, minimum: 1 };
const xp = { ...integer, minimum: 0 };
const email = { ...string, format: 'email', maxLength: 100 };
const password = { ...string, format: 'password', minLength: 8, maxLength: 128 };
const array = (items) => ({ type: 'array', items });
const shape = (properties, required) => ({ type: 'object', properties, ...(required && { required }) });
const json = (schema) => ({ 'application/json': { schema } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const boundedText = (maxLength) => ({ ...string, maxLength });
const date = { ...string, format: 'date-time' };
const path = (name, schema = id) => ({ name, in: 'path', required: true, schema });
const csrf = { name: 'X-CSRF-Token', in: 'header', required: true, schema: string };
const error = { description: 'Erro com mensagem em português.', content: json(ref('Erro')) };
const login = shape({ email, senha: password }, ['email', 'senha']);
const account = shape({ nome_jogador: boundedText(30), email, senha_atual: password, nova_senha: password });

function operation(summary, options = {}) {
  const { body, result, status = 200, auth = false, write = false, params = [], tag = 'Jogador' } = options;
  const responses = { [status]: { description: status === 204 ? 'Sem conteúdo.' : 'Sucesso.' }, default: error };
  if (result) responses[status].content = json(result);
  const parameters = [...params, ...(write && auth ? [csrf] : [])];
  return {
    summary, tags: [tag], responses,
    ...(auth && { security: [{ Sessao: [] }] }),
    ...(parameters.length && { parameters }),
    ...(body && { requestBody: { required: true, content: json(body) } }),
  };
}

const level = shape({ numero: id, titulo: boundedText(60), xp_minimo: xp });
const mission = shape({
  id_missao: id, titulo: string, descricao: nullable(string), xp_recompensa: xp, status: string,
});
const share = shape({ token: string, url: string });
const answer = shape({ correta: boolean, status: string, xp_recebido: xp, xp, nivel: level });
const missionPath = '/api/jornadas/{jornada}/missoes/{missao}';
const missionParams = [path('jornada'), path('missao')];
const shareParams = [path('token', string)];
const authOptions = { auth: true };
const change = { auth: true, write: true };
const authTag = { tag: 'Autenticação' };
const admin = { auth: true, tag: 'Administração' };
const adminWrite = { ...admin, write: true };

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'NexaQuest API',
    version: '1.0.0',
    description: 'API do NexaQuest. Respostas de erro usam a propriedade erro. Para editar dados autenticados, envie o cookie de sessão e o token CSRF retornado no login.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { Sessao: { type: 'apiKey', name: 'nexa_sessao', in: 'cookie' } },
    schemas: {
      Erro: shape({ erro: string }, ['erro']),
      Usuario: shape({ id_usuario: id, nome_jogador: string, email, papel: { enum: ['jogador', 'admin'] } }),
      Sessao: shape({ usuario: nullable(ref('Usuario')), csrf: nullable(string) }),
      Conquista: shape({ id_conquista: id, titulo: string, descricao: string, conquistada_em: date }),
      Painel: shape({
        xp, nivel: level, proximo_nivel: nullable(level), missoes_concluidas: integer,
        jornadas: array(shape({
          id_jornada: id, titulo: string, descricao: nullable(string), nivel_minimo: id,
          bloqueada: boolean, concluida: boolean, missoes: array(mission),
          jogos: array(shape({ id_jogo: id, nome: string })),
        })),
        conquistas: array(ref('Conquista')),
      }),
    },
  },
  paths: {
    '/api/saude': { get: operation('Verificar o banco', { result: shape({ status: string }), tag: 'Sistema' }) },
    '/api/auth/sessao': { get: operation('Consultar sessão atual', { ...authTag, result: ref('Sessao') }) },
    '/api/auth/cadastro': { post: operation('Criar conta e abrir sessão', {
      ...authTag, status: 201, result: ref('Sessao'),
      body: shape({ nome: boundedText(30), email, senha: password, cpf: boundedText(14), privacidade: { const: true } },
        ['nome', 'email', 'senha', 'cpf', 'privacidade']),
    }) },
    '/api/auth/login': { post: operation('Autenticar', { ...authTag, body: login, result: ref('Sessao') }) },
    '/api/auth/logout': { post: operation('Encerrar sessão', { ...authTag, ...change, status: 204 }) },
    '/api/usuarios/me': {
      get: operation('Consultar a própria conta', { ...authOptions, result: ref('Usuario') }),
      patch: operation('Editar a própria conta. Alterar o e-mail ou a senha exige a senha atual.', {
        ...change, body: account, result: ref('Usuario'),
      }),
      delete: operation('Excluir a própria conta e seu progresso', {
        ...change, status: 204, body: shape({ senha_atual: password }, ['senha_atual']),
      }),
    },
    '/api/me/painel': { get: operation('Consultar progresso e conquistas', { ...authOptions, result: ref('Painel') }) },
    [missionPath]: { get: operation('Ver a pergunta de uma missão desbloqueada', {
      ...authOptions, params: missionParams,
      result: shape({ ...mission.properties, enunciado: nullable(string), opcoes: array(shape({ id, texto: string })) }),
    }) },
    [`${missionPath}/iniciar`]: { post: operation('Iniciar uma missão', {
      ...change, params: missionParams, result: shape({ status: string }),
    }) },
    [`${missionPath}/responder`]: { post: operation('Validar uma resposta e conceder XP uma vez', {
      ...change, params: missionParams, result: answer, body: shape({ opcao: id }, ['opcao']),
    }) },
    '/api/me/conquistas/{id}/compartilhamentos': { post: operation('Criar ou recuperar o link público de uma conquista', {
      ...change, params: [path('id')], status: 201, result: share,
    }) },
    '/api/me/compartilhamentos/{token}': { delete: operation('Revogar um link próprio', {
      ...change, status: 204, params: shareParams,
    }) },
    '/api/compartilhamentos/{token}': { get: operation('Consultar uma conquista compartilhada', {
      params: shareParams, result: shape({ nome_jogador: string, titulo: string, descricao: string, conquistada_em: date }),
    }) },
    '/api/contatos': { post: operation('Registrar mensagem de contato', {
      tag: 'Contato', status: 201, result: shape({ mensagem: string }),
      body: shape({ nome: boundedText(100), email, mensagem: boundedText(4000) }, ['nome', 'email', 'mensagem']),
    }) },
    '/api/admin/usuarios': { get: operation('Listar usuários', { ...admin, result: array(ref('Usuario')) }) },
    '/api/admin/usuarios/{id}': {
      get: operation('Consultar usuário', { ...admin, params: [path('id')], result: ref('Usuario') }),
      delete: operation('Excluir usuário', { ...adminWrite, params: [path('id')], status: 204 }),
    },
  },
};

openapi.paths['/api/me/conquistas/{id}/compartilhamentos'].post.responses[200] = {
  description: 'Link já existente.', content: json(share),
};

const short = boundedText(30);
const catalog = {
  empresas: ['id_empresa', { nome: short, descricao: short, fk_Jogo_id_jogo: nullable(id) }, ['nome']],
  jogos: ['id_jogo', { nome: short, genero: short, descricao: short, plataforma: short }, ['nome', 'genero', 'plataforma']],
  jornadas: ['id_jornada', {
    titulo: short, descricao: short, nivel_minimo: id, missoes: array(id), jogos: array(id),
  }, ['titulo']],
  missoes: ['id_missao', {
    titulo: short, descricao: short, xp_recompensa: xp, enunciado: boundedText(2000),
    opcoes: {
      ...array(shape({ texto: boundedText(255), correta: boolean }, ['texto', 'correta'])),
      minItems: 2, maxItems: 10, description: 'Exatamente uma opção deve ter correta igual a true.',
    },
  }, ['titulo', 'xp_recompensa', 'enunciado', 'opcoes']],
  niveis: ['numero', level.properties, ['numero', 'titulo', 'xp_minimo']],
  conquistas: ['id_conquista', {
    titulo: boundedText(60), descricao: boundedText(255), missoes_minimas: xp, jornadas_minimas: xp, xp_minimo: xp,
  }, ['titulo']],
};

for (const [resource, [pk, fields, required]] of Object.entries(catalog)) {
  const result = { [pk]: id, ...fields };
  if (resource === 'jornadas') result.fk_Missao_id_missao = nullable(id);
  if (resource === 'missoes') {
    result.enunciado = nullable(fields.enunciado);
    result.opcoes = array(shape({ id_opcao: id, texto: boundedText(255), correta: boolean, ordem: id }));
  }
  const entry = shape(result);
  const publicEntry = resource === 'missoes'
    ? shape({ id_missao: id, titulo: short, descricao: nullable(short), xp_recompensa: xp }) : entry;
  const base = `/api/${resource}`;
  const adminBase = `/api/admin/${resource}`;
  const params = [path('id')];
  openapi.paths[base] = { get: operation(`Listar ${resource}`, { tag: 'Catálogo', result: array(publicEntry) }) };
  openapi.paths[`${base}/{id}`] = { get: operation(`Consultar ${resource} por ID`, { tag: 'Catálogo', params, result: publicEntry }) };
  openapi.paths[adminBase] = {
    get: operation(`Listar ${resource}`, { ...admin, result: array(entry) }),
    post: operation(`Criar registro em ${resource}`, { ...adminWrite, status: 201, body: shape(fields, required), result: entry }),
  };
  const { [pk]: _key, ...editable } = fields;
  const update = operation(`Editar registro em ${resource}`, { ...adminWrite, params, body: shape(editable), result: entry });
  openapi.paths[`${adminBase}/{id}`] = {
    get: operation(`Consultar ${resource} por ID`, { ...admin, params, result: entry }),
    patch: update,
    put: update,
    delete: operation(`Excluir registro em ${resource}`, { ...adminWrite, params, status: 204 }),
  };
}
