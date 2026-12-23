// Contrato dos cadastros: docentes, cursos, unidades curriculares, turmas e ambientes (com imagem).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { SENHA_ADMIN, cenario, criarAdmin, iniciarApp } from './helpers.js';

let app, c, ids;
before(async () => {
  app = await iniciarApp();
  c = await criarAdmin(app.url);
  ids = await cenario(c);
});
after(() => app.fechar());

const erro = (r, status, error) => { assert.equal(r.status, status); assert.deepEqual(r.body, { error }); };
const docentes = async () => (await c.get('/api/data')).body.docentes;

describe('docentes', () => {
  const base = { nome: 'Fulano de Teste', cargo: 'IFP3', atuacao: 'CT', contrato: 'HORISTA' };

  test('validações do cadastro', async () => {
    erro(await c.post('/api/docentes', { ...base, nome: '  ' }), 400, 'Informe o nome do docente.');
    erro(await c.post('/api/docentes', { ...base, atuacao: 'EAD' }), 400, 'Selecione CAI, CT ou os dois.');
    erro(await c.post('/api/docentes', { ...base, cargo: 'XYZ' }), 400, 'Selecione o cargo do docente.');
    erro(await c.post('/api/docentes', { ...base, cargo: 'IFP1', atuacao: 'CAI,CT' }), 400,
      'O cargo IFP 1 permite atuar somente em CAI. Para atuar em CT, o cargo precisa ser IFP 3, Professor ou Professor Educação Superior.');
    erro(await c.post('/api/docentes', { ...base, contrato: 'CLT' }), 400, 'Selecione o tipo de contrato: horista ou mensal.');
  });

  test('cadastra normalizando cargo, atuação e contrato; habilitado por padrão', async () => {
    const r = await c.post('/api/docentes', { nome: ' Ciclana ', cargo: 'prof', atuacao: 'ct, cai, CT', contrato: 'mensal', cpf: '000.000.001-00' });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    const d = (await docentes()).find(x => x.id === r.body.id);
    assert.equal(d.nome, 'Ciclana');
    assert.equal(d.cargo, 'PROF');
    assert.equal(d.atuacao, 'CT,CAI');
    assert.equal(d.contrato, 'MENSAL');
    assert.equal(d.habilitado, 1);
  });

  test('CPF repetido dá 409', async () => {
    erro(await c.post('/api/docentes', { ...base, cpf: '000.000.001-00' }), 409, 'CPF já cadastrado ou dados inválidos.');
  });

  test('PATCH só com habilitado liga/desliga sem validar o resto', async () => {
    assert.deepEqual((await c.patch(`/api/docentes/${ids.ifp2}`, { habilitado: false })).body, { ok: true });
    assert.equal((await docentes()).find(x => x.id === ids.ifp2).habilitado, 0);
    await c.patch(`/api/docentes/${ids.ifp2}`, { habilitado: true });
  });

  test('PATCH completo valida e preserva o título quando ele não é enviado', async () => {
    const id = (await c.post('/api/docentes', { ...base, titulo: 'IFP III - HORISTA' })).body.id;
    erro(await c.patch(`/api/docentes/${id}`, { ...base, cargo: 'IFP2' }), 400,
      'O cargo IFP 2 permite atuar somente em CAI. Para atuar em CT, o cargo precisa ser IFP 3, Professor ou Professor Educação Superior.');
    assert.deepEqual((await c.patch(`/api/docentes/${id}`, { ...base, nome: 'Fulano Editado', habilitado: 1 })).body, { ok: true });
    const d = (await docentes()).find(x => x.id === id);
    assert.equal(d.nome, 'Fulano Editado');
    assert.equal(d.titulo, 'IFP III - HORISTA');
  });

  test('docente com vínculo não pode ser excluído; sem vínculo, pode', async () => {
    await c.post('/api/vinculos', { docente_id: ids.outroIfp3, curso_id: ids.ct, unidade_ids: [ids.banco] });
    erro(await c.del(`/api/docentes/${ids.outroIfp3}`, { senha: SENHA_ADMIN }), 409, 'Este docente possui vínculos ou alocações. Remova-os antes de excluir.');
    const id = (await c.post('/api/docentes', { ...base, nome: 'Para Excluir' })).body.id;
    assert.deepEqual((await c.del(`/api/docentes/${id}`, { senha: SENHA_ADMIN })).body, { ok: true });
  });
});

