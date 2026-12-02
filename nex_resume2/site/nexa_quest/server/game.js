import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { requireUser } from './auth.js';
import { pool, sql, transaction } from './db.js';
import { HttpError, integer, object } from './http.js';

export const journeyMissions = `
  SELECT id_jornada, id_missao, ordem FROM Jornada_Missao
  UNION ALL
  SELECT j.id_jornada, j.fk_Missao_id_missao, 1
  FROM Jornada j
  LEFT JOIN Jornada_Configuracao jc ON jc.id_jornada = j.id_jornada
  WHERE jc.id_jornada IS NULL AND j.fk_Missao_id_missao IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM Jornada_Missao jm WHERE jm.id_jornada = j.id_jornada)
`;

const finished = "(p.concluida_em IS NOT NULL OR LOWER(TRIM(p.status)) IN ('concluida', 'concluída', 'concluido', 'concluído', 'completed'))";

export function reward(value) {
  const digits = String(value ?? '').trim().match(/^(\d+)(?:\s*XP)?$/i);
  return digits ? Math.min(Number(digits[1]), 2147483647) : 0;
}

function progressStatus(row) {
  if (row.completa) return 'concluida';
  return row.status != null || row.iniciada_em != null ? 'em_andamento' : 'pendente';
}

async function totals(connection, id) {
  const rows = await sql(connection, `
    SELECT m.xp_recompensa, pr.xp_recebido
    FROM Progresso_Usuario p
    JOIN Missao m ON m.id_missao = p.id_missao
    LEFT JOIN Progresso_Recompensa pr ON pr.id_usuario = p.id_usuario AND pr.id_missao = p.id_missao
    WHERE p.id_usuario = ? AND ${finished}
  `, [id]);
  const xp = rows.reduce((sum, row) => sum + (row.xp_recebido ?? reward(row.xp_recompensa)), 0);
  const levels = await sql(connection, 'SELECT numero, titulo, xp_minimo FROM Nivel ORDER BY xp_minimo, numero');
  const next = levels.findIndex((level) => level.xp_minimo > xp);
  const nivel = levels.at(next === -1 ? -1 : next - 1);
  if (!nivel || nivel.xp_minimo > xp) throw new Error('Nível inicial não configurado.');
  return { xp, nivel, proximo_nivel: next === -1 ? null : levels[next], missoes_concluidas: rows.length };
}

async function journeyRows(connection, id, level) {
  const rows = await sql(connection, `
    SELECT j.id_jornada, j.titulo, j.descricao, COALESCE(jc.nivel_minimo, 1) AS nivel_minimo,
      m.id_missao, m.titulo AS titulo_missao, m.descricao AS descricao_missao, m.xp_recompensa,
      p.status, p.iniciada_em, ${finished} AS completa
    FROM Jornada j
    LEFT JOIN Jornada_Configuracao jc ON jc.id_jornada = j.id_jornada
    LEFT JOIN (${journeyMissions}) jm ON jm.id_jornada = j.id_jornada
    LEFT JOIN Missao m ON m.id_missao = jm.id_missao
    LEFT JOIN Progresso_Usuario p ON p.id_missao = jm.id_missao AND p.id_usuario = ?
    ORDER BY j.id_jornada, jm.ordem, m.id_missao
  `, [id]);
  const games = await sql(connection, `
    SELECT t.FK_Jornada_id_jornada AS id_jornada, g.id_jogo, g.nome
    FROM TEM t JOIN Jogo g ON g.id_jogo = t.FK_Jogo_id_jogo ORDER BY g.id_jogo
  `);
  const journeys = new Map();
  for (const row of rows) {
    if (!journeys.has(row.id_jornada)) {
      journeys.set(row.id_jornada, {
        id_jornada: row.id_jornada,
        titulo: row.titulo,
        descricao: row.descricao,
        nivel_minimo: row.nivel_minimo,
        bloqueada: level < row.nivel_minimo,
        jogos: [],
        missoes: [],
      });
    }
    if (row.id_missao != null) {
      journeys.get(row.id_jornada).missoes.push({
        id_missao: row.id_missao,
        titulo: row.titulo_missao,
        descricao: row.descricao_missao,
        xp_recompensa: reward(row.xp_recompensa),
        status: progressStatus(row),
      });
    }
  }
  for (const { id_jornada, ...game } of games) journeys.get(id_jornada)?.jogos.push(game);
  return [...journeys.values()].map((journey) => ({
    ...journey,
    concluida: journey.missoes.length > 0 && journey.missoes.every((mission) => mission.status === 'concluida'),
  }));
}

