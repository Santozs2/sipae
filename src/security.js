// Middlewares globais: proteção de rotas (sessão + CSRF) e gravação de auditoria.
import { IS_PRODUCTION, REMOVAL_LOCK_MS, REMOVAL_MAX_ATTEMPTS, REMOVAL_WINDOW_MS } from './config.js';
import { get, run } from './db.js';
import { checkPasswordHash } from './passwords.js';
import { body, clearSession } from './utils.js';

// Caminhos acessíveis sem sessão autenticada (além de /static/).
const PUBLIC_PATHS = new Set(['/login', '/healthz', '/api/auth-state', '/api/login', '/api/setup']);
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Toda remoção exige a senha do usuário logado. Além dos DELETE, cobre a remoção de
// vínculos, feita com PUT /api/vinculos enviando a lista de unidades vazia.
// Tentativas de senha de remocao por usuario, em memoria. Zera ao acertar e
// tambem depois de REMOVAL_WINDOW_MS sem novas falhas.
const removalAttempts = new Map();

function lockRemaining(userId) {
  const e = removalAttempts.get(userId);
  if (!e) return 0;
  const left = e.lockedUntil - Date.now();
  if (left > 0) return left;
  if (e.lockedUntil || Date.now() - e.lastFail > REMOVAL_WINDOW_MS) removalAttempts.delete(userId);
  return 0;
}

function registerFailure(userId) {
  const prev = removalAttempts.get(userId);
  const fails = (prev && Date.now() - prev.lastFail <= REMOVAL_WINDOW_MS ? prev.fails : 0) + 1;
  const locked = fails >= REMOVAL_MAX_ATTEMPTS;
  removalAttempts.set(userId, { fails: locked ? 0 : fails, lastFail: Date.now(), lockedUntil: locked ? Date.now() + REMOVAL_LOCK_MS : 0 });
  return { locked, restantes: REMOVAL_MAX_ATTEMPTS - fails };
}

function esperaTexto(ms) {
  const seg = Math.ceil(ms / 1000);
  if (seg < 60) return `${seg} segundo${seg === 1 ? '' : 's'}`;
  const min = Math.ceil(seg / 60);
  return `${min} minuto${min === 1 ? '' : 's'}`;
}

// Trocar o ano letivo também exige a senha do usuário logado.
const isYearChange = req => req.method === 'PUT' && req.path === '/api/ano-letivo';

function isRemoval(req) {
  if (req.method === 'DELETE') return true;
  if (req.method === 'PUT' && req.path === '/api/vinculos') {
    const ids = body(req).unidade_ids;
    return Array.isArray(ids) && ids.length === 0;
  }
  return false;
}

const AUDIT_IGNORED_PATHS = new Set(['/api/auth-state', '/api/login', '/api/setup', '/api/logout']);
const AUDIT_ENTITY_NAMES = { docentes: 'Docente', cursos: 'Curso', unidades: 'Unidade curricular', turmas: 'Turma', ambientes: 'Ambiente', alocacoes: 'Alocação', vinculos: 'Vínculo docente', usuarios: 'Usuário', 'change-password': 'Conta', 'ano-letivo': 'Ano letivo' };
const AUDIT_SECRET_KEYS = new Set(['senha', 'senha_atual', 'senha_nova', 'chave']);
const AUDIT_ACTIONS = { POST: 'Criou', PUT: 'Editou', PATCH: 'Editou', DELETE: 'Excluiu' };

// Cabeçalhos de segurança de todas as respostas. A CSP só libera o próprio site, as fontes do Google
// (importadas no CSS) e imagens data:/blob: (ícones do CSS e pré-visualização da foto do ambiente).
// Rotas podem sobrescrever (ex.: a imagem do ambiente usa uma CSP ainda mais restrita).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  // HSTS só em produção (atrás de HTTPS); em desenvolvimento o acesso é por http://127.0.0.1.
  if (IS_PRODUCTION) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

