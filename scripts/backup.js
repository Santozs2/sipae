// Backup manual do banco: `npm run backup`. Usa as mesmas variáveis do servidor (SIPAE_DB_PATH, SIPAE_BACKUP_*).
import { fazerBackup } from '../src/backup.js';

try {
  console.log(`Backup salvo em ${await fazerBackup()}`);
} catch (err) {
  console.error('BACKUP FALHOU:', err.message);
  process.exitCode = 1;
}