async function unlockBadges(connection, id, stats) {
  const [completed] = await sql(connection, `
    SELECT COUNT(*) AS total FROM (
      SELECT jm.id_jornada
      FROM (${journeyMissions}) jm
      LEFT JOIN Progresso_Usuario p ON p.id_missao = jm.id_missao AND p.id_usuario = ?
      GROUP BY jm.id_jornada
      HAVING SUM(CASE WHEN ${finished} THEN 1 ELSE 0 END) = COUNT(*)
    ) jornadas_concluidas
  `, [id]);
  await sql(connection, `
    INSERT INTO Usuario_Conquista (id_usuario, id_conquista, conquistada_em)
    SELECT ?, c.id_conquista, UTC_TIMESTAMP() FROM Conquista c
    WHERE c.missoes_minimas <= ? AND c.jornadas_minimas <= ? AND c.xp_minimo <= ?
      AND NOT EXISTS (
        SELECT 1 FROM Usuario_Conquista uc WHERE uc.id_usuario = ? AND uc.id_conquista = c.id_conquista
      )
  `, [id, stats.missoes_concluidas, completed.total, stats.xp, id]);
}

async function lockUser(connection, id) {
  const [user] = await sql(connection, 'SELECT id_usuario FROM Usuario WHERE id_usuario = ? FOR UPDATE', [id]);
  if (!user) throw new HttpError(401, 'Entre na sua conta para continuar.');
}

export const playerRouter = Router();
playerRouter.use(requireUser);

playerRouter.get('/painel', async (request, response) => {
  const id = request.auth.usuario.id_usuario;
  const panel = await transaction(async (connection) => {
    const stats = await totals(connection, id);
    const jornadas = await journeyRows(connection, id, stats.nivel.numero);
    const conquistas = await sql(connection, `
      SELECT c.id_conquista, c.titulo, c.descricao, uc.conquistada_em
      FROM Usuario_Conquista uc JOIN Conquista c ON c.id_conquista = uc.id_conquista
      WHERE uc.id_usuario = ? ORDER BY uc.conquistada_em, c.id_conquista
    `, [id]);
    return { ...stats, jornadas, conquistas };
  }, { readOnly: true });
  response.json(panel);
});

function shareToken(value) {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new HttpError(404, 'Compartilhamento não encontrado.');
  return value;
}

playerRouter.post('/conquistas/:id/compartilhamentos', async (request, response) => {
  const id = integer(request.params.id, 'Conquista');
  const userId = request.auth.usuario.id_usuario;
  const result = await transaction(async (connection) => {
    await lockUser(connection, userId);
    const [badge] = await sql(connection, 'SELECT id_conquista FROM Usuario_Conquista WHERE id_usuario = ? AND id_conquista = ?', [userId, id]);
    if (!badge) throw new HttpError(404, 'Conquista não encontrada para esta conta.');
    const [existing] = await sql(connection, 'SELECT token FROM Compartilhamento WHERE id_usuario = ? AND id_conquista = ?', [userId, id]);
    if (existing) return { token: existing.token, created: false };
    const token = randomBytes(32).toString('hex');
    await sql(connection, `
      INSERT INTO Compartilhamento (token, id_usuario, id_conquista, criado_em) VALUES (?, ?, ?, UTC_TIMESTAMP())
    `, [token, userId, id]);
    return { token, created: true };
  });
  response.status(result.created ? 201 : 200).json({
    token: result.token, url: `/conquista.html?token=${result.token}`,
  });
});

playerRouter.delete('/compartilhamentos/:token', async (request, response) => {
  const token = shareToken(request.params.token);
  const result = await sql(pool, 'DELETE FROM Compartilhamento WHERE token = ? AND id_usuario = ?', [
    token, request.auth.usuario.id_usuario,
  ]);
  if (!result.affectedRows) throw new HttpError(404, 'Compartilhamento não encontrado.');
  response.status(204).end();
});

export async function publicShare(request, response) {
  const [achievement] = await sql(pool, `
    SELECT u.nome_jogador, c.titulo, c.descricao, uc.conquistada_em
    FROM Compartilhamento s
    JOIN Usuario_Conquista uc ON uc.id_usuario = s.id_usuario AND uc.id_conquista = s.id_conquista
    JOIN Usuario u ON u.id_usuario = s.id_usuario
    JOIN Conquista c ON c.id_conquista = s.id_conquista
    WHERE s.token = ?
  `, [shareToken(request.params.token)]);
  if (!achievement) throw new HttpError(404, 'Compartilhamento não encontrado.');
  response.json(achievement);
}

