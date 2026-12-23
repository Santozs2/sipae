// Contrato do planejamento: etapa 1 (vínculos), etapa 2 (alocações) e ano letivo ativo.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { SENHA_ADMIN, cenario, criarAdmin, criarUsuario, iniciarApp } from './helpers.js';

let app, c, ids;
before(async () => {
  app = await iniciarApp();
  c = await criarAdmin(app.url);
  ids = await cenario(c);
});
after(() => app.fechar());

const erro = (r, status, error) => { assert.equal(r.status, status); assert.deepEqual(r.body, { error }); };
const dados = async () => (await c.get('/api/data')).body;
const vinculosDe = async docente => (await dados()).vinculos.filter(v => v.docente_id === docente);

describe('etapa 1: vínculos', () => {
  test('dados inválidos', async () => {
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, unidade_ids: [ids.redes] }), 400, 'Informe professor, curso e unidades curriculares válidas.');
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, semestre: 5, unidade_ids: [ids.redes] }), 400, 'Informe professor, curso e unidades curriculares válidas.');
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, unidade_ids: ['x'] }), 400, 'Informe professor, curso e unidades curriculares válidas.');
    erro(await c.post('/api/vinculos', { docente_id: 999999, curso_id: ids.ct, unidade_ids: [ids.redes] }), 404, 'Professor não encontrado.');
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: 999999, unidade_ids: [ids.redes] }), 404, 'Curso não encontrado.');
  });

  test('regras do docente: habilitado, cargo e atuação', async () => {
    erro(await c.post('/api/vinculos', { docente_id: ids.inabilitado, curso_id: ids.ct, unidade_ids: [ids.redes] }), 400, 'Selecione um docente habilitado.');
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp2, curso_id: ids.ct, unidade_ids: [ids.redes] }), 400,
      'Docentes com cargo IFP 2 não podem atuar em cursos CT. Cursos CT exigem o cargo IFP 3, Professor ou Professor Educação Superior.');
    erro(await c.post('/api/vinculos', { docente_id: ids.soCai, curso_id: ids.ct, unidade_ids: [ids.redes] }), 400,
      'Este docente não está habilitado a atuar em cursos CT. Ajuste a atuação no cadastro do docente.');
  });

  test('unidade de outro curso, ou fora do semestre pedido, é recusada', async () => {
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, unidade_ids: [ids.eletrica] }), 400,
      'Há unidade curricular que não pertence a este curso ou não tem semestre definido.');
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, semestre: 2, unidade_ids: [ids.banco] }), 400,
      'Há unidade curricular que não pertence a este curso ou não é ofertada neste semestre.');
  });

  test('sem semestre, vincula a unidade em todos os semestres em que é ofertada', async () => {
    assert.deepEqual((await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, unidade_ids: [ids.redes] })).body, { ok: true, alocacoes_removidas: 0 });
    const v = await vinculosDe(ids.ifp3);
    assert.deepEqual(v.map(x => [x.unidade_id, x.semestre]).sort(), [[ids.redes, 1], [ids.redes, 2]]);
    assert.equal(v[0].ano, (await dados()).ano);
  });

  test('cada unidade tem um só docente por semestre/ano', async () => {
    erro(await c.post('/api/vinculos', { docente_id: ids.outroIfp3, curso_id: ids.ct, unidade_ids: [ids.redes] }), 409,
      'A unidade curricular "UC Redes" (Docente IFP3) já está alocada a outro docente. Cada unidade só pode ter um docente.');
    assert.equal((await vinculosDe(ids.outroIfp3)).length, 0);
  });

  test('ano diferente do ativo é recusado (outro usuário trocou o ano)', async () => {
    const ano = (await dados()).ano;
    erro(await c.post('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, ano: ano - 1, unidade_ids: [ids.redes] }), 409,
      `O ano letivo ativo agora é ${ano}. Atualize a página para continuar.`);
  });
});

