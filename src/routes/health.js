// Verificação de saúde para o Azure App Service e o HEALTHCHECK do Docker (pública, sem sessão).
import { Router } from 'express';

import { get } from '../db.js';

const router = Router();

router.get('/healthz', (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    // Lê uma tabela (e não só 'select 1') para garantir que o arquivo do banco está acessível.
    get('select count(*) n from usuario');
    res.json({ ok: true });
  } catch (err) {
    console.error('healthz: banco indisponível', err.message);
    res.status(503).json({ ok: false });
  }
});

export default router;
