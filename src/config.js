// Configurações da aplicação lidas das variáveis de ambiente.
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Raiz do projeto (pasta que contém server.js, static/, seed.json).
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STATIC_DIR = path.join(ROOT, 'static');
export const SEED_FILE = path.join(ROOT, 'seed.json');
export const INITIAL_DB = path.join(ROOT, 'initial-sipae.db');

export const DB_PATH = process.env.SIPAE_DB_PATH || path.join(ROOT, 'sipae.db');

export const IS_PRODUCTION = process.env.SIPAE_ENV === 'production';
// Chave que assina o cookie de sessão. Em produção é obrigatória: sem ela o servidor não sobe,
// em vez de gerar uma chave nova a cada início (o que desconectaria todos a cada deploy/reinício).
const chaveEnv = process.env.SIPAE_SECRET_KEY;
if (IS_PRODUCTION && !chaveEnv) {
  throw new Error('SIPAE_SECRET_KEY não definida. Em produção (SIPAE_ENV=production) defina uma chave longa e aleatória, ex.: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"');
}
if (IS_PRODUCTION && chaveEnv.length < 32) console.warn('Aviso: SIPAE_SECRET_KEY tem menos de 32 caracteres. Use uma chave mais longa.');
if (!chaveEnv) console.warn('Aviso: SIPAE_SECRET_KEY não definida; usando uma chave temporária. As sessões terminam quando o servidor reinicia.');
export const SECRET_KEY = chaveEnv || crypto.randomBytes(48).toString('base64url');

export const HOST = process.env.SIPAE_HOST || '127.0.0.1';
export const PORT = parseInt(process.env.PORT || '8000', 10);

export const SESSION_MAX_AGE_MS = 28800 * 1000; // 8 horas

// Limite de tentativas da senha exigida para remover registros.
export const REMOVAL_MAX_ATTEMPTS = Math.max(1, parseInt(process.env.SIPAE_REMOVAL_MAX_ATTEMPTS || '2', 10));
export const REMOVAL_LOCK_MS = Math.max(1, parseInt(process.env.SIPAE_REMOVAL_LOCK_SECONDS || '300', 10)) * 1000;
// Depois desse tempo sem errar, o contador de tentativas volta a zero.
export const REMOVAL_WINDOW_MS = Math.max(1, parseInt(process.env.SIPAE_REMOVAL_WINDOW_SECONDS || '900', 10)) * 1000;

// Limite de tentativas de login (por usuário e por endereço IP) e tempo de bloqueio.
const envInt = (nome, padrao) => Math.max(1, parseInt(process.env[nome] || String(padrao), 10) || padrao);
export const LOGIN_MAX_ATTEMPTS = envInt('SIPAE_LOGIN_MAX_ATTEMPTS', 5);
export const LOGIN_IP_MAX_ATTEMPTS = envInt('SIPAE_LOGIN_IP_MAX_ATTEMPTS', 20);
export const LOGIN_LOCK_MS = envInt('SIPAE_LOGIN_LOCK_SECONDS', 900) * 1000;
export const LOGIN_WINDOW_MS = envInt('SIPAE_LOGIN_WINDOW_SECONDS', 900) * 1000;

// Backup do banco. Em produção roda sozinho a cada SIPAE_BACKUP_INTERVAL_HOURS (0 desliga);
// em desenvolvimento só roda se a variável for definida. Cópias locais em SIPAE_BACKUP_DIR,
// mantendo as SIPAE_BACKUP_KEEP mais recentes; com SIPAE_BACKUP_BLOB_URL (URL SAS do contêiner)
// cada cópia também é enviada ao Azure Blob Storage.
export const BACKUP_DIR = process.env.SIPAE_BACKUP_DIR || path.join(path.dirname(path.resolve(DB_PATH)), 'backups');
const intervaloEnv = process.env.SIPAE_BACKUP_INTERVAL_HOURS;
// Limitado a ~24 dias (máximo do setInterval).
export const BACKUP_INTERVAL_MS = Math.min(2 ** 31 - 1, Math.max(0, Number(intervaloEnv ?? (IS_PRODUCTION ? 24 : 0)) || 0) * 3600 * 1000);
export const BACKUP_KEEP = envInt('SIPAE_BACKUP_KEEP', 14);
export const BACKUP_BLOB_URL = process.env.SIPAE_BACKUP_BLOB_URL || '';
if (IS_PRODUCTION && BACKUP_INTERVAL_MS && !BACKUP_BLOB_URL) console.warn('Aviso: SIPAE_BACKUP_BLOB_URL não definida; os backups ficam só no mesmo armazenamento do banco.');
