// Ponto de entrada do SIPAE: `npm start` (ou `node server.js`).
import { HOST, PORT } from './src/config.js';
import { createApp } from './src/app.js';
import { agendarBackups } from './src/backup.js';

const app = createApp();
app.listen(PORT, HOST, () => {
  console.log(`SIPAE rodando em http://${HOST}:${PORT}`);
  agendarBackups();
});
