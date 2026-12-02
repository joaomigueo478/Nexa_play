import { Router } from 'express';
import { requireAdmin, requireUser } from './auth.js';
import { lockSequence, nextId, sql, transaction } from './db.js';
import { journeyMissions, reward } from './game.js';
import { HttpError, integer, object, text } from './http.js';

const shortText = (label) => (value) => text(value, label, 30);
const description = (max) => (value) => text(value, 'Descrição', max, { min: 0 });
const count = (label) => (value) => integer(value, label, 0);
const title = shortText('Título');
const name = shortText('Nome');

const resources = {
  empresas: {
    table: 'Empresa', key: 'id_empresa', sequence: true,
    fields: {
      nome: name, descricao: description(30),
      fk_Jogo_id_jogo: (value) => value === null ? null : integer(value, 'Jogo'),
    },
    required: ['nome'],
    defaults: { descricao: '', fk_Jogo_id_jogo: null },
  },
  jogos: {
    table: 'Jogo', key: 'id_jogo', sequence: true,
    fields: {
      nome: name, descricao: description(30), genero: shortText('Gênero'), plataforma: shortText('Plataforma'),
    },
    required: ['nome', 'genero', 'plataforma'],
    defaults: { descricao: '' },
  },
  jornadas: {
    table: 'Jornada', key: 'id_jornada', sequence: true,
    fields: { titulo: title, descricao: description(30) },
    extras: {
      nivel_minimo: (value) => integer(value, 'Nível mínimo'),
      missoes: (value) => identifiers(value, 'Missões'),
      jogos: (value) => identifiers(value, 'Jogos'),
    },
    required: ['titulo'],
    defaults: { descricao: '', nivel_minimo: 1, missoes: [], jogos: [] },
  },
  missoes: {
    table: 'Missao', key: 'id_missao', sequence: true,
    fields: { titulo: title, descricao: description(30), xp_recompensa: count('XP da missão') },
    extras: {
      enunciado: (value) => text(value, 'Enunciado', 2000),
      opcoes: validateOptions,
    },
    required: ['titulo', 'xp_recompensa', 'enunciado', 'opcoes'],
    defaults: { descricao: '' },
  },
  niveis: {
    table: 'Nivel', key: 'numero',
    fields: { titulo: (value) => text(value, 'Título', 60), xp_minimo: count('XP mínimo') },
    required: ['numero', 'titulo', 'xp_minimo'],
  },
  conquistas: {
    table: 'Conquista', key: 'id_conquista',
    fields: {
      titulo: (value) => text(value, 'Título', 60), descricao: description(255),
      missoes_minimas: count('Missões mínimas'), jornadas_minimas: count('Jornadas mínimas'),
      xp_minimo: count('XP mínimo'),
    },
    required: ['titulo'],
    defaults: { descricao: '', missoes_minimas: 0, jornadas_minimas: 0, xp_minimo: 0 },
  },
};

function identifiers(value, label) {
  if (!Array.isArray(value) || value.length > 100) {
    throw new HttpError(400, `${label} deve ser uma lista de até 100 identificadores.`);
  }
  const ids = value.map((id) => integer(id, label));
  if (new Set(ids).size !== ids.length) {
    throw new HttpError(400, `${label} contém identificadores repetidos.`);
  }
  return ids;
}

function validateOptions(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 10) {
    throw new HttpError(400, 'A missão deve ter entre 2 e 10 opções.');
  }
  const options = value.map((item) => {
    const option = object(item);
    if (typeof option.correta !== 'boolean' || Object.keys(option).some((key) => !['texto', 'correta'].includes(key))) {
      throw new HttpError(400, 'Cada opção deve conter texto e o indicador correto.');
    }
    return { texto: text(option.texto, 'Opção', 255), correta: option.correta };
  });
  if (options.filter((option) => option.correta).length !== 1) {
    throw new HttpError(400, 'A missão deve ter exatamente uma opção correta.');
  }
  if (new Set(options.map((option) => option.texto.toLowerCase())).size !== options.length) {
    throw new HttpError(400, 'As opções da missão devem ser diferentes.');
  }
  return options;
}