async function loadMission(connection, id, params) {
  const jornada = integer(params.jornada, 'Jornada');
  const missao = integer(params.missao, 'Missão');
  const stats = await totals(connection, id);
  const [mission] = await sql(connection, `
    SELECT m.id_missao, m.titulo, m.descricao, m.xp_recompensa, mc.enunciado,
      COALESCE(jc.nivel_minimo, 1) AS nivel_minimo, p.status, p.iniciada_em, ${finished} AS completa
    FROM (${journeyMissions}) jm JOIN Missao m ON m.id_missao = jm.id_missao
    LEFT JOIN Jornada_Configuracao jc ON jc.id_jornada = jm.id_jornada
    LEFT JOIN Missao_Configuracao mc ON mc.id_missao = m.id_missao
    LEFT JOIN Progresso_Usuario p ON p.id_missao = jm.id_missao AND p.id_usuario = ?
    WHERE jm.id_jornada = ? AND jm.id_missao = ?
  `, [id, jornada, missao]);
  if (!mission) throw new HttpError(404, 'Missão não encontrada nesta jornada.');
  if (stats.nivel.numero < mission.nivel_minimo) throw new HttpError(403, 'Suba de nível para desbloquear esta jornada.');
  return { ...mission, xp_recompensa: reward(mission.xp_recompensa), status: progressStatus(mission) };
}

export const missionRouter = Router();

missionRouter.get('/:jornada/missoes/:missao', requireUser, async (request, response) => {
  const id = request.auth.usuario.id_usuario;
  const detail = await transaction(async (connection) => {
    const { id_missao, titulo, descricao, xp_recompensa, enunciado, status } = await loadMission(connection, id, request.params);
    const opcoes = await sql(connection, 'SELECT id_opcao AS id, texto FROM Missao_Opcao WHERE id_missao = ? ORDER BY ordem', [id_missao]);
    return { id_missao, titulo, descricao, xp_recompensa, enunciado, status, opcoes };
  }, { readOnly: true });
  response.json(detail);
});

async function checkPlayable(connection, mission) {
  const [option] = await sql(connection, 'SELECT id_opcao FROM Missao_Opcao WHERE id_missao = ? AND correta = 1 LIMIT 1', [mission.id_missao]);
  if (!mission.enunciado || !option) throw new HttpError(409, 'Esta missão ainda está em preparação.');
}

missionRouter.post('/:jornada/missoes/:missao/iniciar', requireUser, async (request, response) => {
  const id = request.auth.usuario.id_usuario;
  const status = await transaction(async (connection) => {
    await lockUser(connection, id);
    const mission = await loadMission(connection, id, request.params);
    if (mission.status === 'concluida') return mission.status;
    await checkPlayable(connection, mission);
    await sql(connection, `
      INSERT INTO Progresso_Usuario (id_usuario, id_missao, status, iniciada_em)
      VALUES (?, ?, 'em_andamento', UTC_TIMESTAMP())
      ON DUPLICATE KEY UPDATE status = 'em_andamento', iniciada_em = COALESCE(iniciada_em, UTC_TIMESTAMP())
    `, [id, mission.id_missao]);
    return 'em_andamento';
  });
  response.json({ status });
});

missionRouter.post('/:jornada/missoes/:missao/responder', requireUser, async (request, response) => {
  const id = request.auth.usuario.id_usuario;
  const optionId = integer(object(request.body).opcao, 'Opção');
  const result = await transaction(async (connection) => {
    await lockUser(connection, id);
    const mission = await loadMission(connection, id, request.params);
    if (mission.status === 'concluida') return { correta: true, status: mission.status, xp_recebido: 0 };
    if (mission.status !== 'em_andamento') throw new HttpError(409, 'Inicie a missão antes de responder.');
    const [option] = await sql(connection, 'SELECT correta FROM Missao_Opcao WHERE id_missao = ? AND id_opcao = ?', [mission.id_missao, optionId]);
    if (!option) throw new HttpError(400, 'Selecione uma opção desta missão.');
    if (!option.correta) return { correta: false, status: 'em_andamento', xp_recebido: 0 };
    await sql(connection, `
      UPDATE Progresso_Usuario SET status = 'concluida', concluida_em = UTC_TIMESTAMP()
      WHERE id_usuario = ? AND id_missao = ?
    `, [id, mission.id_missao]);
    await sql(connection, 'INSERT INTO Progresso_Recompensa (id_usuario, id_missao, xp_recebido) VALUES (?, ?, ?)', [
      id, mission.id_missao, mission.xp_recompensa,
    ]);
    const stats = await totals(connection, id);
    await unlockBadges(connection, id, stats);
    return { correta: true, status: 'concluida', xp_recebido: mission.xp_recompensa, xp: stats.xp, nivel: stats.nivel };
  });
  response.json(result);
});
