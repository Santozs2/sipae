// Hash de senhas compatível com o formato do Werkzeug (usado pela versão Python do SIPAE),
// para que as senhas já cadastradas no banco continuem válidas.
//   scrypt:N:r:p$salt$hexhash   (padrão)
//   pbkdf2:sha256:iter$salt$hexhash
import crypto from 'node:crypto';

const SALT_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SCRYPT = { N: 32768, r: 8, p: 1 };

function genSalt(length = 16) {
  let s = '';
  for (let i = 0; i < length; i++) s += SALT_CHARS[crypto.randomInt(SALT_CHARS.length)];
  return s;
}

function scryptHex(password, salt, N, r, p) {
  return crypto.scryptSync(password, salt, 64, { N, r, p, maxmem: 132 * N * r * p + 1024 * 1024 }).toString('hex');
}

export function generatePasswordHash(password) {
  const salt = genSalt();
  const { N, r, p } = SCRYPT;
  return `scrypt:${N}:${r}:${p}$${salt}$${scryptHex(String(password), salt, N, r, p)}`;
}

export function checkPasswordHash(stored, password) {
  if (typeof stored !== 'string' || stored.split('$').length !== 3) return false;
  const [method, salt, expected] = stored.split('$');
  const parts = method.split(':');
  let actual;
  try {
    if (parts[0] === 'scrypt') {
      const [, N = 32768, r = 8, p = 1] = parts.map(Number);
      actual = scryptHex(String(password), salt, N, r, p);
    } else if (parts[0] === 'pbkdf2') {
      const digest = parts[1] || 'sha256';
      const iterations = Number(parts[2] || 600000);
      const keylen = crypto.createHash(digest).digest().length;
      actual = crypto.pbkdf2Sync(String(password), salt, iterations, keylen, digest).toString('hex');
    } else {
      return false;
    }
  } catch {
    return false;
  }
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
