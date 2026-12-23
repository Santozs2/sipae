// Login, configuração inicial, logout e troca de senha.
import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';

import { IS_PRODUCTION, STATIC_DIR } from '../config.js';
import { get, run, tx } from '../db.js';
import { checkPasswordHash, generatePasswordHash } from '../passwords.js';
import { bloqueioLogin, registrarFalhaLogin, registrarSucessoLogin, tempoTexto } from '../loginLimiter.js';
import { body, clearSession, handler, newToken, str } from '../utils.js';

const router = Router();

const ensureCsrf = req => (req.session.csrf_token ??= newToken());

function startSession(req, userId, role) {
  clearSession(req);
  Object.assign(req.session, { user_id: userId, role, csrf_token: newToken() });
}

function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

router.get('/login', (req, res) => res.sendFile(path.join(STATIC_DIR, 'login.html')));

router.get('/api/auth-state', handler((req, res) => {
  const count = get('select count(*) n from usuario').n;
  if (req.session.user_id) {
    const user = get('select login,role,ativo from usuario where id=?', req.session.user_id);
    if (user && user.ativo) return res.json({ authenticated: true, login: user.login, role: user.role, csrf: ensureCsrf(req) });
    clearSession(req);
  }
  res.json({ authenticated: false, setup_required: count === 0, setup_key_required: IS_PRODUCTION, csrf: ensureCsrf(req) });
}));

router.post('/api/login', handler((req, res) => {
  const p = body(req);
  if (req.get('X-CSRF-Token') !== req.session.csrf_token) return res.status(403).json({ error: 'Atualize a página e tente novamente.' });
  const login = str(p.login).trim();
  // Bloqueio por excesso de tentativas: conferido antes de calcular o hash da senha.
  const espera = bloqueioLogin(req.ip, login);
  if (espera > 0) {
    res.set('Retry-After', String(Math.ceil(espera / 1000)));
    return res.status(429).json({ error: `Muitas tentativas de login. Tente de novo em ${tempoTexto(espera)}.` });
  }
  const user = get('select * from usuario where login=?', login);
  if (!user || !user.ativo || !checkPasswordHash(user.senha_hash, str(p.senha))) {
    registrarFalhaLogin(req.ip, login);
    return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
  }
  registrarSucessoLogin(login);
  startSession(req, user.id, user.role);
  res.json({ ok: true });
}));

router.post('/api/setup', handler((req, res) => {
  const p = body(req);
  if (req.get('X-CSRF-Token') !== req.session.csrf_token) return res.status(403).json({ error: 'Atualize a página e tente novamente.' });
  const login = str(p.login).trim(), password = str(p.senha);
  if (login.length < 3 || password.length < 10) return res.status(400).json({ error: 'Use um usuário com ao menos 3 caracteres e uma senha com ao menos 10 caracteres.' });
  const setupKey = process.env.SIPAE_SETUP_KEY;
  if ((IS_PRODUCTION && !setupKey) || (setupKey && !safeEqual(str(p.chave), setupKey))) {
    return res.status(403).json({ error: 'Chave de configuração inválida ou não configurada.' });
  }
  const uid = tx(() => {
    if (get('select count(*) n from usuario').n) return null;
    return run("insert into usuario(login,senha_hash,role,ativo) values(?,?,'admin',1)", login, generatePasswordHash(password)).lastInsertRowid;
  });
  if (uid === null) return res.status(409).json({ error: 'O usuário administrador inicial já foi criado.' });
  startSession(req, Number(uid), 'admin');
  res.json({ ok: true });
}));

router.post('/api/logout', (req, res) => {
  clearSession(req);
  res.json({ ok: true });
});

router.post('/api/change-password', handler((req, res) => {
  const p = body(req), old = str(p.senha_atual), nova = str(p.senha_nova);
  if (nova.length < 10) return res.status(400).json({ error: 'A nova senha deve ter pelo menos 10 caracteres.' });
  const user = get('select * from usuario where id=?', req.session.user_id);
  if (!user || !checkPasswordHash(user.senha_hash, old)) return res.status(400).json({ error: 'A senha atual está incorreta.' });
  run('update usuario set senha_hash=? where id=?', generatePasswordHash(nova), user.id);
  res.json({ ok: true });
}));

export default router;
