# SIPAE

**Sistema Inteligente de Planejamento de Ambiente Escolar**

Aplicação web para planejar, a cada semestre, **quem ensina o quê, onde e quando**: vincula docentes habilitados às unidades curriculares de um curso e aloca essas aulas nos ambientes de ensino disponíveis, com dias e período definidos.

[![CI](https://github.com/Santozs2/sipae/actions/workflows/ci.yml/badge.svg)](https://github.com/Santozs2/sipae/actions/workflows/ci.yml)

`Node.js 24+` · `Express 4` · `SQLite (node:sqlite)` · sem dependências nativas

> **Sobre este repositório.** Esta é a versão de portfólio do SIPAE, um sistema desenvolvido em grupo e usado pela coordenação de uma unidade do SENAI. O código é o da versão em uso; **todos os dados de docentes são fictícios** (nomes, CPFs e datas de admissão gerados). O repositório original é privado. Veja [Autoria](#autoria).

---

## Sumário

- [Para que serve](#para-que-serve)
- [Conceitos do domínio](#conceitos-do-domínio)
- [O fluxo de alocação](#o-fluxo-de-alocação)
- [Telas do sistema](#telas-do-sistema)
- [Perfis de acesso](#perfis-de-acesso)
- [Segurança](#segurança)
- [Como rodar](#como-rodar)
- [Configuração](#configuração)
- [Modelo de dados](#modelo-de-dados)
- [Referência da API](#referência-da-api)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Implantação](#implantação)
- [Dados iniciais](#dados-iniciais)
- [Solução de problemas](#solução-de-problemas)
- [Autoria](#autoria)
- [Licença](#licença)

---

## Para que serve

Antes do início de cada semestre, a coordenação precisa responder a três perguntas, nesta ordem:

1. **Quais unidades curriculares cada docente vai ministrar?**
2. **Em quais ambientes** (laboratórios, oficinas, salas) essas aulas acontecem?
3. **Em que dias e período?**

Feito em planilha, esse trabalho se perde: não há validação, não se sabe quem alterou o quê, e é fácil vincular um docente a uma unidade que nem é ofertada naquele semestre.

O SIPAE transforma isso em um fluxo guiado em duas etapas, com as regras aplicadas pelo servidor, histórico de alterações e controle de acesso por perfil.

**Quem usa:** coordenação e direção acadêmica.

---

## Conceitos do domínio

| Conceito | O que é |
|---|---|
| **Docente** | Professor cadastrado. Tem CPF, título, data de admissão e os tipos de curso em que pode atuar (CAI, CT ou ambos). Só docentes **habilitados** podem receber vínculos e alocações. |
| **Curso** | Identificado por um tipo — **CAI** (Curso de Aprendizagem Industrial) ou **CT** (Curso Técnico) — e um título. |
| **Unidade curricular** | A disciplina. Pertence a **um** curso. |
| **Semestre de oferta** | Uma mesma unidade pode ser ofertada em mais de um semestre (1 a 4), cada um com sua carga horária. |
| **Ambiente** | O local da aula: laboratório, oficina, sala. Tem identificação única e número de postos. |
| **Vínculo** | **Etapa 1.** Liga docente ↔ unidade curricular em um semestre/ano. Responde *"quem ensina o quê"*. |
| **Alocação** | **Etapa 2.** Liga um vínculo a um ambiente, com dias da semana e período. Responde *"onde e quando"*. |

> Vínculo e alocação são coisas distintas, e essa separação é o eixo do sistema: um docente pode estar vinculado a uma unidade **sem** ter ambiente definido — e identificar essas pendências é justamente um dos objetivos da ferramenta.

---

## O fluxo de alocação

```mermaid
flowchart TD
    A[Docente cadastrado e habilitado] --> B
    C[Curso com unidades curriculares<br/>e semestres de oferta] --> B

    subgraph E1 ["Etapa 1 — Vínculo · quem ensina o quê"]
        B[Selecionar docente habilitado] --> D[Escolher curso e semestre]
        D --> E[Marcar as unidades curriculares]
        E --> F[Salvar vínculo]
    end

    F --> G{Ir direto para<br/>os ambientes?}
    G -- Sim --> H
    G -- Não --> Z[Vínculo salvo, sem ambiente<br/>aparece como pendência]
    Z --> H

    subgraph E2 ["Etapa 2 — Alocação · onde e quando"]
        H[Selecionar professor vinculado] --> I[Marcar as unidades a alocar]
        I --> J[Escolher um ou mais ambientes]
        J --> K[Definir período e dias da semana]
        K --> L[Salvar alocação]
    end

    L --> M[Alocação concluída<br/>aparece no painel Alocações]
```

### Etapa 1 — Vínculo

Define **quais unidades curriculares** um docente ministra em determinado curso, semestre e ano.

`POST` ou `PUT /api/vinculos`

```json
{ "docente_id": 33, "curso_id": 6, "semestre": 2, "ano": 2026, "unidade_ids": [52, 53] }
```

**Regras aplicadas pelo servidor:**

| Regra | Comportamento |
|---|---|
| Docente deve estar habilitado | Recusa com *"Selecione um docente habilitado."* |
| A unidade deve pertencer ao curso **e** ser ofertada no semestre escolhido | Recusa com *"Há unidade curricular que não pertence a este curso ou não é ofertada neste semestre."* |
| Semestre entre 1 e 4 | Recusado fora da faixa |
| O conjunto enviado **substitui** o atual | Unidades que você desmarcar são removidas do vínculo |
| Remover um vínculo remove suas alocações | A resposta informa `alocacoes_removidas` |

> **Atenção:** enviar `unidade_ids: []` é a forma de **excluir** o vínculo inteiro do grupo docente/curso/semestre/ano — junto com todos os ambientes já alocados a ele. Por isso essa chamada exige confirmação por senha (veja [Segurança](#segurança)).

### Etapa 2 — Alocação

Define **em quais ambientes** e **em que horário** os vínculos selecionados acontecem.

`POST /api/alocacoes`

```json
{ "vinculo_ids": [1, 2], "ambiente_ids": [4, 7], "periodo": "manha", "dias_semana": [2, 3] }
```

| Campo | Valores |
|---|---|
| `vinculo_ids` | IDs dos vínculos (etapa 1) que receberão os ambientes |
| `ambiente_ids` | Um ou mais ambientes — cada vínculo pode ocupar vários |
| `periodo` | `manha` ou `tarde` |
| `dias_semana` | 1 = segunda … 7 = domingo |

**Regras aplicadas pelo servidor:**

| Regra | Comportamento |
|---|---|
| Todos os vínculos devem existir | *"Vínculo não encontrado. Atualize a página."* |
| O docente do vínculo deve estar habilitado | *"Selecione um docente habilitado."* |
| Todos os ambientes devem existir | *"Ambiente não encontrado. Atualize a página."* |
| Período e ao menos um dia válido | *"Selecione o período e ao menos um dia válido da semana."* |
| A lista de ambientes **substitui** a anterior | Ambientes fora da lista são removidos daquele vínculo |
| Os horários são reescritos | Dias e período anteriores da alocação são substituídos |

Ao salvar, a interface limpa o formulário e volta para a etapa 1, com o professor já selecionado.

### Onde o resultado aparece

- **Painel "Alocações"** — uma linha por professor, consolidando cursos, unidades, ambientes e horários.
- **Clicando na linha** — abre o detalhamento do professor, com cada unidade curricular e seus ambientes.
- **Professores sem ambiente** — o detalhamento mostra o botão **Alocar ambiente**, que leva direto à etapa 2 com as unidades pendentes já marcadas.

---

## Telas do sistema

| Tela | Para que serve |
|---|---|
| **Alocação docente** | O fluxo de duas etapas e o painel de alocações. |
| **Docentes** | Cadastro, habilitação e tipos de atuação. Lista paginada, 8 por página, com busca e filtro por status. |
| **Cursos e unidades curriculares** | Cursos, suas unidades, semestres e carga horária. O cartão de professores vinculados é clicável e lista quem atua no curso. |
| **Ambientes** | Locais disponíveis para o planejamento. |
| **Usuários** | *(Administrador)* Contas de acesso e perfis. |
| **Log de alterações** | *(Administrador)* Quem alterou o quê e quando. |

---

## Perfis de acesso

| | Operador | Administrador |
|---|:---:|:---:|
| Planejar vínculos e alocações | ✅ | ✅ |
| Manter docentes, cursos, unidades e ambientes | ✅ | ✅ |
| Gerenciar usuários | ❌ | ✅ |
| Consultar o log de alterações | ❌ | ✅ |

As restrições são verificadas **no servidor**, não apenas escondendo botões na interface.

---

## Segurança

**Autenticação e sessão.** Login próprio, senhas com hash `scrypt` (formato compatível com Werkzeug, o que mantém válidas as senhas criadas pela versão anterior em Python). Sessão em cookie assinado, expira em 8 horas. Toda rota que altera dados exige token **CSRF**.

**Remoção protegida por senha.** Qualquer remoção — docente, curso, unidade, ambiente, alocação, usuário ou vínculo — exige a **senha de login do usuário que está removendo**, validada no servidor. A regra vive em um único ponto (`protectRoutes`), de modo que vale automaticamente para rotas novas.

**Limite de tentativas.** Após **2** senhas incorretas, novas remoções ficam bloqueadas por **5 minutos** — nem com a senha correta. O contador zera ao acertar ou após 15 minutos sem erros. Os três valores são ajustáveis por variável de ambiente.

**Auditoria.** Cada alteração grava autor, ação, entidade, registro e horário. Senhas nunca entram no log.

> O limitador vive na memória do processo: reiniciar o servidor zera os bloqueios. Para uma instância única em rede interna isso é aceitável; se precisar resistir a reinícios, persista o contador em tabela.

---

## Como rodar

**Requisito:** Node.js **24 ou superior** (usa o SQLite embutido `node:sqlite`). A versão fica fixada em `.nvmrc` e é a mesma da imagem Docker.

```bash
npm install
npm start
```

Acesse **http://localhost:8000**.

No Windows, `Iniciar SIPAE.bat` faz tudo por dois cliques: confere a versão do Node, instala as dependências na primeira vez, sobe o servidor em uma janela própria e abre o navegador.

Para desenvolvimento, use `npm run dev` — reinicia o servidor a cada alteração em `src/`.

### Testes

```bash
npm test
```

Testes de contrato da API em `test/`, com o executor nativo do Node (`node:test`), sem dependências extras. Cada arquivo sobe o SIPAE de verdade numa porta livre, com um banco temporário próprio, e conversa com ele por HTTP como o front-end faz (cookie de sessão + `X-CSRF-Token`). Eles conferem status, JSON e mensagens de erro de todas as rotas, e as regras críticas: um docente por unidade, cargo × CT, senha para remover, limites de tentativa, troca do ano letivo, perfis de acesso, auditoria, backup e `/healthz`.

Os testes descrevem o comportamento atual. Se um deles quebrar depois de uma mudança, ou a mudança alterou um comportamento sem querer, ou o teste precisa ser atualizado junto, de propósito.

`npm run lint` roda o ESLint (regras recomendadas, sem regras de estilo) no back-end, nos scripts e nos testes. O `static/` ainda está fora do lint.

### Integração contínua

O workflow `.github/workflows/ci.yml` roda em todo PR e em todo push na `main`, com dois jobs:

| Job | O que faz |
|---|---|
| **Lint e testes** | `npm ci`, `npm run lint` e `npm test`, na versão do Node do `.nvmrc` |
| **Imagem Docker** | monta a imagem, sobe o contêiner em modo produção e espera o `HEALTHCHECK` ficar *healthy* |

Ele só valida, não publica nada. Para que um PR com teste quebrado **não possa ser mergeado**, um administrador do repositório precisa ativar em *Settings → Branches* (ou *Rules*) uma regra para a `main` com **Require status checks to pass**, marcando os checks **Lint e testes** e **Imagem Docker**.

### Primeiro acesso

Na primeira abertura o sistema pede a criação do **usuário administrador**, com senha de no mínimo 10 caracteres. **Não existe senha padrão.** Depois disso, o administrador cria as demais contas.

O banco `sipae.db` é criado na primeira inicialização e recebe a carga de `seed.json` uma única vez.

---

## Configuração

Tudo por variável de ambiente; nenhuma é obrigatória para rodar localmente.

| Variável | Padrão | Para que serve |
|---|---|---|
| `PORT` | `8000` | Porta HTTP |
| `SIPAE_HOST` | `127.0.0.1` | Interface de escuta (use `0.0.0.0` em contêiner) |
| `SIPAE_DB_PATH` | `./sipae.db` | Caminho do banco SQLite |
| `SIPAE_ENV` | — | `production` ativa exigências extras de implantação |
| `SIPAE_SECRET_KEY` | aleatório a cada start (**obrigatória em produção**) | Segredo que assina as sessões. Com `SIPAE_ENV=production`, o servidor não sobe sem ela |
| `SIPAE_SETUP_KEY` | — | Chave exigida para criar o primeiro administrador em produção |
| `SIPAE_REMOVAL_MAX_ATTEMPTS` | `2` | Tentativas de senha antes de bloquear remoções |
| `SIPAE_REMOVAL_LOCK_SECONDS` | `300` | Duração do bloqueio |
| `SIPAE_REMOVAL_WINDOW_SECONDS` | `900` | Tempo sem erros que zera o contador |
| `SIPAE_LOGIN_MAX_ATTEMPTS` | `5` | Erros de login seguidos para o mesmo usuário antes de bloquear |
| `SIPAE_LOGIN_IP_MAX_ATTEMPTS` | `20` | Erros de login vindos do mesmo endereço IP antes de bloquear |
| `SIPAE_LOGIN_LOCK_SECONDS` | `900` | Duração do bloqueio de login |
| `SIPAE_LOGIN_WINDOW_SECONDS` | `900` | Tempo sem erros que zera o contador de login |
| `SIPAE_BACKUP_INTERVAL_HOURS` | `24` em produção, `0` fora dela | Intervalo do backup automático (`0` desliga). O primeiro sai 1 minuto após o start |
| `SIPAE_BACKUP_DIR` | `backups/` ao lado do banco | Pasta das cópias locais |
| `SIPAE_BACKUP_KEEP` | `14` | Quantas cópias locais manter |
| `SIPAE_BACKUP_BLOB_URL` | — | URL SAS do contêiner do Azure Blob Storage. Com ela, cada backup também é enviado para lá. **É uma credencial: só em configuração do App Service, nunca no código** |

> **Defina `SIPAE_SECRET_KEY` em qualquer ambiente que não seja descartável.** Sem ela, uma chave nova é gerada a cada inicialização e **todas as sessões caem** quando o servidor reinicia.

---

## Modelo de dados

```mermaid
erDiagram
    CURSO ||--|{ UNIDADE_CURRICULAR : possui
    UNIDADE_CURRICULAR ||--|{ UNIDADE_SEMESTRE : ofertada_em
    DOCENTE ||--o{ VINCULO : ministra
    UNIDADE_CURRICULAR ||--o{ VINCULO : atribuida_em
    DOCENTE ||--o{ ALOCACAO : recebe
    UNIDADE_CURRICULAR ||--o{ ALOCACAO : planejada_em
    AMBIENTE ||--o{ ALOCACAO : localiza
    ALOCACAO ||--|{ ALOCACAO_HORARIO : ocorre_em
    USUARIO ||--o{ AUDITORIA : realiza
```

Restrições que valem destacar:

- `unidade_curricular` pertence a **um** curso; excluir o curso remove as unidades em cascata.
- `unidade_semestre` guarda a combinação unidade + semestre e sua carga horária.
- `vinculo` é único por docente + unidade + semestre + ano.
- `alocacao` é única por docente + unidade + ambiente + semestre + ano — um vínculo pode ocupar vários ambientes, um registro por ambiente.
- `alocacao_horario` guarda os dias e o período de cada alocação, e é removido em cascata com ela.

Detalhamento completo dos campos em **[docs/DER.md](docs/DER.md)**. O DDL equivalente está em `schema.sql`.

---

## Referência da API

Todas as rotas `/api/` exigem sessão autenticada. Métodos que alteram dados exigem o header `X-CSRF-Token`. Rotas de remoção exigem `senha` no corpo.

### Dados

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/data` | Carga única com docentes, cursos, unidades, semestres, ambientes, vínculos, alocações e horários |
| `GET` | `/healthz` | Verificação de saúde (pública, sem sessão): `{"ok":true}` ou `503` |

### Planejamento

| Método | Rota | Descrição |
|---|---|---|
| `POST` `PUT` | `/api/vinculos` | **Etapa 1.** Substitui as unidades do grupo docente/curso/semestre/ano. Lista vazia exclui o vínculo |
| `POST` | `/api/alocacoes` | **Etapa 2.** Define ambientes, período e dias dos vínculos selecionados |
| `DELETE` | `/api/alocacoes/:id` | Remove uma alocação |

### Cadastros

| Método | Rota |
|---|---|
| `POST` `PATCH` `DELETE` | `/api/docentes` · `/api/docentes/:id` |
| `POST` `PUT` `DELETE` | `/api/cursos` · `/api/cursos/:id` |
| `POST` `PUT` `DELETE` | `/api/unidades` · `/api/unidades/:id` |
| `POST` `PUT` `DELETE` | `/api/ambientes` · `/api/ambientes/:id` |

### Conta e administração

| Método | Rota | Acesso |
|---|---|---|
| `GET` | `/api/auth-state` | Público |
| `POST` | `/api/login` · `/api/setup` | Público |
| `POST` | `/api/logout` · `/api/change-password` | Autenticado |
| `GET` `POST` | `/api/usuarios` | Administrador |
| `PUT` `DELETE` | `/api/usuarios/:id` | Administrador |
| `GET` | `/api/auditoria` | Administrador |

### Respostas de erro

| Código | Quando |
|---|---|
| `400` | Dados inválidos, ou senha de remoção ausente |
| `401` | Sem sessão, ou usuário desativado |
| `403` | Sem permissão, CSRF inválido, ou senha de remoção incorreta |
| `404` | Registro não encontrado |
| `409` | Conflito de unicidade (CPF, identificação de ambiente, login) |
| `429` | Remoções bloqueadas por excesso de tentativas |
| `500` | Erro interno não tratado |

---

## Estrutura do projeto

```
server.js                 # ponto de entrada (npm start)
schema.sql                # DDL das tabelas
seed.json                 # carga inicial (docentes fictícios)
catalog.json              # matriz CAI/CT aplicada como migração versionada
Dockerfile                # imagem para publicação em contêiner
Iniciar SIPAE.bat         # atalho de execução no Windows
.nvmrc                    # versão do Node usada no projeto

scripts/
  backup.js               # backup manual (npm run backup)

src/
  app.js                  # createApp(): monta a aplicação Express
  backup.js               # backup do banco: cópia, conferência, retenção e envio ao Azure Blob
  config.js               # variáveis de ambiente e caminhos
  db.js                   # conexão SQLite, esquema, migrações e carga inicial
  loginLimiter.js         # limite de tentativas de login
  passwords.js            # hash de senhas (scrypt, compatível com Werkzeug)
  security.js             # sessão, CSRF, senha de remoção, limitador e auditoria
  utils.js                # auxiliares (conversões, sessão, verificação de admin)
  routes/
    health.js             # GET /healthz (verificação de saúde, pública)
    auth.js               # login, setup, logout, troca de senha
    usuarios.js           # contas de acesso e log de auditoria
    dados.js              # página principal e GET /api/data
    anoLetivo.js          # ano letivo ativo
    docentes.js           # docentes
    cursos.js             # cursos e unidades curriculares
    turmas.js             # turmas
    ambientes.js          # ambientes
    alocacoes.js          # vínculos (etapa 1) e alocações (etapa 2)

static/                   # front-end: HTML, CSS e JS sem framework
test/                     # testes de contrato da API (npm test)
.github/workflows/ci.yml  # integração contínua (lint, testes e imagem Docker)
eslint.config.js          # configuração do lint (npm run lint)
docs/                     # DER e o diagrama do planejamento inicial
```

**Nota de manutenção:** os arquivos de `static/` são lidos do disco a cada requisição — basta recarregar o navegador. Já os arquivos de `src/` são carregados **uma única vez, na inicialização**: toda alteração no servidor exige reiniciar o processo (ou usar `npm run dev`).

---

## Implantação

O projeto inclui `Dockerfile` e pode ser publicado como contêiner em **Azure App Service for Linux**, com a inicialização HTTP na porta de `PORT`.

Para instância única:

```
SIPAE_ENV=production
SIPAE_SECRET_KEY=<segredo longo e persistente>
SIPAE_SETUP_KEY=<chave de uso único>
SIPAE_DB_PATH=/home/data/sipae.db
SIPAE_HOST=0.0.0.0
SIPAE_BACKUP_DIR=/home/data/backups
SIPAE_BACKUP_BLOB_URL=<URL SAS do contêiner de backups>
```

Habilite o armazenamento persistente do App Service em `/home` e **remova `SIPAE_SETUP_KEY` depois de criar o administrador**. Mantenha HTTPS ativo.

> O SQLite atende protótipo e implantação pequena de **instância única**. Para múltiplas instâncias ou maior concorrência, migre as tabelas para Azure SQL Database antes de escalar horizontalmente.

**Instância única.** O banco fica em `/home`, que no App Service é disco de rede. Por isso o SQLite roda sem WAL, e **nunca pode haver dois contêineres abrindo o mesmo arquivo**: mantenha 1 instância (sem *scale-out*) e não use *deployment slots* apontando para o mesmo banco.

**Health check.** Em *Monitoramento → Verificação de integridade*, ative com o caminho `/healthz`. A rota é pública, não exige login e responde `{"ok":true}` (200) ou `503` se o banco não abrir. A imagem Docker traz o mesmo teste em `HEALTHCHECK`.

### Backup

O servidor faz um backup por dia: uma cópia consistente do banco (`VACUUM INTO`), conferida com `PRAGMA integrity_check`, guardada em `SIPAE_BACKUP_DIR` (as 14 mais recentes) e enviada ao Azure Blob Storage. Para um backup na hora: `npm run backup` (no contêiner, pelo SSH do App Service).

Configuração do Blob (uma vez):

1. Crie uma *Storage account* e, nela, um contêiner **privado** `sipae-backups`.
2. Em *Gerenciamento do ciclo de vida*, crie uma regra que **exclui blobs com mais de 30 dias**. A retenção na nuvem fica no Azure, e o SIPAE não precisa (nem pode) apagar backups.
3. Gere uma **SAS do contêiner** só com as permissões **Criar** e **Gravar** (sem Ler, Listar ou Excluir). Se a credencial vazar, quem a tiver não lê nem apaga os backups.
4. Coloque a URL SAS em `SIPAE_BACKUP_BLOB_URL` nas configurações do App Service.

> ⚠️ **A SAS tem data de validade.** Quando ela vencer, o envio para de funcionar e o log mostra `BACKUP FALHOU: Azure Blob respondeu 403`. Anote a data de vencimento e renove antes dela.

Para conferir se está funcionando, procure no log do App Service por `Backup concluído` (todo dia) ou `BACKUP FALHOU`.

### Restaurar um backup

1. Escolha o backup: em `SIPAE_BACKUP_DIR` ou baixando do contêiner `sipae-backups` pelo portal do Azure. Os nomes estão em UTC (`sipae-backup-2026-12-23T031500Z.db`).
2. **Pare o App Service.** Com o servidor rodando, ele pode gravar por cima do arquivo restaurado.
3. Guarde o banco atual com outro nome (ex.: `sipae.db.antes-da-restauracao`) e copie o backup para o lugar do `SIPAE_DB_PATH`, com o nome `sipae.db`.
4. Inicie o App Service e confira: `/healthz` responde `{"ok":true}`, o login funciona e os docentes e alocações estão na tela.

**Ensaie a restauração pelo menos uma vez** (de preferência numa cópia, fora da produção). Backup que nunca foi restaurado não é garantia.

**Dados pessoais:** os registros incluem CPF de docentes. Restrinja o acesso à coordenação/direção e proteja os backups do banco (o contêiner do Blob deve continuar privado) e do `seed.json`.

---

## Dados iniciais

`seed.json` traz **73 docentes, 10 cursos, 113 unidades curriculares, 143 ofertas de semestre e 27 ambientes**. Na versão em uso ele é gerado das planilhas institucionais por um script de importação; essas planilhas não fazem parte deste repositório.

**Os docentes são fictícios.** Nomes, CPFs e datas de admissão foram gerados; cargos e áreas de atuação seguem a distribuição real, para que as regras (ex.: cursos CT exigem IFP 3 ou Professor) tenham casos para testar. Os CPFs têm dígitos verificadores propositalmente inválidos, então nenhum deles pode pertencer a uma pessoa real. Cursos, unidades curriculares e ambientes são os reais, por serem dados institucionais e não pessoais.

A matriz CAI/CT foi depois atualizada por `catalog.json`, aplicado como **migração versionada** (registrada na tabela `sipae_migration`): ela preserva IDs, vínculos e alocações existentes, e leva o catálogo a **118 unidades curriculares e 136 ofertas de semestre**.

Observações sobre a origem dos dados:

- Os títulos de curso preservam o texto original das planilhas, **inclusive erros de digitação**.
- A planilha de ambientes não informa capacidade; por isso `numero_postos` começa em `0`, pronto para preenchimento.

---

## Solução de problemas

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `EADDRINUSE: address already in use` | Já existe um SIPAE rodando na porta | Use a instância aberta, ou encerre o processo anterior; para subir em paralelo, defina outra `PORT` |
| Mudou algo em `src/` e nada acontece | O backend só carrega os módulos na inicialização | Reinicie o servidor, ou use `npm run dev` |
| Mudou algo em `static/` e nada acontece | Cache do navegador | Recarregue com `Ctrl+F5` |
| Todo mundo foi deslogado após reiniciar | `SIPAE_SECRET_KEY` não definida — chave nova a cada start | Defina a variável com um valor fixo |
| "Senha incorreta" ao remover | A senha pedida é a **de login da sua conta** | Após 2 erros há bloqueio de 5 minutos; aguarde ou ajuste `SIPAE_REMOVAL_LOCK_SECONDS` |
| "Sua sessão expirou. Atualize a página" | Token CSRF inválido após reinício do servidor | Recarregue a página e refaça o login |
| Unidade não aparece para vincular | Ela não é ofertada no semestre escolhido | Cadastre o semestre de oferta na tela de Cursos |

---

## Autoria

Desenvolvido em grupo para a coordenação e direção acadêmica do SENAI. **Luis Antonio dos Santos Nogueira** foi o scrum master do grupo e o principal porta-voz com a direção. As principais contribuições no código são de Luis e de **Daniel Meireles do Rego**:

| | Principais contribuições |
|---|---|
| **Luis** | Scrum master e porta-voz do grupo com a direção. No código: fluxo de alocação em duas etapas (vínculo → ambiente), modularização do back-end, refatoração da UI/UX, turmas, ano letivo ativo, upload de foto dos ambientes, segurança (senha para remoções, limite de login, cabeçalhos HTTP) e infraestrutura (backup automático, `/healthz`, testes de contrato, CI e padronização do repositório) |
| **Daniel** | Catálogo CAI/CT e sua migração versionada, dias e períodos das alocações, atuação do docente em CAI e CT, seleção de ambientes, página inicial e publicação no Azure App Service |

## Licença

Distribuído sob a licença [MIT](LICENSE). Os dados de docentes em `seed.json` são fictícios; cursos, unidades curriculares e ambientes pertencem ao SENAI e são incluídos apenas para demonstração.