function validate(resource, body, creating) {
  const input = object(body);
  const fields = { ...resource.fields, ...resource.extras };
  if (creating && resource === resources.niveis) {
    fields.numero = (value) => integer(value, 'Número do nível');
  }
  for (const field of Object.keys(input)) {
    if (!Object.hasOwn(fields, field)) throw new HttpError(400, `Campo desconhecido: ${field}.`);
  }
  if (creating) {
    for (const field of resource.required) {
      if (!Object.hasOwn(input, field)) throw new HttpError(400, `Informe o campo ${field}.`);
    }
  } else if (Object.keys(input).length === 0) {
    throw new HttpError(400, 'Informe os campos a atualizar.');
  }
  const values = creating ? { ...resource.defaults } : {};
  for (const [field, value] of Object.entries(input)) values[field] = fields[field](value);
  return values;
}

async function addRelations(connection, rows, id, kind) {
  const journeys = kind === 'jornadas';
  const key = journeys ? 'id_jornada' : 'id_missao';
  const byId = new Map(rows.map((row) => [row[key], row]));
  const params = id === undefined ? [] : [id];
  const where = id === undefined ? '' : `WHERE ${key} = ?`;
  if (journeys) {
    for (const row of rows) Object.assign(row, { missoes: [], jogos: [] });
    const missionLinks = await sql(connection, `
      SELECT id_jornada, id_missao FROM (${journeyMissions}) jm ${where}
      ORDER BY id_jornada, ordem, id_missao
    `, params);
    for (const link of missionLinks) byId.get(link.id_jornada)?.missoes.push(link.id_missao);

    const gameLinks = await sql(connection, `
      SELECT id_jornada, id_jogo FROM (
        SELECT FK_Jornada_id_jornada AS id_jornada, FK_Jogo_id_jogo AS id_jogo FROM TEM
      ) jogos ${where} ORDER BY id_jornada, id_jogo
    `, params);
    for (const link of gameLinks) byId.get(link.id_jornada)?.jogos.push(link.id_jogo);
  } else {
    for (const row of rows) row.opcoes = [];
    const options = await sql(connection, `
      SELECT id_missao, id_opcao, texto, correta, ordem FROM Missao_Opcao ${where}
      ORDER BY id_missao, ordem, id_opcao
    `, params);
    for (const { id_missao, correta, ...option } of options) {
      byId.get(id_missao)?.opcoes.push({ ...option, correta: Boolean(correta) });
    }
  }
}

async function catalogRows(connection, resource, id, admin = false) {
  const { table, key } = resource;
  const where = id === undefined ? '' : `WHERE r.${key} = ?`;
  let extras = '';
  let join = '';
  if (resource === resources.jornadas) {
    extras = ', COALESCE(c.nivel_minimo, 1) AS nivel_minimo';
    join = 'LEFT JOIN Jornada_Configuracao c ON c.id_jornada = r.id_jornada';
  }
  if (resource === resources.missoes && admin) {
    extras = ', c.enunciado';
    join = 'LEFT JOIN Missao_Configuracao c ON c.id_missao = r.id_missao';
  }
  const rows = await sql(connection, `
    SELECT r.*${extras} FROM ${table} r ${join} ${where} ORDER BY r.${key}
  `, id === undefined ? [] : [id]);
  if (resource === resources.jornadas) await addRelations(connection, rows, id, 'jornadas');
  if (resource === resources.missoes) {
    for (const row of rows) row.xp_recompensa = reward(row.xp_recompensa);
    if (admin) await addRelations(connection, rows, id, 'missoes');
  }
  return rows;
}

async function catalogRecord(connection, resource, id, admin) {
  const [row] = await catalogRows(connection, resource, id, admin);
  if (!row) throw new HttpError(404, 'Registro não encontrado.');
  return row;
}

