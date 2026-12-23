// Cadastro de turmas por curso.
// CAI: sem letra; o curso pode ter a turma da manhã e a da tarde.
// CT: sempre integral; turma A em todos os cursos e turma B só em Eletroeletrônica.
import { Router } from 'express';

import { get, run } from '../db.js';
import { body, handler, isConstraintError, toInt } from '../utils.js';

const router = Router();

const semAcento = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Único curso técnico com duas turmas (A e B).
export const permiteTurmaB = curso => curso.tipo === 'CT' && semAcento(curso.titulo).includes('eletroeletronica');
const TURNO_NOME = { manha: 'manhã', tarde: 'tarde' };

// Valida e normaliza a turma conforme o tipo do curso.
function validaTurma(p) {
  const curso = get('select id,tipo,titulo from curso where id=?', toInt(p.curso_id));
  if (!curso) return { status: 404, error: 'Curso não encontrado.' };
  if (curso.tipo === 'CAI') {
    const turno = String(p.turno ?? '').trim().toLowerCase();
    if (!['manha', 'tarde'].includes(turno)) return { status: 400, error: 'Turmas de CAI são da manhã ou da tarde.' };
    return { curso, nome: null, turno };
  }
  const nome = String(p.nome ?? 'A').trim().toUpperCase() || 'A';
  if (!['A', 'B'].includes(nome)) return { status: 400, error: 'Turmas de CT são A ou B.' };
  if (nome === 'B' && !permiteTurmaB(curso)) return { status: 400, error: 'Somente o curso CT Eletroeletrônica tem turma B. Os demais cursos CT têm só a turma A.' };
  if (p.turno && p.turno !== 'integral') return { status: 400, error: 'Turmas de curso CT são sempre em período integral.' };
  return { curso, nome, turno: 'integral' };
}

const duplicada = t => t.nome ? `Este curso já tem a turma ${t.nome}.` : `Este curso já tem a turma da ${TURNO_NOME[t.turno]}.`;

function salvar(res, t, sql, ...args) {
  try {
    const r = run(sql, ...args);
    res.json({ ok: true, id: r.lastInsertRowid ? Number(r.lastInsertRowid) : undefined });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json({ error: duplicada(t) });
    throw err;
  }
}

router.post('/api/turmas', handler((req, res) => {
  const t = validaTurma(body(req));
  if (t.error) return res.status(t.status).json({ error: t.error });
  salvar(res, t, 'insert into turma(curso_id,nome,turno) values(?,?,?)', t.curso.id, t.nome, t.turno);
}));

router.put('/api/turmas/:id(\\d+)', handler((req, res) => {
  const id = Number(req.params.id);
  if (!get('select id from turma where id=?', id)) return res.status(404).json({ error: 'Turma não encontrada.' });
  const t = validaTurma(body(req));
  if (t.error) return res.status(t.status).json({ error: t.error });
  salvar(res, t, 'update turma set curso_id=?,nome=?,turno=? where id=?', t.curso.id, t.nome, t.turno, id);
}));

router.delete('/api/turmas/:id(\\d+)', handler((req, res) => {
  run('delete from turma where id=?', Number(req.params.id));
  res.json({ ok: true });
}));

export default router;
