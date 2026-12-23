// Cadastro de docentes.
import { Router } from 'express';

import { run } from '../db.js';
import { body, handler, isConstraintError, orNull, str, truthy } from '../utils.js';

const router = Router();

// Cargos e os tipos de curso em que cada um pode atuar: CAI aceita todos; CT exige IFP 3, Professor ou Professor Educação Superior.
export const CARGOS = { IFP1: ['CAI'], IFP2: ['CAI'], IFP3: ['CAI', 'CT'], PROF: ['CAI', 'CT'], PROF_ES: ['CAI', 'CT'] };
export const CARGO_NOMES = { IFP1: 'IFP 1', IFP2: 'IFP 2', IFP3: 'IFP 3', PROF: 'Professor', PROF_ES: 'Professor Educação Superior' };
const CONTRATOS = ['HORISTA', 'MENSAL'];

// Valida cargo + atuação + contrato. Devolve { cargo, contrato, tipos } ou { error }.
function validaCargoAtuacao(p) {
  const tipos = [...new Set(str(p.atuacao).split(',').map(x => x.trim().toUpperCase()).filter(Boolean))];
  if (!tipos.length || tipos.some(x => !['CAI', 'CT'].includes(x))) return { error: 'Selecione CAI, CT ou os dois.' };
  const cargo = str(p.cargo).trim().toUpperCase();
  if (!CARGOS[cargo]) return { error: 'Selecione o cargo do docente.' };
  const proibidos = tipos.filter(x => !CARGOS[cargo].includes(x));
  if (proibidos.length) return { error: `O cargo ${CARGO_NOMES[cargo]} permite atuar somente em CAI. Para atuar em CT, o cargo precisa ser IFP 3, Professor ou Professor Educação Superior.` };
  const contrato = str(p.contrato).trim().toUpperCase();
  if (!CONTRATOS.includes(contrato)) return { error: 'Selecione o tipo de contrato: horista ou mensal.' };
  return { cargo, contrato, tipos };
}

// Editar docentes
router.patch('/api/docentes/:id(\\d+)', handler((req, res) => {
  const id = Number(req.params.id), p = body(req);
  if ('habilitado' in p && Object.keys(p).length === 1) {
    run('update docente set habilitado=? where id=?', truthy(p.habilitado) ? 1 : 0, id);
  } else {
    if (!str(p.nome).trim()) return res.status(400).json({ error: 'Informe o nome do docente.' });
    const v = validaCargoAtuacao(p);
    if (v.error) return res.status(400).json({ error: v.error });
    // O título antigo (texto livre) é preservado quando não é enviado.
    try {
      run('update docente set nome=?,cpf=?,admissao=?,titulo=coalesce(?,titulo),cargo=?,contrato=?,atuacao=?,habilitado=? where id=?',
        str(p.nome).trim(), orNull(p.cpf), orNull(p.admissao), 'titulo' in p ? str(p.titulo).trim() : null, v.cargo, v.contrato, v.tipos.join(','), truthy(p.habilitado) ? 1 : 0, id);
    } catch (err) {
      if (isConstraintError(err)) return res.status(409).json({ error: 'CPF já cadastrado ou dados inválidos.' });
      throw err;
    }
  }
  res.json({ ok: true });
}));


// Cadastrar docentes
router.post('/api/docentes', handler((req, res) => {
  const p = body(req);
  if (!str(p.nome).trim()) return res.status(400).json({ error: 'Informe o nome do docente.' });
  const v = validaCargoAtuacao(p);
  if (v.error) return res.status(400).json({ error: v.error });
  const habilitado = 'habilitado' in p ? (truthy(p.habilitado) ? 1 : 0) : 1;
  try {
    const { lastInsertRowid } = run('insert into docente(nome,cpf,admissao,titulo,cargo,contrato,atuacao,habilitado) values(?,?,?,?,?,?,?,?)',
      str(p.nome).trim(), orNull(p.cpf), orNull(p.admissao), str(p.titulo).trim(), v.cargo, v.contrato, v.tipos.join(','), habilitado);
    res.json({ ok: true, id: Number(lastInsertRowid) });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json({ error: 'CPF já cadastrado ou dados inválidos.' });
    throw err;
  }
}));


// Excluir docentes
router.delete('/api/docentes/:id(\\d+)', handler((req, res) => {
  try {
    run('delete from docente where id=?', Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json({ error: 'Este docente possui vínculos ou alocações. Remova-os antes de excluir.' });
    throw err;
  }
}));

export default router;
