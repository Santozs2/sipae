// Acesso ao banco SQLite (node:sqlite): conexão, esquema, migrações e carga inicial.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { DB_PATH, INITIAL_DB, ROOT, SEED_FILE } from './config.js';

export const SCHEMA = `
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS docente (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cpf TEXT UNIQUE, admissao TEXT, titulo TEXT, atuacao TEXT, habilitado INTEGER NOT NULL DEFAULT 1 CHECK(habilitado IN (0,1)));
CREATE TABLE IF NOT EXISTS curso (id INTEGER PRIMARY KEY, tipo TEXT NOT NULL CHECK(tipo IN ('CAI','CT')), titulo TEXT NOT NULL, UNIQUE(tipo,titulo));
CREATE TABLE IF NOT EXISTS unidade_curricular (id INTEGER PRIMARY KEY, curso_id INTEGER NOT NULL REFERENCES curso(id) ON DELETE CASCADE, nome TEXT NOT NULL, UNIQUE(curso_id,nome));
CREATE TABLE IF NOT EXISTS unidade_semestre (unidade_id INTEGER NOT NULL REFERENCES unidade_curricular(id) ON DELETE CASCADE, semestre INTEGER NOT NULL CHECK(semestre BETWEEN 1 AND 4), carga_horaria INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(unidade_id,semestre));
CREATE TABLE IF NOT EXISTS sipae_config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS turma (id INTEGER PRIMARY KEY, curso_id INTEGER NOT NULL REFERENCES curso(id) ON DELETE CASCADE, nome TEXT CHECK(nome IN ('A','B')), turno TEXT NOT NULL CHECK(turno IN ('manha','tarde','integral')), criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK((nome IS NULL AND turno IN ('manha','tarde')) OR (nome IS NOT NULL AND turno='integral')));
CREATE UNIQUE INDEX IF NOT EXISTS turma_unica ON turma(curso_id, coalesce(nome,''), turno);
CREATE TABLE IF NOT EXISTS ambiente (id INTEGER PRIMARY KEY, identificacao TEXT NOT NULL UNIQUE, numero_postos INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ambiente_imagem (ambiente_id INTEGER PRIMARY KEY REFERENCES ambiente(id) ON DELETE CASCADE, mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png')), dados BLOB NOT NULL, atualizada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS vinculo (id INTEGER PRIMARY KEY, docente_id INTEGER NOT NULL REFERENCES docente(id), unidade_id INTEGER NOT NULL REFERENCES unidade_curricular(id), semestre INTEGER NOT NULL CHECK(semestre BETWEEN 1 AND 4), ano INTEGER NOT NULL, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(docente_id, unidade_id, semestre, ano));
CREATE TABLE IF NOT EXISTS alocacao (id INTEGER PRIMARY KEY, docente_id INTEGER NOT NULL REFERENCES docente(id), unidade_id INTEGER NOT NULL REFERENCES unidade_curricular(id), ambiente_id INTEGER NOT NULL REFERENCES ambiente(id), semestre INTEGER NOT NULL CHECK(semestre BETWEEN 1 AND 4), ano INTEGER NOT NULL DEFAULT 2026, criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(docente_id, unidade_id, ambiente_id, semestre, ano));
CREATE TABLE IF NOT EXISTS alocacao_horario (alocacao_id INTEGER NOT NULL REFERENCES alocacao(id) ON DELETE CASCADE, dia_semana INTEGER NOT NULL CHECK(dia_semana BETWEEN 1 AND 7), periodo TEXT NOT NULL CHECK(periodo IN ('manha','tarde')), PRIMARY KEY(alocacao_id,dia_semana,periodo));
CREATE TABLE IF NOT EXISTS usuario (id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE, senha_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'admin', ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY, usuario_id INTEGER, usuario_login TEXT NOT NULL, acao TEXT NOT NULL, entidade TEXT NOT NULL, entidade_id INTEGER, resumo TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`;

let conn = null;

export function db() {
  if (!conn) {
    // timeout = busy_timeout: se outro processo (ex.: npm run backup) estiver gravando, espera até 5 s
    // em vez de falhar com "database is locked". Sem WAL de propósito: em produção o banco fica no
    // /home do Azure App Service, que é disco de rede, e o WAL do SQLite não funciona em disco de rede.
    conn = new DatabaseSync(DB_PATH, { timeout: 5000 });
    conn.exec('PRAGMA foreign_keys=ON');
  }
  return conn;
}

// Atalhos para consultas com parâmetros posicionais (?).
export const all = (sql, ...params) => db().prepare(sql).all(...params);
export const get = (sql, ...params) => db().prepare(sql).get(...params);
export const run = (sql, ...params) => db().prepare(sql).run(...params);

