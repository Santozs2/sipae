// Backup do banco: cópia consistente (VACUUM INTO) conferida com integrity_check, retenção local
// e envio opcional ao Azure Blob Storage por URL SAS (sem SDK; só fetch).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { BACKUP_BLOB_URL, BACKUP_DIR, BACKUP_INTERVAL_MS, BACKUP_KEEP } from './config.js';
import { db } from './db.js';

const PREFIXO = 'sipae-backup-';

// sipae-backup-2026-12-23T031500Z.db (UTC, ordena por nome).
const nomeDoArquivo = (data = new Date()) => `${PREFIXO}${data.toISOString().slice(0, 19).replace(/:/g, '')}Z.db`;

function conferirIntegridade(arquivo) {
  const copia = new DatabaseSync(arquivo, { readOnly: true });
  try {
    const r = copia.prepare('pragma integrity_check').get();
    if (r?.integrity_check !== 'ok') throw new Error(`integrity_check falhou: ${JSON.stringify(r)}`);
  } finally {
    copia.close();
  }
}

// Envia o arquivo para o contêiner da URL SAS (precisa das permissões Create e Write).
async function enviarParaBlob(arquivo, nome) {
  const url = new URL(BACKUP_BLOB_URL);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${nome}`;
  const r = await fetch(url, {
    method: 'PUT',
    headers: { 'x-ms-blob-type': 'BlockBlob', 'Content-Type': 'application/vnd.sqlite3' },
    body: fs.readFileSync(arquivo),
    signal: AbortSignal.timeout(120_000),
  });
  // A mensagem nunca inclui a URL: a query string é a credencial.
  if (!r.ok) throw new Error(`Azure Blob respondeu ${r.status} ${r.statusText}`);
}

function aplicarRetencao() {
  const antigos = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith(PREFIXO) && f.endsWith('.db')).sort().slice(0, -BACKUP_KEEP);
  for (const f of antigos) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
}

// Faz um backup completo e devolve o caminho da cópia local.
export async function fazerBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const nome = nomeDoArquivo();
  const arquivo = path.join(BACKUP_DIR, nome);
  db().prepare('vacuum into ?').run(arquivo);
  try {
    conferirIntegridade(arquivo);
  } catch (err) {
    fs.rmSync(arquivo, { force: true });
    throw err;
  }
  if (BACKUP_BLOB_URL) await enviarParaBlob(arquivo, nome);
  aplicarRetencao();
  return arquivo;
}

async function backupAgendado() {
  try {
    const arquivo = await fazerBackup();
    console.log(`Backup concluído: ${path.basename(arquivo)}${BACKUP_BLOB_URL ? ' (enviado ao Azure Blob)' : ''}`);
  } catch (err) {
    console.error('BACKUP FALHOU:', err.message);
  }
}

// Primeiro backup 1 minuto após subir (não atrasa o start) e depois a cada intervalo.
export function agendarBackups() {
  if (!BACKUP_INTERVAL_MS) return;
  setTimeout(backupAgendado, 60_000).unref();
  setInterval(backupAgendado, BACKUP_INTERVAL_MS).unref();
}
