// Alocação docente em duas etapas: vínculos (etapa 1) e ambientes de atuação (etapa 2).
import { Router } from 'express';

import { all, anoAtivo, get, run, tx } from '../db.js';
import { body, handler, toInt } from '../utils.js';
import { CARGO_NOMES, CARGOS } from './docentes.js';

const router = Router();

const placeholders = n => Array(n).fill('?').join(',');
// Outro usuário trocou o ano letivo enquanto esta tela estava aberta.
const anoMudou = ativo => `O ano letivo ativo agora é ${ativo}. Atualize a página para continuar.`;

// Etapa 1: define quais unidades curriculares o docente ministra em um curso/ano.
// Sem "semestre", vale o curso inteiro: cada unidade marcada é vinculada em todos os semestres em que é ofertada.
// Com "semestre" (1 a 4), o grupo é só aquele semestre (compatibilidade).
// O conjunto enviado substitui o atual desse grupo; unidades desmarcadas perdem também suas alocações.
const salvarVinculos = handler((req, res) => {
  const p = body(req);
  const docente = toInt(p.docente_id), curso = toInt(p.curso_id), ativo = anoAtivo(), ano = toInt(p.ano) || ativo;
  if (ano !== ativo) return res.status(409).json({ error: anoMudou(ativo) });
  const cursoInteiro = p.semestre === undefined || p.semestre === null || p.semestre === '';
  const semestre = cursoInteiro ? null : toInt(p.semestre);
  const unidades = new Set((p.unidade_ids || []).map(toInt));
  if (!docente || !curso || (!cursoInteiro && ![1, 2, 3, 4].includes(semestre)) || unidades.has(null)) return res.status(400).json({ error: 'Informe professor, curso e unidades curriculares válidas.' });
  let result;
  try {
    result = tx(() => salvarGrupo(docente, curso, ano, cursoInteiro, semestre, unidades));
  } catch (err) {
    // Conflito de unidade já ocupada: desfaz a transação inteira (inclusive remoções) e avisa.
    if (err.resposta) return res.status(err.resposta.status).json({ error: err.resposta.error });
    throw err;
  }
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true, alocacoes_removidas: result.removidas });
});

// Valida e grava o grupo de vínculos de um docente em um curso/ano (roda dentro de uma transação).
function salvarGrupo(docente, curso, ano, cursoInteiro, semestre, unidades) {
  const d = get('select habilitado,cargo,atuacao from docente where id=?', docente);
  if (!d) return { status: 404, error: 'Professor não encontrado.' };
  if (unidades.size && !d.habilitado) return { status: 400, error: 'Selecione um docente habilitado.' };
  // O tipo do curso precisa estar na atuação do docente e ser permitido pelo cargo (CT: IFP 3, Professor ou Professor Educação Superior).
  const c = get('select tipo from curso where id=?', curso);
  if (!c) return { status: 404, error: 'Curso não encontrado.' };
  const atuacao = String(d.atuacao || '').split(',').map(x => x.trim().toUpperCase());
  if (unidades.size && d.cargo && !CARGOS[d.cargo].includes(c.tipo)) return { status: 400, error: `Docentes com cargo ${CARGO_NOMES[d.cargo]} não podem atuar em cursos ${c.tipo}. Cursos CT exigem o cargo IFP 3, Professor ou Professor Educação Superior.` };
  if (unidades.size && !atuacao.includes(c.tipo)) return { status: 400, error: `Este docente não está habilitado a atuar em cursos ${c.tipo}. Ajuste a atuação no cadastro do docente.` };
  // Pares (unidade, semestre) ofertados no grupo: o curso inteiro ou só o semestre pedido.
  const ofertas = cursoInteiro
    ? all('select u.id unidade_id, s.semestre from unidade_curricular u join unidade_semestre s on s.unidade_id=u.id where u.curso_id=?', curso)
    : all('select u.id unidade_id, s.semestre from unidade_curricular u join unidade_semestre s on s.unidade_id=u.id where u.curso_id=? and s.semestre=?', curso, semestre);
  const validas = new Set(ofertas.map(r => r.unidade_id));
  if ([...unidades].some(u => !validas.has(u))) return { status: 400, error: cursoInteiro ? 'Há unidade curricular que não pertence a este curso ou não tem semestre definido.' : 'Há unidade curricular que não pertence a este curso ou não é ofertada neste semestre.' };
  const desejados = new Set(ofertas.filter(r => unidades.has(r.unidade_id)).map(r => `${r.unidade_id}|${r.semestre}`));
  const atuais = cursoInteiro
    ? all('select v.id,v.unidade_id,v.semestre from vinculo v join unidade_curricular u on u.id=v.unidade_id where v.docente_id=? and u.curso_id=? and v.ano=?', docente, curso, ano)
    : all('select v.id,v.unidade_id,v.semestre from vinculo v join unidade_curricular u on u.id=v.unidade_id where v.docente_id=? and u.curso_id=? and v.semestre=? and v.ano=?', docente, curso, semestre, ano);
  let removidas = 0;
  for (const { id: vid, unidade_id: uid, semestre: sem } of atuais) {
    if (desejados.has(`${uid}|${sem}`)) continue;
    removidas += Number(run('delete from alocacao where docente_id=? and unidade_id=? and semestre=? and ano=?', docente, uid, sem, ano).changes);
    run('delete from vinculo where id=?', vid);
  }
  // Uma unidade curricular tem um único docente por semestre/ano: recusa se outro docente já a ocupa.
  const ocupadas = [];
  for (const key of desejados) {
    const [uid, sem] = key.split('|').map(Number);
    const outro = get('select d.nome docente,u.nome unidade from vinculo v join docente d on d.id=v.docente_id join unidade_curricular u on u.id=v.unidade_id where v.unidade_id=? and v.semestre=? and v.ano=? and v.docente_id<>?', uid, sem, ano, docente);
    if (outro && !ocupadas.some(o => o.unidade === outro.unidade)) ocupadas.push(outro);
  }
  if (ocupadas.length) {
    const lista = ocupadas.map(o => `"${o.unidade}" (${o.docente})`).join(', ');
    throw Object.assign(new Error('ocupada'), { resposta: { status: 409, error: ocupadas.length === 1 ? `A unidade curricular ${lista} já está alocada a outro docente. Cada unidade só pode ter um docente.` : `Estas unidades curriculares já estão alocadas a outros docentes: ${lista}. Cada unidade só pode ter um docente.` } });
  }
  for (const key of desejados) {
    const [uid, sem] = key.split('|').map(Number);
    run('insert or ignore into vinculo(docente_id,unidade_id,semestre,ano) values(?,?,?,?)', docente, uid, sem, ano);
  }
  return { removidas };
}

