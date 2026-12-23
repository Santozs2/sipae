// Monta a aplicação Express do SIPAE.
import cookieSession from 'cookie-session';
import express from 'express';

import { IS_PRODUCTION, SECRET_KEY, SESSION_MAX_AGE_MS, STATIC_DIR } from './config.js';
import { initDb } from './db.js';
import { routers } from './routes/index.js';
import { audit, protectRoutes, securityHeaders } from './security.js';

export function createApp() {
  initDb();
  const app = express();
  app.disable('x-powered-by');
  // Em produção (Azure App Service) o HTTPS termina no proxy; confia no X-Forwarded-Proto para o cookie seguro.
  if (IS_PRODUCTION) app.set('trust proxy', 1);
  app.use(securityHeaders);

  app.use(cookieSession({
    name: 'session',
    keys: [SECRET_KEY],
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PRODUCTION,
    maxAge: SESSION_MAX_AGE_MS,
  }));
  app.use(express.json());
  app.use('/static', express.static(STATIC_DIR));
  app.use(protectRoutes);
  app.use(audit);
  for (const router of routers) app.use(router);

  app.use((req, res) => res.status(404).json({ error: 'Não encontrado.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo muito grande. O limite é de 5 MB.' });
    console.error(err);
    res.status(500).json({ error: 'Erro interno do servidor.' });
  });
  return app;
}
