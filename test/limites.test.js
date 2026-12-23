// Contrato dos limites de tentativa (login e senha de remoção) e da senha exigida em remoções
// e na troca do ano letivo. Arquivo próprio: os contadores vivem na memória do processo.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { Cliente, SENHA_ADMIN, cenario, criarAdmin, criarUsuario, iniciarApp } from './helpers.js';

let app, admin, ids;
before(async () => {
  app = await iniciarApp({ SIPAE_LOGIN_MAX_ATTEMPTS: '3', SIPAE_LOGIN_IP_MAX_ATTEMPTS: '50' });
  admin = await criarAdmin(app.url);
  ids = await cenario(admin);
});
after(() => app.fechar());

describe('limite de login', () => {
  test('após 3 erros a conta fica bloqueada, mesmo com a senha certa', async () => {
    await criarUsuario(app.url, admin, 'alvo');
    for (let i = 0; i < 3; i++) assert.equal((await new Cliente(app.url).entrar('alvo', 'senha-errada-123')).status, 401);
    const r = await new Cliente(app.url).entrar('alvo', 'senha-usuario-123');
    assert.equal(r.status, 429);
    assert.deepEqual(r.body, { error: 'Muitas tentativas de login. Tente de novo em 15 minutos.' });
    assert.equal(r.headers.get('retry-after'), '900');
  });

  test('o bloqueio é por conta: outra conta continua entrando', async () => {
    assert.equal((await new Cliente(app.url).entrar('admin', SENHA_ADMIN)).status, 200);
  });
});

describe('senha para remover', () => {
  test('remoção sem senha é recusada', async () => {
    const r = await admin.del(`/api/ambientes/${ids.ambiente2}`, {});
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'Informe sua senha para confirmar a remoção.' });
  });

  test('esvaziar os vínculos de um grupo também é remoção', async () => {
    const r = await admin.put('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, unidade_ids: [] });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'Informe sua senha para confirmar a remoção.' });
  });

  test('com a senha certa remove', async () => {
    const r = await admin.post('/api/ambientes', { identificacao: 'Sala Descartável', numero_postos: 10 });
    assert.deepEqual((await admin.del(`/api/ambientes/${r.body.id}`, { senha: SENHA_ADMIN })).body, { ok: true });
  });

  test('2 senhas erradas bloqueiam remoções por 5 minutos, até com a senha certa', async () => {
    const op = await criarUsuario(app.url, admin, 'removedor');
    let r = await op.del(`/api/ambientes/${ids.ambiente2}`, { senha: 'errada-errada' });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: 'Senha incorreta. Nada foi removido. 1 tentativa restante.' });

    r = await op.del(`/api/ambientes/${ids.ambiente2}`, { senha: 'errada-errada' });
    assert.equal(r.status, 429);
    assert.deepEqual(r.body, { error: 'Senha incorreta. Por segurança, novas tentativas só em 5 minutos.' });

    r = await op.del(`/api/ambientes/${ids.ambiente2}`, { senha: op.senha });
    assert.equal(r.status, 429);
    assert.deepEqual(r.body, { error: 'Muitas tentativas incorretas. Tente de novo em 5 minutos.' });

    // O bloqueio é do usuário: o administrador continua podendo remover.
    assert.equal((await admin.get('/api/data')).body.ambientes.some(a => a.id === ids.ambiente2), true);
  });
});

describe('senha para trocar o ano letivo', () => {
  test('sem senha e com senha errada o ano não muda', async () => {
    const ano = (await admin.get('/api/data')).body.ano;
    let r = await admin.put('/api/ano-letivo', { ano: ano + 1 });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'Informe sua senha para trocar o ano letivo.' });

    r = await admin.put('/api/ano-letivo', { ano: ano + 1, senha: 'errada-errada' });
    assert.equal(r.status, 403);
    assert.deepEqual(r.body, { error: 'Senha incorreta. O ano não foi trocado. 1 tentativa restante.' });
    assert.equal((await admin.get('/api/data')).body.ano, ano);
  });
});
