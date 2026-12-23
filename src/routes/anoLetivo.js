// Ano letivo ativo do sistema: só administradores trocam, sempre com a senha (conferida em security.js).
// Trocar o ano não apaga nada: vínculos e alocações de cada ano continuam guardados no banco.
import { Router } from 'express';

import { ANO_MAX, ANO_MIN, anoAtivo, definirAnoAtivo } from '../db.js';
import { body, denyIfNotAdmin, handler, toInt } from '../utils.js';

const router = Router();

router.put('/api/ano-letivo', handler((req, res) => {
  if (denyIfNotAdmin(req, res)) return;
  const ano = toInt(body(req).ano);
  if (!ano || ano < ANO_MIN || ano > ANO_MAX) return res.status(400).json({ error: `Informe um ano entre ${ANO_MIN} e ${ANO_MAX}.` });
  const anterior = anoAtivo();
  if (ano === anterior) return res.status(400).json({ error: `O ano letivo ativo já é ${ano}.` });
  definirAnoAtivo(ano);
  res.json({ ok: true, ano, anterior });
}));

export default router;
