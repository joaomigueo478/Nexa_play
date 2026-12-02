import mysql from 'mysql2/promise';

const engine = process.env.DB_ENGINE || 'mysql';
if (!['mysql', 'tidb'].includes(engine)) {
  throw new Error('DB_ENGINE deve ser mysql ou tidb.');
}

export const database = process.env.DB_NAME || 'nexa_play';
if (!/^[A-Za-z0-9_]{1,64}$/.test(database)) {
  throw new Error('DB_NAME deve ter até 64 letras, números ou sublinhados.');
}

export const connectionOptions = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database,
  charset: 'utf8mb4',
  timezone: 'Z',
  ...(process.env.DB_TLS === 'true' && {
    ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true, verifyIdentity: true },
  }),
};

export const pool = mysql.createPool({ ...connectionOptions, connectionLimit: 10 });

export async function sql(connection, statement, params = []) {
  const [result] = await connection.execute(statement, params);
  return result;
}

export async function lockSequence(connection, table) {
  const [row] = await sql(connection, 'SELECT entidade FROM Sequencia WHERE entidade = ? FOR UPDATE', [table]);
  if (!row) throw new Error(`Sequência não configurada para ${table}.`);
}

export async function nextId(connection, table, key) {
  const [sequence] = await sql(connection, 'SELECT ultimo_id FROM Sequencia WHERE entidade = ? FOR UPDATE', [table]);
  const [row] = await sql(connection, `SELECT COALESCE(MAX(${key}), 0) AS maior_id FROM ${table}`);
  if (!sequence) throw new Error(`Sequência não configurada para ${table}.`);
  const id = Math.max(sequence.ultimo_id, row.maior_id) + 1;
  if (id > 2147483647) throw new Error(`Limite de identificadores atingido para ${table}.`);
  await sql(connection, 'UPDATE Sequencia SET ultimo_id = ? WHERE entidade = ?', [id, table]);
  return id;
}

export async function transaction(operation, { readOnly = false } = {}) {
  const connection = await pool.getConnection();
  try {
    // No TiDB, leituras após uma trava precisam enxergar a transação concorrente recém-confirmada.
    if (engine === 'tidb' && !readOnly) {
      await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    }
    await connection.beginTransaction();
    const result = await operation(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
