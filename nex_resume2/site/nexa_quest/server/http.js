export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Envie um objeto JSON.');
  }
  return value;
}

export function text(value, name, max, { min = 1, trim = true } = {}) {
  const result = typeof value === 'string' && trim ? value.trim() : value;
  const size = typeof result === 'string' ? [...result].length : 0;
  if (typeof result !== 'string' || size < min || size > max) {
    throw new HttpError(400, `${name} deve ter entre ${min} e ${max} caracteres.`);
  }
  return result;
}

export function integer(value, name, min = 1, max = 2147483647) {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new HttpError(400, `${name} deve ser um inteiro entre ${min} e ${max}.`);
  }
  return parsed;
}

export function normalizeEmail(value) {
  const email = text(value, 'E-mail', 100).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Informe um e-mail válido.');
  }
  return email;
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) return next(error);
  if (error instanceof HttpError) {
    return response.status(error.status).json({ erro: error.message });
  }
  if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    return response.status(error.status).json({ erro: 'Corpo da requisição inválido ou grande demais.' });
  }
  if (error.code === 'ER_DUP_ENTRY') {
    return response.status(409).json({ erro: 'Já existe um registro com esses dados.' });
  }
  if (error.code === 'ER_ROW_IS_REFERENCED_2' || error.code === 'ER_NO_REFERENCED_ROW_2') {
    return response.status(409).json({ erro: 'A operação conflita com registros relacionados.' });
  }
  if (error.status === 404) {
    return response.status(404).json({ erro: 'Página ou recurso não encontrado.' });
  }
  if (error.code) console.error('Erro interno:', error.code);
  else console.error(error);
  return response.status(500).json({ erro: 'Não foi possível concluir a operação. Tente novamente.' });
}
