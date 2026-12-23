// Funções auxiliares compartilhadas pelas rotas.
import crypto from 'node:crypto';

// Corpo JSON da requisição como objeto (ou {} se ausente/inválido).
export const body = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) && !Buffer.isBuffer(req.body) ? req.body : {});

export const str = v => (v === undefined || v === null ? '' : String(v));

// Verdadeiro/falso no mesmo sentido do Python (listas/objetos vazios, 0 e '' são falsos).
export function truthy(v) {
  if (v === undefined || v === null || v === false || v === 0 || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return Object.keys(v).length > 0;
  return true;
}

export const orNull = v => (truthy(v) ? v : null);

// Converte para inteiro como int() do Python; lança erro se o valor não for inteiro válido.
export function pyInt(v) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  throw new TypeError(`Valor inteiro inválido: ${v}`);
}

// Como pyInt, mas devolve null em vez de lançar erro.
export function toInt(v) {
  try { return pyInt(v); } catch { return null; }
}

export function isConstraintError(err) {
  return Boolean(err) && ((err.errcode & 0xff) === 19 || /constraint failed/i.test(err.message || ''));
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');

// Envia 403 e devolve true se o usuário logado não for administrador.
export function denyIfNotAdmin(req, res) {
  if (req.session.role !== 'admin') {
    res.status(403).json({ error: 'Apenas administradores podem acessar esta área.' });
    return true;
  }
  return false;
}

// Equivalente a session.clear() do Flask, mantendo o cookie de sessão ativo.
export function clearSession(req) {
  for (const key of Object.keys(req.session)) delete req.session[key];
}

// Encapsula handlers para que exceções virem resposta 500 em JSON.
export const handler = fn => (req, res, next) => {
  try { fn(req, res, next); } catch (err) { next(err); }
};
