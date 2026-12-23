// Contrato da gestão de usuários, dos perfis de acesso e da auditoria.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { SENHA_ADMIN, criarAdmin, criarUsuario, iniciarApp } from './helpers.js';

let app, admin, op;
before(async () => {
  app = await iniciarApp();
  admin = await criarAdmin(app.url);
  op = await criarUsuario(app.url, admin, 'operador');
});
after(() => app.fechar());

const erro = (r, status, error) => { assert.equal(r.status, status); assert.deepEqual(r.body, { error }); };
const SO_ADMIN = 'Apenas administradores podem acessar esta área.';

describe('perfis de acesso', () => {
  test('operador não gerencia usuários nem vê a auditoria', async () => {
    erro(await op.get('/api/usuarios'), 403, SO_ADMIN);
    erro(await op.post('/api/usuarios', { login: 'novo', senha: 'senha-nova-123', role: 'admin' }), 403, SO_ADMIN);
    erro(await op.put(`/api/usuarios/${op.id}`, { login: 'operador', role: 'admin', ativo: true }), 403, SO_ADMIN);
    erro(await op.del(`/api/usuarios/${op.id}`, { senha: op.senha }), 403, SO_ADMIN);
    erro(await op.get('/api/auditoria'), 403, SO_ADMIN);
  });

  test('operador mantém cadastros e planejamento', async () => {
    assert.equal((await op.post('/api/ambientes', { identificacao: 'Sala do Operador', numero_postos: 12 })).status, 200);
    assert.equal((await op.get('/api/data')).status, 200);
  });

  test('a lista de usuários não expõe o hash da senha', async () => {
    const r = await admin.get('/api/usuarios');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.usuarios.map(u => u.login), ['admin', 'operador']);
    assert.deepEqual(Object.keys(r.body.usuarios[0]).sort(), ['ativo', 'criado_em', 'id', 'login', 'role']);
  });
});

describe('gestão de usuários', () => {
  test('validações e login duplicado', async () => {
    const msg = 'Informe usuário com ao menos 3 caracteres, senha com 10 caracteres e um perfil válido.';
    erro(await admin.post('/api/usuarios', { login: 'ab', senha: 'senha-nova-123' }), 400, msg);
    erro(await admin.post('/api/usuarios', { login: 'novo', senha: 'curta' }), 400, msg);
    erro(await admin.post('/api/usuarios', { login: 'novo', senha: 'senha-nova-123', role: 'root' }), 400, msg);
    erro(await admin.post('/api/usuarios', { login: 'operador', senha: 'senha-nova-123' }), 409, 'Este nome de usuário já está cadastrado.');
    erro(await admin.put(`/api/usuarios/${op.id}`, { login: 'operador', role: 'operador', ativo: true, senha: 'curta' }), 400,
      'Confira o usuário, perfil e tamanho da senha (mínimo 10 caracteres).');
    erro(await admin.put(`/api/usuarios/${op.id}`, { login: 'admin', role: 'operador', ativo: true }), 409, 'Este nome de usuário já está cadastrado.');
  });

  test('sem perfil informado, o usuário novo é operador', async () => {
    const r = await admin.post('/api/usuarios', { login: 'semperfil', senha: 'senha-nova-123' });
    const u = (await admin.get('/api/usuarios')).body.usuarios.find(x => x.id === r.body.id);
    assert.equal(u.role, 'operador');
  });

  test('sempre sobra pelo menos um administrador ativo', async () => {
    const id = (await admin.get('/api/usuarios')).body.usuarios.find(u => u.login === 'admin').id;
    erro(await admin.put(`/api/usuarios/${id}`, { login: 'admin', role: 'operador', ativo: true }), 409, 'É necessário manter pelo menos um administrador ativo.');
    erro(await admin.put(`/api/usuarios/${id}`, { login: 'admin', role: 'admin', ativo: false }), 409, 'É necessário manter pelo menos um administrador ativo.');
    erro(await admin.del(`/api/usuarios/${id}`, { senha: SENHA_ADMIN }), 409, 'Você não pode excluir seu próprio usuário.');
  });

  test('admin troca a senha de outro usuário e o exclui', async () => {
    const u = await criarUsuario(admin.url, admin, 'temporario');
    assert.deepEqual((await admin.put(`/api/usuarios/${u.id}`, { login: 'temporario', role: 'operador', ativo: true, senha: 'senha-trocada-1' })).body, { ok: true });
    assert.equal((await u.entrar('temporario', 'senha-trocada-1')).status, 200);
    assert.deepEqual((await admin.del(`/api/usuarios/${u.id}`, { senha: SENHA_ADMIN })).body, { ok: true });
    assert.equal((await u.get('/api/data')).status, 401);
  });
});

describe('auditoria', () => {
  test('registra autor, ação, entidade e registro, sem senhas', async () => {
    const amb = (await op.post('/api/ambientes', { identificacao: 'Sala Auditada', numero_postos: 30 })).body.id;
    await op.put(`/api/ambientes/${amb}`, { identificacao: 'Sala Auditada 2', numero_postos: 30 });
    await op.del(`/api/ambientes/${amb}`, { senha: op.senha });
    await op.post('/api/change-password', { senha_atual: op.senha, senha_nova: 'senha-operador-2' });

    const r = await admin.get('/api/auditoria');
    assert.equal(r.status, 200);
    const doOp = r.body.registros.filter(x => x.usuario_login === 'operador');
    const linha = x => [x.acao, x.entidade, x.entidade_id, x.resumo];
    assert.deepEqual(doOp.slice(0, 4).map(linha), [
      ['Alterou a senha', 'Conta', null, 'Senha alterada'],
      ['Excluiu', 'Ambiente', amb, ''],
      ['Editou', 'Ambiente', amb, 'identificacao, numero_postos'],
      ['Criou', 'Ambiente', null, 'identificacao, numero_postos'],
    ]);
    assert.doesNotMatch(JSON.stringify(r.body), /senha-operador-2|senha-usuario-123|senha-admin/);
  });

  test('requisições recusadas não entram na auditoria', async () => {
    const antes = (await admin.get('/api/auditoria')).body.registros.length;
    await op.post('/api/ambientes', { identificacao: '', numero_postos: 10 });
    assert.equal((await admin.get('/api/auditoria')).body.registros.length, antes);
  });
});