describe('cursos', () => {
  test('validação e duplicidade', async () => {
    erro(await c.post('/api/cursos', { tipo: 'EAD', titulo: 'X' }), 400, 'Informe tipo e título do curso.');
    erro(await c.post('/api/cursos', { tipo: 'CT', titulo: ' ' }), 400, 'Informe tipo e título do curso.');
    erro(await c.post('/api/cursos', { tipo: 'CT', titulo: 'Curso Teste CT' }), 409, 'Esse curso já está cadastrado.');
  });

  test('edição: duplicidade e troca de tipo com turmas', async () => {
    const id = (await c.post('/api/cursos', { tipo: 'CAI', titulo: 'Curso Com Turma' })).body.id;
    erro(await c.put(`/api/cursos/${id}`, { tipo: 'CT', titulo: 'Curso Teste CT' }), 409, 'Já existe um curso com esse tipo e título.');
    await c.post('/api/turmas', { curso_id: id, turno: 'manha' });
    erro(await c.put(`/api/cursos/${id}`, { tipo: 'CT', titulo: 'Curso Com Turma' }), 409, 'Este curso tem turmas cadastradas. Exclua as turmas antes de mudar o tipo do curso.');
    assert.deepEqual((await c.put(`/api/cursos/${id}`, { tipo: 'CAI', titulo: 'Curso Renomeado' })).body, { ok: true });
  });

  test('curso sem vínculos é excluído junto com unidades e turmas', async () => {
    const id = (await c.post('/api/cursos', { tipo: 'CAI', titulo: 'Curso Para Excluir' })).body.id;
    await c.post('/api/unidades', { curso_id: id, nome: 'UC Temporária', semestres: [1] });
    assert.deepEqual((await c.del(`/api/cursos/${id}`, { senha: SENHA_ADMIN })).body, { ok: true });
    const dados = (await c.get('/api/data')).body;
    assert.equal(dados.cursos.some(x => x.id === id), false);
    assert.equal(dados.unidades.some(u => u.curso_id === id), false);
  });

  test('curso com unidade vinculada não pode ser excluído', async () => {
    erro(await c.del(`/api/cursos/${ids.ct}`, { senha: SENHA_ADMIN }), 409, 'Este curso possui unidades com vínculos ou alocações. Remova-os antes de excluir.');
  });
});

describe('unidades curriculares', () => {
  test('validação, duplicidade e carga horária por semestre', async () => {
    erro(await c.post('/api/unidades', { curso_id: ids.ct, nome: 'UC Sem Semestre', semestres: [] }), 400, 'Informe curso, nome e pelo menos um semestre.');
    erro(await c.post('/api/unidades', { curso_id: ids.ct, nome: 'UC Redes', semestres: [1] }), 409, 'Unidade duplicada ou curso inválido.');
    const semestres = (await c.get('/api/data')).body.semestres.filter(s => s.unidade_id === ids.redes);
    assert.deepEqual(semestres.map(s => [s.semestre, s.carga_horaria]).sort(), [[1, 40], [2, 60]]);
  });

  test('não remove um semestre que tem vínculo', async () => {
    erro(await c.put(`/api/unidades/${ids.banco}`, { curso_id: ids.ct, nome: 'UC Banco de Dados', semestres: [2] }), 409,
      'A unidade tem vínculos ou alocações em um semestre que você tentou remover.');
    assert.deepEqual((await c.put(`/api/unidades/${ids.banco}`, { curso_id: ids.ct, nome: 'UC Banco de Dados', semestres: [1, 3], cargas: { 3: 20 } })).body, { ok: true });
  });

  test('unidade com vínculo não pode ser excluída', async () => {
    erro(await c.del(`/api/unidades/${ids.banco}`, { senha: SENHA_ADMIN }), 409, 'Esta unidade possui vínculos ou alocações. Remova-os antes de excluir.');
  });
});

describe('turmas', () => {
  test('CAI: manhã ou tarde, sem letra, uma de cada', async () => {
    erro(await c.post('/api/turmas', { curso_id: ids.cai, turno: 'integral' }), 400, 'Turmas de CAI são da manhã ou da tarde.');
    const r = await c.post('/api/turmas', { curso_id: ids.cai, turno: 'tarde', nome: 'B' });
    assert.equal(r.status, 200);
    const t = (await c.get('/api/data')).body.turmas.find(x => x.id === r.body.id);
    assert.equal(t.nome, null);
    assert.equal(t.turno, 'tarde');
    erro(await c.post('/api/turmas', { curso_id: ids.cai, turno: 'tarde' }), 409, 'Este curso já tem a turma da tarde.');
  });

  test('CT: sempre integral, turma A (B só em Eletroeletrônica)', async () => {
    erro(await c.post('/api/turmas', { curso_id: ids.ct, turno: 'manha' }), 400, 'Turmas de curso CT são sempre em período integral.');
    erro(await c.post('/api/turmas', { curso_id: ids.ct, nome: 'C' }), 400, 'Turmas de CT são A ou B.');
    erro(await c.post('/api/turmas', { curso_id: ids.ct, nome: 'B' }), 400, 'Somente o curso CT Eletroeletrônica tem turma B. Os demais cursos CT têm só a turma A.');
    const r = await c.post('/api/turmas', { curso_id: ids.ct });
    assert.equal(r.status, 200);
    assert.equal((await c.get('/api/data')).body.turmas.find(x => x.id === r.body.id).turno, 'integral');
    erro(await c.post('/api/turmas', { curso_id: ids.ct, nome: 'A' }), 409, 'Este curso já tem a turma A.');

    const eletro = (await c.post('/api/cursos', { tipo: 'CT', titulo: 'Eletroeletrônica' })).body.id;
    assert.equal((await c.post('/api/turmas', { curso_id: eletro, nome: 'B' })).status, 200);
  });

  test('curso e turma inexistentes dão 404; exclusão com senha', async () => {
    erro(await c.post('/api/turmas', { curso_id: 999999, turno: 'manha' }), 404, 'Curso não encontrado.');
    erro(await c.put('/api/turmas/999999', { curso_id: ids.cai, turno: 'manha' }), 404, 'Turma não encontrada.');
    const id = (await c.post('/api/turmas', { curso_id: ids.cai, turno: 'manha' })).body.id;
    assert.deepEqual((await c.del(`/api/turmas/${id}`, { senha: SENHA_ADMIN })).body, { ok: true });
  });
});