async function replaceMissionLinks(connection, id, missions) {
  await sql(connection, 'DELETE FROM Jornada_Missao WHERE id_jornada = ?', [id]);
  for (const [index, mission] of missions.entries()) {
    await sql(connection, 'INSERT INTO Jornada_Missao (id_jornada, id_missao, ordem) VALUES (?, ?, ?)', [
      id, mission, index + 1,
    ]);
  }
}

async function saveJourney(connection, id, values, current) {
  if (values.missoes !== undefined) {
    await replaceMissionLinks(connection, id, values.missoes);
  } else if (values.nivel_minimo !== undefined) {
    const [config] = await sql(connection, 'SELECT id_jornada FROM Jornada_Configuracao WHERE id_jornada = ?', [id]);
    if (!config && current.missoes.length) {
      await replaceMissionLinks(connection, id, current.missoes);
    }
  }
  if (values.nivel_minimo !== undefined) {
    await sql(connection, `
      INSERT INTO Jornada_Configuracao (id_jornada, nivel_minimo) VALUES (?, ?)
      ON DUPLICATE KEY UPDATE nivel_minimo = ?
    `, [id, values.nivel_minimo, values.nivel_minimo]);
  }
  if (values.jogos !== undefined) {
    await sql(connection, 'DELETE FROM TEM WHERE FK_Jornada_id_jornada = ?', [id]);
    for (const game of values.jogos) {
      await sql(connection, 'INSERT INTO TEM (FK_Jornada_id_jornada, FK_Jogo_id_jogo) VALUES (?, ?)', [id, game]);
    }
  }
}

async function saveMission(connection, id, values, current) {
  if (values.enunciado !== undefined) {
    await sql(connection, `
      INSERT INTO Missao_Configuracao (id_missao, enunciado) VALUES (?, ?)
      ON DUPLICATE KEY UPDATE enunciado = ?
    `, [id, values.enunciado, values.enunciado]);
  }
  if (values.opcoes !== undefined) {
    if (values.enunciado === undefined && !current?.enunciado) {
      throw new HttpError(400, 'Informe o enunciado antes de cadastrar as opções.');
    }
    await sql(connection, 'DELETE FROM Missao_Opcao WHERE id_missao = ?', [id]);
    for (const [index, option] of values.opcoes.entries()) {
      await sql(connection, 'INSERT INTO Missao_Opcao (id_missao, texto, correta, ordem) VALUES (?, ?, ?, ?)', [
        id, option.texto, option.correta, index + 1,
      ]);
    }
  }
}

async function validateLevel(connection, number, xp) {
  const rows = await sql(connection, 'SELECT numero, xp_minimo FROM Nivel ORDER BY numero FOR UPDATE');
  if ((number === 1 && xp !== 0) || rows.some((row) => (
    (row.numero < number && row.xp_minimo >= xp) || (row.numero > number && row.xp_minimo <= xp)
  ))) {
    throw new HttpError(400, 'O primeiro nível começa em zero XP e cada nível exige mais XP que o anterior.');
  }
}

