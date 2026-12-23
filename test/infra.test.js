// Contrato da infraestrutura: backup (cópia, integridade, retenção, envio ao Azure Blob) e /healthz.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';

import { Cliente, cenario, criarAdmin, iniciarApp } from './helpers.js';

// Servidor que imita o Azure Blob: registra o que recebeu e responde com o status configurado.
function blobFalso() {
  const recebidos = [];
  const srv = http.createServer((req, res) => {
    let bytes = 0;
    req.on('data', c => { bytes += c.length; });
    req.on('end', () => { recebidos.push({ method: req.method, url: req.url, tipo: req.headers['x-ms-blob-type'], bytes }); res.writeHead(srv.status).end(); });
  });
  srv.status = 201;
  srv.recebidos = recebidos;
  return new Promise(resolve => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

let app, blob, backup, config;
before(async () => {
  blob = await blobFalso();
  app = await iniciarApp({ SIPAE_BACKUP_KEEP: '2', SIPAE_BACKUP_BLOB_URL: `http://127.0.0.1:${blob.address().port}/sipae-backups?sv=2022-11-02&sp=cw&sig=SEGREDO` });
  await cenario(await criarAdmin(app.url));
  backup = await import('../src/backup.js');
  config = await import('../src/config.js');
});
after(async () => { blob.close(); await app.fechar(); });

const contagens = arquivo => {
  const d = new DatabaseSync(arquivo, { readOnly: true });
  try { return ['docente', 'curso', 'unidade_curricular', 'ambiente', 'usuario'].map(t => d.prepare(`select count(*) n from ${t}`).get().n); } finally { d.close(); }
};

describe('backup', () => {
  test('gera uma cópia íntegra com o mesmo conteúdo e a envia ao Blob', async () => {
    const arquivo = await backup.fazerBackup();
    assert.match(path.basename(arquivo), /^sipae-backup-\d{4}-\d{2}-\d{2}T\d{6}Z\.db$/);
    assert.deepEqual(contagens(arquivo), contagens(process.env.SIPAE_DB_PATH));

    const [envio] = blob.recebidos;
    assert.equal(envio.method, 'PUT');
    assert.equal(envio.url, `/sipae-backups/${path.basename(arquivo)}?sv=2022-11-02&sp=cw&sig=SEGREDO`);
    assert.equal(envio.tipo, 'BlockBlob');
    assert.equal(envio.bytes, fs.statSync(arquivo).size);
  });

  test('mantém só as SIPAE_BACKUP_KEEP cópias mais recentes', async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise(r => setTimeout(r, 1100)); // nomes têm resolução de 1 s
      await backup.fazerBackup();
    }
    assert.equal(fs.readdirSync(config.BACKUP_DIR).filter(f => f.startsWith('sipae-backup-')).length, 2);
  });

  test('se o Blob recusar, falha sem expor a credencial e mantém a cópia local', async () => {
    blob.status = 403;
    await new Promise(r => setTimeout(r, 1100));
    await assert.rejects(backup.fazerBackup(), err => {
      assert.equal(err.message, 'Azure Blob respondeu 403 Forbidden');
      assert.doesNotMatch(err.message, /SEGREDO/);
      return true;
    });
    assert.equal(fs.readdirSync(config.BACKUP_DIR).length, 3);
    blob.status = 201;
  });
});

describe('/healthz', () => {
  test('responde 503 quando o banco não está acessível', async () => {
    const c = new Cliente(app.url);
    assert.equal((await c.get('/healthz')).status, 200);
    const { db } = await import('../src/db.js');
    db().close();
    const r = await c.get('/healthz');
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, { ok: false });
  });
});
