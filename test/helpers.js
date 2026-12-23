// Apoio aos testes de contrato: sobe o SIPAE de verdade numa porta livre, com banco temporário,
// e conversa com ele por HTTP como o front-end faz (cookie de sessão + header X-CSRF-Token).
// Cada arquivo *.test.js roda em um processo próprio (padrão do node --test), com seu próprio banco.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SENHA_ADMIN = 'senha-admin-123';

// Precisa ser chamada antes de qualquer import de src/: config.js lê as variáveis na carga.
export async function iniciarApp(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sipae-teste-'));
  Object.assign(process.env, {
    SIPAE_DB_PATH: path.join(dir, 'sipae.db'),
    SIPAE_BACKUP_DIR: path.join(dir, 'backups'),
    SIPAE_SECRET_KEY: 'chave-de-teste-com-mais-de-32-caracteres',
    ...env,
  });
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    dir,
    async fechar() {
      await new Promise(resolve => server.close(resolve));
      const { db } = await import('../src/db.js');
      try { db().close(); } catch { /* já fechado */ }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Navegador simulado: guarda os cookies e o token CSRF entre as requisições.
export class Cliente {
  constructor(url) {
    this.url = url;
    this.cookies = new Map();
    this.csrf = null;
  }

  async req(method, rota, { json, body, headers = {}, csrf = true } = {}) {
    const h = { ...headers };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf && method !== 'GET' && this.csrf) h['X-CSRF-Token'] = this.csrf;
    if (json !== undefined) {
      h['Content-Type'] = 'application/json';
      body = typeof json === 'string' ? json : JSON.stringify(json);
    }
    const r = await fetch(this.url + rota, { method, headers: h, body, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) {
      const [par] = c.split(';');
      const i = par.indexOf('=');
      this.cookies.set(par.slice(0, i).trim(), par.slice(i + 1));
    }
    const texto = await r.text();
    let dados = texto;
    try { dados = JSON.parse(texto); } catch { /* não é JSON */ }
    return { status: r.status, body: dados, headers: r.headers };
  }

  get(rota, op) { return this.req('GET', rota, op); }
  post(rota, json, op) { return this.req('POST', rota, { json, ...op }); }
  put(rota, json, op) { return this.req('PUT', rota, { json, ...op }); }
  patch(rota, json, op) { return this.req('PATCH', rota, { json, ...op }); }
  del(rota, json, op) { return this.req('DELETE', rota, { json, ...op }); }

  // Lê /api/auth-state e guarda o token CSRF atual (o login gera um token novo).
  async estado() {
    const r = await this.get('/api/auth-state');
    this.csrf = r.body.csrf;
    return r.body;
  }

  async entrar(login, senha) {
    await this.estado();
    const r = await this.post('/api/login', { login, senha });
    await this.estado();
    return r;
  }
}

// Cria o administrador inicial e devolve o cliente já logado.
export async function criarAdmin(url, login = 'admin') {
  const c = new Cliente(url);
  await c.estado();
  const r = await c.post('/api/setup', { login, senha: SENHA_ADMIN });
  if (r.status !== 200) throw new Error(`setup falhou: ${r.status} ${JSON.stringify(r.body)}`);
  await c.estado();
  return c;
}

// O administrador cria um usuário e devolve um cliente logado com ele.
export async function criarUsuario(url, admin, login, role = 'operador', senha = 'senha-usuario-123') {
  const r = await admin.post('/api/usuarios', { login, senha, role });
  if (r.status !== 200) throw new Error(`criar usuário falhou: ${r.status} ${JSON.stringify(r.body)}`);
  const c = new Cliente(url);
  await c.entrar(login, senha);
  c.id = r.body.id;
  c.senha = senha;
  return c;
}

// Monta um cenário próprio (sem depender do seed): um curso CT e um CAI, com unidades, e docentes.
export async function cenario(c) {
  const ok = r => { if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  const ct = ok(await c.post('/api/cursos', { tipo: 'CT', titulo: 'Curso Teste CT' })).id;
  const cai = ok(await c.post('/api/cursos', { tipo: 'CAI', titulo: 'Curso Teste CAI' })).id;
  ok(await c.post('/api/unidades', { curso_id: ct, nome: 'UC Redes', semestres: [1, 2], cargas: { 1: 40, 2: 60 } }));
  ok(await c.post('/api/unidades', { curso_id: ct, nome: 'UC Banco de Dados', semestres: [1] }));
  ok(await c.post('/api/unidades', { curso_id: cai, nome: 'UC Elétrica Básica', semestres: [1] }));
  const dados = (await c.get('/api/data')).body;
  const uc = nome => dados.unidades.find(u => u.nome === nome).id;
  const docente = async (nome, cargo, atuacao, extra = {}) => ok(await c.post('/api/docentes', { nome, cargo, atuacao, contrato: 'MENSAL', ...extra })).id;
  return {
    ct, cai,
    redes: uc('UC Redes'), banco: uc('UC Banco de Dados'), eletrica: uc('UC Elétrica Básica'),
    ifp3: await docente('Docente IFP3', 'IFP3', 'CAI,CT'),
    outroIfp3: await docente('Outro Docente IFP3', 'IFP3', 'CT'),
    ifp2: await docente('Docente IFP2', 'IFP2', 'CAI'),
    soCai: await docente('Docente Só CAI', 'PROF', 'CAI'),
    inabilitado: await docente('Docente Inabilitado', 'IFP3', 'CT', { habilitado: 0 }),
    ambiente: ok(await c.post('/api/ambientes', { identificacao: 'Lab Teste', numero_postos: 20 })).id,
    ambiente2: ok(await c.post('/api/ambientes', { identificacao: 'Oficina Teste', numero_postos: 16 })).id,
  };
}