describe('ambientes', () => {
  test('validação da capacidade e da identificação', async () => {
    erro(await c.post('/api/ambientes', { identificacao: '', numero_postos: 10 }), 400, 'Informe a identificação do ambiente.');
    erro(await c.post('/api/ambientes', { identificacao: 'Sala X', numero_postos: 0 }), 400, 'Informe quantos alunos o ambiente comporta.');
    erro(await c.post('/api/ambientes', { identificacao: 'Sala X', numero_postos: '12.5' }), 400, 'A capacidade deve ser um número inteiro de alunos.');
    erro(await c.post('/api/ambientes', { identificacao: 'Sala X', numero_postos: 1000 }), 400, 'A capacidade deve ser de 1 a 999 alunos.');
    erro(await c.post('/api/ambientes', { identificacao: 'Lab Teste', numero_postos: 10 }), 409, 'Esse ambiente já está cadastrado.');
    erro(await c.put(`/api/ambientes/${ids.ambiente2}`, { identificacao: 'Lab Teste', numero_postos: 10 }), 409, 'Este ambiente já está cadastrado ou possui dados inválidos.');
  });

  test('ambiente com alocação não pode ser excluído', async () => {
    const v = (await c.get('/api/data')).body.vinculos.find(x => x.docente_id === ids.outroIfp3);
    await c.post('/api/alocacoes', { vinculo_ids: [v.id], ambiente_ids: [ids.ambiente], periodo: 'manha', dias_semana: [2] });
    erro(await c.del(`/api/ambientes/${ids.ambiente}`, { senha: SENHA_ADMIN }), 409, 'Este ambiente possui alocações. Remova as alocações antes de excluir.');
  });

  describe('imagem', () => {
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
    const enviar = (id, corpo, tipo) => c.req('PUT', `/api/ambientes/${id}/imagem`, { body: corpo, headers: { 'Content-Type': tipo } });

    test('sem imagem dá 404; formato é conferido pelo conteúdo', async () => {
      erro(await c.get(`/api/ambientes/${ids.ambiente2}/imagem`), 404, 'Este ambiente não possui imagem.');
      erro(await enviar(ids.ambiente2, 'texto', 'text/plain'), 415, 'Envie uma imagem JPG ou PNG.');
      erro(await enviar(ids.ambiente2, Buffer.from('não sou png'), 'image/png'), 415, 'Formato não aceito. Envie uma imagem JPG ou PNG.');
      erro(await enviar(999999, PNG, 'image/png'), 404, 'Ambiente não encontrado.');
    });

    test('PNG válido é salvo e servido com CSP restrita; acima de 5 MB é recusado', async () => {
      assert.deepEqual((await enviar(ids.ambiente2, PNG, 'image/png')).body, { ok: true });
      const r = await c.req('GET', `/api/ambientes/${ids.ambiente2}/imagem`);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'image/png');
      assert.equal(r.headers.get('content-security-policy'), "default-src 'none'");
      assert.ok((await c.get('/api/data')).body.ambientes.find(a => a.id === ids.ambiente2).imagem_em);

      erro(await enviar(ids.ambiente2, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'image/png'), 413, 'Arquivo muito grande. O limite é de 5 MB.');
    });

    test('remover a imagem exige senha', async () => {
      erro(await c.del(`/api/ambientes/${ids.ambiente2}/imagem`, {}), 400, 'Informe sua senha para confirmar a remoção.');
      assert.deepEqual((await c.del(`/api/ambientes/${ids.ambiente2}/imagem`, { senha: SENHA_ADMIN })).body, { ok: true });
      assert.equal((await c.get(`/api/ambientes/${ids.ambiente2}/imagem`)).status, 404);
    });
  });
});
