// Cadastro de cursos e unidades curriculares.
import { Router } from 'express';

import { all, get, run, tx } from '../db.js';
import { body, handler, isConstraintError, pyInt, str } from '../utils.js';

const router = Router();
const TIPOS = ['CAI', 'CT'];

// Responde 409 com a mensagem se o erro for de restrição do SQLite; senão repassa o erro.
const onConstraint = (res, message) => err => {
  if (isConstraintError(err)) return res.status(409).json({ error: message });
  throw err;
};

// --- Cursos ---

router.post('/api/cursos', handler((req, res) => {
  const p = body(req), tipo = p.tipo, titulo = str(p.titulo).trim();
  if (!TIPOS.includes(tipo) || !titulo) return res.status(400).json({ error: 'Informe tipo e título do curso.' });
  try {
    const { lastInsertRowid } = run('insert into curso(tipo,titulo) values(?,?)', tipo, titulo);
    res.json({ ok: true, id: Number(lastInsertRowid) });
  } catch (err) { onConstraint(res, 'Esse curso já está cadastrado.')(err); }
}));

router.put('/api/cursos/:id(\\d+)', handler((req, res) => {
  const p = body(req), tipo = p.tipo, titulo = str(p.titulo).trim();
  if (!TIPOS.includes(tipo) || !titulo) return res.status(400).json({ error: 'Informe tipo e título do curso.' });
  try {
    const id = Number(req.params.id);
    // CAI e CT organizam as turmas de jeitos diferentes: só troca o tipo de um curso sem turmas.
    const atual = get('select tipo from curso where id=?', id);
    if (atual && atual.tipo !== tipo && get('select id from turma where curso_id=? limit 1', id)) {
      return res.status(409).json({ error: 'Este curso tem turmas cadastradas. Exclua as turmas antes de mudar o tipo do curso.' });
    }
    run('update curso set tipo=?,titulo=? where id=?', tipo, titulo, id);
    res.json({ ok: true });
  } catch (err) { onConstraint(res, 'Já existe um curso com esse tipo e título.')(err); }
}));

router.delete('/api/cursos/:id(\\d+)', handler((req, res) => {
  try {
    run('delete from curso where id=?', Number(req.params.id));
    res.json({ ok: true });
  } catch (err) { onConstraint(res, 'Este curso possui unidades com vínculos ou alocações. Remova-os antes de excluir.')(err); }
}));

// --- Unidades curriculares ---

const cargaDe = (p, semestre) => pyInt((p.cargas ?? {})[String(semestre)] ?? 0);

router.post('/api/unidades', handler((req, res) => {
  const p = body(req), nome = str(p.nome).trim(), curso = p.curso_id, semestres = p.semestres ?? [];
  if (!nome || !curso || !semestres.length) return res.status(400).json({ error: 'Informe curso, nome e pelo menos um semestre.' });
  try {
    tx(() => {
      const uid = run('insert into unidade_curricular(curso_id,nome) values(?,?)', curso, nome).lastInsertRowid;
      for (const s of semestres) run('insert into unidade_semestre(unidade_id,semestre,carga_horaria) values(?,?,?)', uid, pyInt(s), cargaDe(p, s));
    });
    res.json({ ok: true });
  } catch (err) { onConstraint(res, 'Unidade duplicada ou curso inválido.')(err); }
}));

router.put('/api/unidades/:id(\\d+)', handler((req, res) => {
  const id = Number(req.params.id), p = body(req), nome = str(p.nome).trim(), curso = p.curso_id;
  const semestres = [...new Set((p.semestres ?? []).map(pyInt).filter(s => s >= 1 && s <= 4))].sort((a, b) => a - b);
  if (!nome || !curso || !semestres.length) return res.status(400).json({ error: 'Informe curso, nome e pelo menos um semestre.' });
  try {
    const ok = tx(() => {
      const usados = all('select semestre from alocacao where unidade_id=? union select semestre from vinculo where unidade_id=?', id, id).map(r => r.semestre);
      if (!usados.every(s => semestres.includes(s))) return false;
      run('update unidade_curricular set curso_id=?,nome=? where id=?', curso, nome, id);
      run('delete from unidade_semestre where unidade_id=?', id);
      for (const s of semestres) run('insert into unidade_semestre(unidade_id,semestre,carga_horaria) values(?,?,?)', id, s, cargaDe(p, s));
      return true;
    });
    if (!ok) return res.status(409).json({ error: 'A unidade tem vínculos ou alocações em um semestre que você tentou remover.' });
    res.json({ ok: true });
  } catch (err) { onConstraint(res, 'Unidade duplicada ou curso inválido.')(err); }
}));

router.delete('/api/unidades/:id(\\d+)', handler((req, res) => {
  try {
    run('delete from unidade_curricular where id=?', Number(req.params.id));
    res.json({ ok: true });
  } catch (err) { onConstraint(res, 'Esta unidade possui vínculos ou alocações. Remova-os antes de excluir.')(err); }
}));

export default router;