describe('etapa 2: alocações', () => {
  test('dados inválidos', async () => {
    const [v] = await vinculosDe(ids.ifp3);
    erro(await c.post('/api/alocacoes', { vinculo_ids: [], ambiente_ids: [ids.ambiente], periodo: 'manha', dias_semana: [1] }), 400, 'Selecione ao menos um vínculo e um ambiente.');
    erro(await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [ids.ambiente], periodo: 'noite', dias_semana: [1] }), 400, 'Selecione o período e ao menos um dia válido da semana.');
    erro(await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [ids.ambiente], periodo: 'manha', dias_semana: [8] }), 400, 'Selecione o período e ao menos um dia válido da semana.');
    erro(await c.post('/api/alocacoes', { vinculo_ids: [999999], ambiente_ids: [ids.ambiente], periodo: 'manha', dias_semana: [1] }), 404, 'Vínculo não encontrado. Atualize a página.');
    erro(await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [999999], periodo: 'manha', dias_semana: [1] }), 404, 'Ambiente não encontrado. Atualize a página.');
  });

  test('integral grava manhã e tarde em cada dia', async () => {
    const [v] = await vinculosDe(ids.ifp3);
    assert.deepEqual((await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [ids.ambiente], periodo: 'integral', dias_semana: [3, 1, 3] })).body, { ok: true });
    const d = await dados();
    const a = d.alocacoes.find(x => x.docente_id === ids.ifp3 && x.semestre === v.semestre);
    assert.equal(a.ambiente, 'Lab Teste');
    const h = d.horarios.filter(x => x.alocacao_id === a.id).map(x => `${x.dia_semana}-${x.periodo}`).sort();
    assert.deepEqual(h, ['1-manha', '1-tarde', '3-manha', '3-tarde']);
  });

  test('salvar de novo substitui ambientes e horários', async () => {
    const [v] = await vinculosDe(ids.ifp3);
    await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [ids.ambiente2], periodo: 'tarde', dias_semana: [5] });
    const d = await dados();
    const as = d.alocacoes.filter(x => x.docente_id === ids.ifp3 && x.semestre === v.semestre);
    assert.deepEqual(as.map(x => x.ambiente_id), [ids.ambiente2]);
    assert.deepEqual(d.horarios.filter(x => x.alocacao_id === as[0].id).map(x => `${x.dia_semana}-${x.periodo}`), ['5-tarde']);
  });

  test('desmarcar a unidade na etapa 1 remove as alocações dela', async () => {
    const r = await c.put('/api/vinculos', { docente_id: ids.ifp3, curso_id: ids.ct, unidade_ids: [ids.banco] });
    assert.deepEqual(r.body, { ok: true, alocacoes_removidas: 1 });
    const d = await dados();
    assert.deepEqual(d.vinculos.filter(v => v.docente_id === ids.ifp3).map(v => v.unidade_id), [ids.banco]);
    assert.equal(d.alocacoes.some(a => a.docente_id === ids.ifp3 && a.unidade_id === ids.redes), false);
  });

  test('excluir uma alocação exige senha', async () => {
    const [v] = await vinculosDe(ids.ifp3);
    await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [ids.ambiente], periodo: 'manha', dias_semana: [2] });
    const a = (await dados()).alocacoes.find(x => x.docente_id === ids.ifp3);
    erro(await c.del(`/api/alocacoes/${a.id}`, {}), 400, 'Informe sua senha para confirmar a remoção.');
    assert.deepEqual((await c.del(`/api/alocacoes/${a.id}`, { senha: SENHA_ADMIN })).body, { ok: true });
    assert.equal((await dados()).alocacoes.some(x => x.id === a.id), false);
  });
});

describe('ano letivo', () => {
  test('só administradores trocam o ano', async () => {
    const op = await criarUsuario(app.url, c, 'operador-ano');
    erro(await op.put('/api/ano-letivo', { ano: 2030, senha: op.senha }), 403, 'Apenas administradores podem acessar esta área.');
  });

  test('ano fora do intervalo ou igual ao atual é recusado', async () => {
    const ano = (await dados()).ano;
    erro(await c.put('/api/ano-letivo', { ano: 1999, senha: SENHA_ADMIN }), 400, 'Informe um ano entre 2000 e 2100.');
    erro(await c.put('/api/ano-letivo', { ano, senha: SENHA_ADMIN }), 400, `O ano letivo ativo já é ${ano}.`);
  });

  test('trocar o ano mostra só os dados do novo ano, sem apagar o anterior', async () => {
    const antes = await dados();
    assert.ok(antes.vinculos.length > 0);
    const novo = antes.ano + 1;
    assert.deepEqual((await c.put('/api/ano-letivo', { ano: novo, senha: SENHA_ADMIN })).body, { ok: true, ano: novo, anterior: antes.ano });

    const depois = await dados();
    assert.equal(depois.ano, novo);
    assert.deepEqual(depois.vinculos, []);
    assert.deepEqual(depois.anos, [antes.ano, novo]);
    // No ano novo a mesma unidade está livre para outro docente.
    assert.equal((await c.post('/api/vinculos', { docente_id: ids.outroIfp3, curso_id: ids.ct, unidade_ids: [ids.redes] })).status, 200);

    await c.put('/api/ano-letivo', { ano: antes.ano, senha: SENHA_ADMIN });
    assert.equal((await dados()).vinculos.length, antes.vinculos.length);
  });
});
