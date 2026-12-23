// Gestão de usuários e consulta à auditoria (somente administradores).
import { Router } from 'express';

import { all, get, run, tx } from '../db.js';
import { generatePasswordHash } from '../passwords.js';
import { body, denyIfNotAdmin, handler, isConstraintError, str, truthy } from '../utils.js';

const router = Router();
const ROLES = ['admin', 'operador'];
const DUPLICATE = { error: 'Este nome de usuário já está cadastrado.' };
const LAST_ADMIN = { error: 'É necessário manter pelo menos um administrador ativo.' };

router.get('/api/usuarios', handler((req, res) => {
  if (denyIfNotAdmin(req, res)) return;
  res.json({ usuarios: all('select id,login,role,ativo,criado_em from usuario order by login') });
}));

router.post('/api/usuarios', handler((req, res) => {
  if (denyIfNotAdmin(req, res)) return;
  const p = body(req), login = str(p.login).trim(), password = str(p.senha), role = p.role ?? 'operador';
  if (login.length < 3 || password.length < 10 || !ROLES.includes(role)) return res.status(400).json({ error: 'Informe usuário com ao menos 3 caracteres, senha com 10 caracteres e um perfil válido.' });
  try {
    const { lastInsertRowid } = run('insert into usuario(login,senha_hash,role,ativo) values(?,?,?,1)', login, generatePasswordHash(password), role);
    res.json({ ok: true, id: Number(lastInsertRowid) });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json(DUPLICATE);
    throw err;
  }
}));

router.put('/api/usuarios/:id(\\d+)', handler((req, res) => {
  if (denyIfNotAdmin(req, res)) return;
  const id = Number(req.params.id);
  const p = body(req), login = str(p.login).trim(), role = p.role, ativo = truthy(p.ativo) ? 1 : 0, password = str(p.senha);
  if (login.length < 3 || !ROLES.includes(role) || (password && password.length < 10)) return res.status(400).json({ error: 'Confira o usuário, perfil e tamanho da senha (mínimo 10 caracteres).' });
  try {
    const ok = tx(() => {
      const admins = get("select count(*) n from usuario where role='admin' and ativo=1 and id<>?", id).n;
      if (!admins && !(role === 'admin' && ativo)) return false;
      if (password) run('update usuario set login=?,role=?,ativo=?,senha_hash=? where id=?', login, role, ativo, generatePasswordHash(password), id);
      else run('update usuario set login=?,role=?,ativo=? where id=?', login, role, ativo, id);
      return true;
    });
    if (!ok) return res.status(409).json(LAST_ADMIN);
    res.json({ ok: true });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json(DUPLICATE);
    throw err;
  }
}));

router.delete('/api/usuarios/:id(\\d+)', handler((req, res) => {
  if (denyIfNotAdmin(req, res)) return;
  const id = Number(req.params.id);
  if (id === req.session.user_id) return res.status(409).json({ error: 'Você não pode excluir seu próprio usuário.' });
  const ok = tx(() => {
    const user = get('select role,ativo from usuario where id=?', id);
    if (!user) return true;
    if (user.role === 'admin' && user.ativo && get("select count(*) n from usuario where role='admin' and ativo=1 and id<>?", id).n === 0) return false;
    run('delete from usuario where id=?', id);
    return true;
  });
  if (!ok) return res.status(409).json(LAST_ADMIN);
  res.json({ ok: true });
}));

router.get('/api/auditoria', handler((req, res) => {
  if (denyIfNotAdmin(req, res)) return;
  res.json({ registros: all('select id,usuario_login,acao,entidade,entidade_id,resumo,criado_em from auditoria order by id desc limit 500') });
}));

export default router;