export function protectRoutes(req, res, next) {
  if (PUBLIC_PATHS.has(req.path) || req.path.startsWith('/static/')) return next();
  const isApi = req.path.startsWith('/api/');
  if (!req.session.user_id) {
    return isApi ? res.status(401).json({ error: 'Sessão encerrada. Entre novamente.' }) : res.redirect('/login');
  }
  const current = get('select role,ativo from usuario where id=?', req.session.user_id);
  if (!current || !current.ativo) {
    clearSession(req);
    return isApi ? res.status(401).json({ error: 'Usuário desativado. Entre em contato com um administrador.' }) : res.redirect('/login');
  }
  req.session.role = current.role;
  if (MUTATING.has(req.method) && req.get('X-CSRF-Token') !== req.session.csrf_token) {
    return res.status(403).json({ error: 'Sua sessão expirou. Atualize a página e tente novamente.' });
  }
  if (isRemoval(req) || isYearChange(req)) {
    const ano = isYearChange(req);
    const bloqueio = lockRemaining(req.session.user_id);
    if (bloqueio > 0) {
      return res.status(429).json({ error: `Muitas tentativas incorretas. Tente de novo em ${esperaTexto(bloqueio)}.` });
    }
    const senha = body(req).senha;
    if (typeof senha !== 'string' || !senha) {
      return res.status(400).json({ error: ano ? 'Informe sua senha para trocar o ano letivo.' : 'Informe sua senha para confirmar a remoção.' });
    }
    const conta = get('select senha_hash from usuario where id=?', req.session.user_id);
    if (!conta || !checkPasswordHash(conta.senha_hash, senha)) {
      const r = registerFailure(req.session.user_id);
      if (r.locked) {
        return res.status(429).json({ error: `Senha incorreta. Por segurança, novas tentativas só em ${esperaTexto(REMOVAL_LOCK_MS)}.` });
      }
      return res.status(403).json({ error: `Senha incorreta. ${ano ? 'O ano não foi trocado' : 'Nada foi removido'}. ${r.restantes} tentativa${r.restantes === 1 ? '' : 's'} restante${r.restantes === 1 ? '' : 's'}.` });
    }
    removalAttempts.delete(req.session.user_id);
  }
  next();
}

function writeAudit(req, res) {
  if (!(req.path.startsWith('/api/') && !AUDIT_IGNORED_PATHS.has(req.path) && MUTATING.has(req.method) && res.statusCode < 400 && req.session?.user_id)) return;
  const parts = req.path.replace(/^\/+|\/+$/g, '').split('/');
  const entity = parts.length > 1 ? parts[1] : 'sistema';
  const action = entity === 'change-password' ? 'Alterou a senha' : AUDIT_ACTIONS[req.method];
  const recordId = parts.length > 2 && /^\d+$/.test(parts[2]) ? parseInt(parts[2], 10) : null;
  const keys = Object.keys(body(req)).filter(k => !AUDIT_SECRET_KEYS.has(k));
  const summary = entity === 'ano-letivo' ? `ano letivo ${body(req).ano}` : req.path.endsWith('/imagem') ? (req.method === 'DELETE' ? 'imagem removida' : 'imagem') : keys.length ? keys.slice(0, 8).join(', ') : (req.path.endsWith('change-password') ? 'Senha alterada' : '');
  try {
    const actor = get('select login from usuario where id=?', req.session.user_id);
    if (actor) run('insert into auditoria(usuario_id,usuario_login,acao,entidade,entidade_id,resumo) values(?,?,?,?,?,?)', req.session.user_id, actor.login, action, AUDIT_ENTITY_NAMES[entity] ?? entity, recordId, summary);
  } catch (err) {
    console.error('Não foi possível gravar auditoria', err);
  }
}

// Grava a auditoria logo antes de a resposta JSON ser enviada (como o after_request do Flask).
export function audit(req, res, next) {
  const json = res.json.bind(res);
  res.json = payload => { writeAudit(req, res); return json(payload); };
  next();
}
