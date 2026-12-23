// Contrato de autenticação: setup inicial, login, sessão, CSRF, troca de senha e rotas públicas.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { Cliente, SENHA_ADMIN, criarUsuario, iniciarApp } from './helpers.js';

let app;
before(async () => { app = await iniciarApp(); });
after(() => app.fechar());

describe('setup inicial', () => {
  test('sem usuários, auth-state pede o setup e entrega um token CSRF', async () => {
    const r = await new Cliente(app.url).get('/api/auth-state');
    assert.equal(r.status, 200);
    assert.equal(r.body.authenticated, false);
    assert.equal(r.body.setup_required, true);
    assert.equal(r.body.setup_key_required, false);
    assert.equal(typeof r.body.csrf, 'string');
  });

  test('setup sem CSRF é recusado', async () => {
    const c = new Cliente(app.url);
    await c.estado();
    const r = await c.post('/api/setup', { login: 'admin', senha: SENHA_ADMIN }, { csrf: false });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: 'Atualize a página e tente novamente.' });
  });

  test('setup exige usuário com 3+ caracteres e senha com 10+', async () => {
    const c = new Cliente(app.url);
    await c.estado();
    for (const dados of [{ login: 'ab', senha: SENHA_ADMIN }, { login: 'admin', senha: 'curta' }]) {
      const r = await c.post('/api/setup', dados);
      assert.equal(r.status, 400);
      assert.deepEqual(r.body, { error: 'Use um usuário com ao menos 3 caracteres e uma senha com ao menos 10 caracteres.' });
    }
  });

  test('setup cria o administrador e já entra; um segundo setup é recusado', async () => {
    const c = new Cliente(app.url);
    await c.estado();
    assert.deepEqual((await c.post('/api/setup', { login: 'admin', senha: SENHA_ADMIN })).body, { ok: true });
    const estado = await c.estado();
    assert.equal(estado.authenticated, true);
    assert.equal(estado.login, 'admin');
    assert.equal(estado.role, 'admin');

    const outro = new Cliente(app.url);
    await outro.estado();
    const r = await outro.post('/api/setup', { login: 'admin2', senha: SENHA_ADMIN });
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { error: 'O usuário administrador inicial já foi criado.' });
  });
});

describe('login e sessão', () => {
  test('senha errada e usuário inexistente dão a mesma resposta', async () => {
    for (const [login, senha] of [['admin', 'senha-errada-123'], ['ninguem', SENHA_ADMIN]]) {
      const r = await new Cliente(app.url).entrar(login, senha);
      assert.equal(r.status, 401);
      assert.deepEqual(r.body, { error: 'Usuário ou senha inválidos.' });
    }
  });

  test('login sem CSRF é recusado', async () => {
    const c = new Cliente(app.url);
    await c.estado();
    const r = await c.post('/api/login', { login: 'admin', senha: SENHA_ADMIN }, { csrf: false });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: 'Atualize a página e tente novamente.' });
  });

  test('login certo abre a sessão; logout encerra', async () => {
    const c = new Cliente(app.url);
    assert.deepEqual((await c.entrar('admin', SENHA_ADMIN)).body, { ok: true });
    assert.equal((await c.get('/api/data')).status, 200);
    assert.deepEqual((await c.post('/api/logout')).body, { ok: true });
    const r = await c.get('/api/data');
    assert.equal(r.status, 401);
    assert.deepEqual(r.body, { error: 'Sessão encerrada. Entre novamente.' });
  });

  test('sem sessão: API responde 401 e páginas redirecionam para /login', async () => {
    const c = new Cliente(app.url);
    const api = await c.get('/api/data');
    assert.equal(api.status, 401);
    assert.deepEqual(api.body, { error: 'Sessão encerrada. Entre novamente.' });
    const pagina = await c.get('/');
    assert.equal(pagina.status, 302);
    assert.equal(pagina.headers.get('location'), '/login');
    assert.equal((await c.get('/login')).status, 200);
  });

  test('alteração sem token CSRF é recusada', async () => {
    const c = new Cliente(app.url);
    await c.entrar('admin', SENHA_ADMIN);
    const r = await c.post('/api/ambientes', { identificacao: 'Sala CSRF', numero_postos: 10 }, { csrf: false });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: 'Sua sessão expirou. Atualize a página e tente novamente.' });
  });

  test('usuário desativado perde o acesso na próxima requisição', async () => {
    const admin = new Cliente(app.url);
    await admin.entrar('admin', SENHA_ADMIN);
    const op = await criarUsuario(app.url, admin, 'desativado');
    assert.equal((await op.get('/api/data')).status, 200);
    await admin.put(`/api/usuarios/${op.id}`, { login: 'desativado', role: 'operador', ativo: false });
    const r = await op.get('/api/data');
    assert.equal(r.status, 401);
    assert.deepEqual(r.body, { error: 'Usuário desativado. Entre em contato com um administrador.' });
    assert.equal((await new Cliente(app.url).entrar('desativado', op.senha)).status, 401);
  });
});

describe('troca de senha', () => {
  test('valida tamanho e senha atual, e a senha nova passa a valer', async () => {
    const admin = new Cliente(app.url);
    await admin.entrar('admin', SENHA_ADMIN);
    const c = await criarUsuario(app.url, admin, 'trocasenha');

    let r = await c.post('/api/change-password', { senha_atual: c.senha, senha_nova: 'curta' });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'A nova senha deve ter pelo menos 10 caracteres.' });

    r = await c.post('/api/change-password', { senha_atual: 'errada-errada', senha_nova: 'senha-nova-123' });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'A senha atual está incorreta.' });

    assert.deepEqual((await c.post('/api/change-password', { senha_atual: c.senha, senha_nova: 'senha-nova-123' })).body, { ok: true });
    assert.equal((await new Cliente(app.url).entrar('trocasenha', c.senha)).status, 401);
    assert.equal((await new Cliente(app.url).entrar('trocasenha', 'senha-nova-123')).status, 200);
  });
});

describe('rotas públicas e erros genéricos', () => {
  test('/healthz responde sem sessão e sem cache', async () => {
    const r = await new Cliente(app.url).get('/healthz');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true });
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });

  test('cabeçalhos de segurança em todas as respostas', async () => {
    const r = await new Cliente(app.url).get('/login');
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  test('rota inexistente dá 404 e JSON malformado dá 400', async () => {
    const c = new Cliente(app.url);
    await c.entrar('admin', SENHA_ADMIN);
    const r404 = await c.get('/api/nao-existe');
    assert.equal(r404.status, 404);
    assert.deepEqual(r404.body, { error: 'Não encontrado.' });
    const r400 = await c.post('/api/ambientes', '{"identificacao":');
    assert.equal(r400.status, 400);
    assert.deepEqual(r400.body, { error: 'JSON inválido.' });
  });
});
