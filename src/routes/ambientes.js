// Cadastro de ambientes de ensino.
import express, { Router } from 'express';

import { get, run } from '../db.js';
import { body, handler, isConstraintError, str } from '../utils.js';

const router = Router();

// Capacidade de alunos do ambiente (coluna numero_postos): opções 16, 20, 32, 40 ou um valor personalizado.
export const CAPACIDADE_MAX = 999;
function capacidade(p) {
  const bruto = String(p.numero_postos ?? '').trim();
  if (!bruto || bruto === '0') return { error: 'Informe quantos alunos o ambiente comporta.' };
  if (!/^\d+$/.test(bruto)) return { error: 'A capacidade deve ser um número inteiro de alunos.' };
  const n = Number(bruto);
  if (n < 1 || n > CAPACIDADE_MAX) return { error: `A capacidade deve ser de 1 a ${CAPACIDADE_MAX} alunos.` };
  return { n };
}

// Imagem do ambiente: apenas JPG/JPEG ou PNG, até 5 MB, guardada no próprio banco.
export const IMAGEM_MAX_BYTES = 5 * 1024 * 1024;
const recebeImagem = express.raw({ type: ['image/jpeg', 'image/png'], limit: IMAGEM_MAX_BYTES });

// Identifica o formato pelo conteúdo do arquivo (assinatura), não pelo nome ou cabeçalho.
function tipoDaImagem(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length >= 8 && png.every((b, i) => buf[i] === b)) return 'image/png';
  return null;
}

router.post('/api/ambientes', handler((req, res) => {
  const p = body(req), nome = str(p.identificacao).trim();
  if (!nome) return res.status(400).json({ error: 'Informe a identificação do ambiente.' });
  const cap = capacidade(p);
  if (cap.error) return res.status(400).json({ error: cap.error });
  try {
    const { lastInsertRowid } = run('insert into ambiente(identificacao,numero_postos) values(?,?)', nome, cap.n);
    res.json({ ok: true, id: Number(lastInsertRowid) });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json({ error: 'Esse ambiente já está cadastrado.' });
    throw err;
  }
}));

router.put('/api/ambientes/:id(\\d+)', handler((req, res) => {
  const p = body(req), nome = str(p.identificacao).trim();
  if (!nome) return res.status(400).json({ error: 'Informe a identificação do ambiente.' });
  const cap = capacidade(p);
  if (cap.error) return res.status(400).json({ error: cap.error });
  try {
    run('update ambiente set identificacao=?,numero_postos=? where id=?', nome, cap.n, Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json({ error: 'Este ambiente já está cadastrado ou possui dados inválidos.' });
    throw err;
  }
}));

router.delete('/api/ambientes/:id(\\d+)', handler((req, res) => {
  try {
    run('delete from ambiente where id=?', Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    if (isConstraintError(err)) return res.status(409).json({ error: 'Este ambiente possui alocações. Remova as alocações antes de excluir.' });
    throw err;
  }
}));

router.get('/api/ambientes/:id(\\d+)/imagem', handler((req, res) => {
  const img = get('select mime,dados,atualizada_em from ambiente_imagem where ambiente_id=?', Number(req.params.id));
  if (!img) return res.status(404).json({ error: 'Este ambiente não possui imagem.' });
  res.set({
    'Content-Type': img.mime,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  res.send(Buffer.from(img.dados));
}));

router.put('/api/ambientes/:id(\\d+)/imagem', recebeImagem, handler((req, res) => {
  const id = Number(req.params.id);
  if (!get('select id from ambiente where id=?', id)) return res.status(404).json({ error: 'Ambiente não encontrado.' });
  const dados = Buffer.isBuffer(req.body) ? req.body : null;
  if (!dados || !dados.length) return res.status(415).json({ error: 'Envie uma imagem JPG ou PNG.' });
  const mime = tipoDaImagem(dados);
  if (!mime) return res.status(415).json({ error: 'Formato não aceito. Envie uma imagem JPG ou PNG.' });
  run(`insert into ambiente_imagem(ambiente_id,mime,dados,atualizada_em) values(?,?,?,strftime('%Y-%m-%d %H:%M:%f','now'))
    on conflict(ambiente_id) do update set mime=excluded.mime,dados=excluded.dados,atualizada_em=excluded.atualizada_em`, id, mime, dados);
  res.json({ ok: true });
}));

router.delete('/api/ambientes/:id(\\d+)/imagem', handler((req, res) => {
  run('delete from ambiente_imagem where ambiente_id=?', Number(req.params.id));
  res.json({ ok: true });
}));

export default router;