async function saveCatalog(connection, resource, values, id) {
  const { table, key } = resource;
  const creating = id === undefined;
  let current;
  if (resource === resources.niveis) {
    await sql(connection, 'SELECT numero FROM Nivel WHERE numero = 1 FOR UPDATE');
  }
  if (creating && resource.sequence) {
    await lockSequence(connection, table);
    id = await nextId(connection, table, key);
  }
  if (creating && resource === resources.niveis) id = values.numero;
  if (!creating) {
    const [row] = await sql(connection, `SELECT ${key} FROM ${table} WHERE ${key} = ? FOR UPDATE`, [id]);
    if (!row) throw new HttpError(404, 'Registro não encontrado.');
    if (resource === resources.jornadas || resource === resources.missoes) {
      current = await catalogRecord(connection, resource, id, true);
    }
  }
  if (resource === resources.niveis && values.xp_minimo !== undefined) {
    await validateLevel(connection, id, values.xp_minimo);
  }
  const fields = Object.fromEntries(Object.keys(resource.fields)
    .filter((field) => Object.hasOwn(values, field))
    .map((field) => [field, values[field]]));
  if (resource === resources.jornadas && values.missoes !== undefined) {
    fields.fk_Missao_id_missao = values.missoes[0] ?? null;
  }
  if (creating) {
    if (id !== undefined) fields[key] = id;
    const columns = Object.keys(fields);
    const result = await sql(connection, `
      INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
    `, Object.values(fields));
    id ??= result.insertId;
  } else if (Object.keys(fields).length) {
    await sql(connection, `
      UPDATE ${table} SET ${Object.keys(fields).map((column) => `${column} = ?`).join(', ')} WHERE ${key} = ?
    `, [...Object.values(fields), id]);
  }
  if (resource === resources.jornadas) await saveJourney(connection, id, values, current);
  if (resource === resources.missoes) await saveMission(connection, id, values, current);
  return catalogRecord(connection, resource, id, true);
}

async function deleteCatalog(connection, resource, id) {
  const { table, key } = resource;
  if (resource === resources.niveis && id === 1) {
    throw new HttpError(409, 'O nível inicial é obrigatório.');
  }
  const [row] = await sql(connection, `SELECT ${key} FROM ${table} WHERE ${key} = ? FOR UPDATE`, [id]);
  if (!row) throw new HttpError(404, 'Registro não encontrado.');
  if (resource === resources.jornadas) {
    await sql(connection, 'DELETE FROM TEM WHERE FK_Jornada_id_jornada = ?', [id]);
  }
  if (resource === resources.missoes) {
    const [link] = await sql(connection, 'SELECT id_jornada FROM Jornada_Missao WHERE id_missao = ? LIMIT 1', [id]);
    if (link) throw new HttpError(409, 'Remova a missão das jornadas vinculadas para excluí-la.');
  }
  await sql(connection, `DELETE FROM ${table} WHERE ${key} = ?`, [id]);
}

export const publicCatalog = Router();
export const adminCatalog = Router();

for (const [name, resource] of Object.entries(resources)) {
  const listRoute = `/${name}`;
  const detailRoute = `${listRoute}/:id`;
  const admin = [requireUser, requireAdmin];

  publicCatalog.get(listRoute, async (_request, response) => {
    response.json(await transaction((connection) => catalogRows(connection, resource), { readOnly: true }));
  });
  publicCatalog.get(detailRoute, async (request, response) => {
    const id = integer(request.params.id, 'Identificador');
    response.json(await transaction((connection) => catalogRecord(connection, resource, id, false), { readOnly: true }));
  });
  adminCatalog.get(listRoute, ...admin, async (_request, response) => {
    response.json(await transaction((connection) => catalogRows(connection, resource, undefined, true), { readOnly: true }));
  });
  adminCatalog.get(detailRoute, ...admin, async (request, response) => {
    const id = integer(request.params.id, 'Identificador');
    response.json(await transaction((connection) => catalogRecord(connection, resource, id, true), { readOnly: true }));
  });
  adminCatalog.post(listRoute, ...admin, async (request, response) => {
    const values = validate(resource, request.body, true);
    const result = await transaction((connection) => saveCatalog(connection, resource, values));
    response.location(`/api/admin/${name}/${result[resource.key]}`).status(201).json(result);
  });

  async function update(request, response) {
    const id = integer(request.params.id, 'Identificador');
    const values = validate(resource, request.body, false);
    response.json(await transaction((connection) => saveCatalog(connection, resource, values, id)));
  }

  adminCatalog.patch(detailRoute, ...admin, update);
  adminCatalog.put(detailRoute, ...admin, update);
  adminCatalog.delete(detailRoute, ...admin, async (request, response) => {
    const id = integer(request.params.id, 'Identificador');
    await transaction((connection) => deleteCatalog(connection, resource, id));
    response.status(204).end();
  });
}