router.post('/api/vinculos', salvarVinculos);
router.put('/api/vinculos', salvarVinculos);

// Etapa 2: define os ambientes de atuação dos vínculos selecionados (substitui os ambientes atuais).
router.post('/api/alocacoes', handler((req, res) => {
  const p = body(req);
  const vinculos = [...new Set((p.vinculo_ids || []).map(toInt))];
  const ambientes = [...new Set((p.ambiente_ids || []).map(toInt))];
  const dias = [...new Set((p.dias_semana || []).map(toInt))].sort((a, b) => a - b);
  const periodo = p.periodo;
  if (!vinculos.length || !ambientes.length || vinculos.includes(null) || ambientes.includes(null)) return res.status(400).json({ error: 'Selecione ao menos um vínculo e um ambiente.' });
  // 'integral' não é um valor do banco: vira um registro de manhã e outro de tarde para cada dia.
  const turnos = periodo === 'integral' ? ['manha', 'tarde'] : [periodo];
  if (!['manha', 'tarde', 'integral'].includes(periodo) || !dias.length || dias.some(d => !Number.isInteger(d) || d < 1 || d > 7)) return res.status(400).json({ error: 'Selecione o período e ao menos um dia válido da semana.' });
  const result = tx(() => {
    const rows = all(`select v.*,d.habilitado from vinculo v join docente d on d.id=v.docente_id where v.id in (${placeholders(vinculos.length)})`, ...vinculos);
    if (rows.length !== vinculos.length) return { status: 404, error: 'Vínculo não encontrado. Atualize a página.' };
    if (rows.some(r => !r.habilitado)) return { status: 400, error: 'Selecione um docente habilitado.' };
    const ativo = anoAtivo();
    if (rows.some(r => r.ano !== ativo)) return { status: 409, error: anoMudou(ativo) };
    if (get(`select count(*) n from ambiente where id in (${placeholders(ambientes.length)})`, ...ambientes).n !== ambientes.length) return { status: 404, error: 'Ambiente não encontrado. Atualize a página.' };
    for (const r of rows) {
      const key = [r.docente_id, r.unidade_id, r.semestre, r.ano];
      run(`delete from alocacao where docente_id=? and unidade_id=? and semestre=? and ano=? and ambiente_id not in (${placeholders(ambientes.length)})`, ...key, ...ambientes);
      for (const a of ambientes) {
        run('insert or ignore into alocacao(docente_id,unidade_id,semestre,ano,ambiente_id) values(?,?,?,?,?)', ...key, a);
        const allocation = get('select id from alocacao where docente_id=? and unidade_id=? and semestre=? and ano=? and ambiente_id=?', ...key, a);
        run('delete from alocacao_horario where alocacao_id=?', allocation.id);
        for (const dia of dias) for (const t of turnos) run('insert into alocacao_horario(alocacao_id,dia_semana,periodo) values(?,?,?)', allocation.id, dia, t);
      }
    }
    return {};
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json({ ok: true });
}));

router.delete('/api/alocacoes/:id(\\d+)', handler((req, res) => {
  run('delete from alocacao where id=?', Number(req.params.id));
  res.json({ ok: true });
}));

export default router;