// Executa fn dentro de uma transação: COMMIT ao terminar, ROLLBACK se lançar erro.
export function tx(fn) {
  const c = db();
  c.exec('BEGIN');
  try {
    const result = fn(c);
    c.exec('COMMIT');
    return result;
  } catch (err) {
    c.exec('ROLLBACK');
    throw err;
  }
}

// Cria o banco (a partir de initial-sipae.db, se existir), aplica migrações e carrega seed.json uma única vez.
export function initDb() {
  fs.mkdirSync(path.dirname(path.resolve(DB_PATH)), { recursive: true });
  if (!fs.existsSync(DB_PATH) && fs.existsSync(INITIAL_DB)) fs.copyFileSync(INITIAL_DB, DB_PATH);
  const c = db();
  c.exec(SCHEMA);
  tx(() => {
    const userColumns = new Set(all('pragma table_info(usuario)').map(r => r.name));
    if (!userColumns.has('role')) run("alter table usuario add column role TEXT NOT NULL DEFAULT 'admin'");
    if (!userColumns.has('ativo')) run('alter table usuario add column ativo INTEGER NOT NULL DEFAULT 1');
    // Cargo do docente: define em quais tipos de curso ele pode atuar. Tipo de contrato: horista ou mensal.
    const CARGO_CHECK = "CHECK(cargo IN ('IFP1','IFP2','IFP3','PROF','PROF_ES'))";
    const teacherColumns = new Set(all('pragma table_info(docente)').map(r => r.name));
    if (!teacherColumns.has('cargo')) {
      run(`alter table docente add column cargo TEXT ${CARGO_CHECK}`);
    } else if (!get("select sql from sqlite_master where type='table' and name='docente'").sql.includes("'PROF_ES'")) {
      // Coluna criada com a lista antiga de cargos (só IFP): recria a coluna com a lista nova, mantendo os valores.
      run(`alter table docente add column cargo_novo TEXT ${CARGO_CHECK.replace('cargo IN', 'cargo_novo IN')}`);
      run('update docente set cargo_novo=cargo');
      run('alter table docente drop column cargo');
      run('alter table docente rename column cargo_novo to cargo');
    }
    if (!teacherColumns.has('contrato')) run("alter table docente add column contrato TEXT CHECK(contrato IN ('HORISTA','MENSAL'))");
    // Alocações antigas (antes do fluxo em duas etapas) passam a ter o vínculo professor/unidade correspondente.
    run('insert or ignore into vinculo(docente_id,unidade_id,semestre,ano) select distinct docente_id,unidade_id,semestre,ano from alocacao');
    const data = JSON.parse(fs.readFileSync(SEED_FILE, 'utf-8'));
    const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog.json'), 'utf-8'));
    const insertMany = (sql, rows) => { const stmt = c.prepare(sql); for (const row of rows) stmt.run(...row); };
    if (!get('select count(*) n from docente').n) {
      insertMany('insert into docente(id,nome,cpf,admissao,titulo,atuacao,habilitado) values(?,?,?,?,?,?,?)', data.docentes);
      insertMany('insert into curso values(?,?,?)', data.cursos);
      insertMany('insert into unidade_curricular values(?,?,?)', data.unidades);
      insertMany('insert into unidade_semestre values(?,?,?)', data.semestres);
      insertMany('insert into ambiente values(?,?,?)', data.ambientes);
    }

    // Atualização versionada da matriz CAI/CT, preservando IDs e vínculos existentes.
    run('create table if not exists sipae_migration (id TEXT PRIMARY KEY, aplicada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const catalogVersion = 'catalog-cai-ct-pasted-matrix-2026-11-16-v2';
    if (!get('select id from sipae_migration where id=?', catalogVersion)) {
      const upsertCourse = c.prepare(`insert into curso(id,tipo,titulo) values(?,?,?)
        on conflict(id) do update set tipo=excluded.tipo,titulo=excluded.titulo`);
      const upsertUnit = c.prepare(`insert into unidade_curricular(id,curso_id,nome) values(?,?,?)
        on conflict(id) do update set curso_id=excluded.curso_id,nome=excluded.nome`);
      const deleteSemesters = c.prepare('delete from unidade_semestre where unidade_id=?');
      const insertSemester = c.prepare('insert into unidade_semestre(unidade_id,semestre,carga_horaria) values(?,?,?)');
      for (const course of catalog.cursos) upsertCourse.run(...course);
      for (const unit of catalog.unidades) upsertUnit.run(...unit);
      for (const [unitId] of catalog.unidades) deleteSemesters.run(unitId);
      for (const semester of catalog.semestres) insertSemester.run(...semester);
      run('insert into sipae_migration(id) values(?)', catalogVersion);
    }

    // Preenche o cargo a partir do título já cadastrado (ex.: "IFP II - HORISTA", "INSTRUTOR DE FORMACAO PROFISSIONAL III").
    // Títulos fora desse padrão ficam sem cargo até o docente ser editado.
    const cargoVersion = 'docente-cargo-a-partir-do-titulo-v1';
    if (!get('select id from sipae_migration where id=?', cargoVersion)) {
      const setCargo = c.prepare('update docente set cargo=? where id=? and cargo is null');
      for (const d of all('select id,titulo from docente')) {
        const m = /\b(?:IFP|INSTRUTOR DE FORMA[CÇ][AÃ]O PROFISSIONAL)\s*(III|II|I|[123])\b/i.exec(d.titulo || '');
        if (m) setCargo.run({ I: 'IFP1', II: 'IFP2', III: 'IFP3', 1: 'IFP1', 2: 'IFP2', 3: 'IFP3' }[m[1].toUpperCase()], d.id);
      }
      run('insert into sipae_migration(id) values(?)', cargoVersion);
    }

    // Cargos de professor e tipo de contrato a partir do título (ex.: "PROF EDUC SUP - ESPECIALISTA I", "IFP II - HORISTA").
    const profVersion = 'docente-cargo-professor-e-contrato-v1';
    if (!get('select id from sipae_migration where id=?', profVersion)) {
      run("update docente set cargo='PROF_ES' where cargo is null and upper(titulo) like 'PROF%EDUC%SUP%'");
      run("update docente set cargo='PROF' where cargo is null and (upper(titulo)='PROFESSOR' or upper(titulo) like 'PROFESSOR %')");
      run("update docente set contrato='HORISTA' where contrato is null and upper(titulo) like '%HORISTA%'");
      run("update docente set contrato='MENSAL' where contrato is null and (upper(titulo) like '%MENSALISTA%' or upper(titulo) like '%MENSAL%')");
      run('insert into sipae_migration(id) values(?)', profVersion);
    }
    // Turmas: CAI não tem letra (turma da manhã ou da tarde); CT tem letra A/B e é integral.
    // Recria a tabela se ela ainda estiver no formato antigo (letra obrigatória, única por curso).
    if (/nome TEXT NOT NULL/.test(get("select sql from sqlite_master where type='table' and name='turma'")?.sql || '')) {
      run('alter table turma rename to turma_antiga');
      run('drop index if exists turma_unica');
      c.exec(SCHEMA);
      run(`insert or ignore into turma(id,curso_id,nome,turno,criada_em)
        select t.id,t.curso_id,case when c.tipo='CT' then t.nome end,case when c.tipo='CT' then 'integral' when t.turno='integral' then 'manha' else t.turno end,t.criada_em
        from turma_antiga t join curso c on c.id=t.curso_id`);
      run('drop table turma_antiga');
    }
    // Cada unidade curricular tem um único docente por semestre/ano. O índice só é criado se os dados
    // atuais já respeitam a regra; caso contrário, o servidor continua barrando novos conflitos.
    const duplicada = get('select 1 from vinculo group by unidade_id,semestre,ano having count(distinct docente_id)>1 limit 1');
    if (!duplicada) run('create unique index if not exists vinculo_unidade_unica on vinculo(unidade_id,semestre,ano)');
  });
}

// Ano letivo ativo do sistema (vale para todos os usuários). Vínculos e alocações são guardados por ano;
// trocar o ano só muda o que é exibido e editado, sem apagar os outros anos.
export const ANO_MIN = 2000, ANO_MAX = 2100;
export function anoAtivo() {
  const salvo = Number(get("select valor from sipae_config where chave='ano_ativo'")?.valor);
  if (Number.isInteger(salvo) && salvo >= ANO_MIN && salvo <= ANO_MAX) return salvo;
  // Primeira vez: o ano mais recente com vínculos ou, sem dados, o ano atual.
  const ano = get('select max(ano) ano from vinculo')?.ano || new Date().getFullYear();
  run("insert into sipae_config(chave,valor) values('ano_ativo',?) on conflict(chave) do update set valor=excluded.valor", String(ano));
  return ano;
}

export function definirAnoAtivo(ano) {
  run("insert into sipae_config(chave,valor) values('ano_ativo',?) on conflict(chave) do update set valor=excluded.valor", String(ano));
}

// Anos que têm vínculos ou alocações guardados, mais o ano ativo.
export function anosComDados() {
  const anos = new Set(all('select ano from vinculo union select ano from alocacao').map(r => r.ano));
  anos.add(anoAtivo());
  return [...anos].sort((a, b) => a - b);
}
