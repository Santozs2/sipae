# DER do SIPAE

```mermaid
erDiagram
    DOCENTE ||--o{ VINCULO : ministra
    UNIDADE_CURRICULAR ||--o{ VINCULO : atribuida_em
    DOCENTE ||--o{ ALOCACAO : recebe
    UNIDADE_CURRICULAR ||--o{ ALOCACAO : planejada_em
    AMBIENTE ||--o{ ALOCACAO : localiza
    CURSO ||--|{ UNIDADE_CURRICULAR : possui
    CURSO ||--o{ TURMA : organiza
    UNIDADE_CURRICULAR ||--|{ UNIDADE_SEMESTRE : ofertada_em
    USUARIO ||--o{ AUDITORIA : realiza

    DOCENTE {
        int id PK
        string nome
        string cpf UK
        date admissao
        string titulo
        string atuacao "CAI, CT ou CAI,CT"
        bool habilitado
        string cargo "IFP1, IFP2, IFP3, PROF ou PROF_ES (CT: IFP3, PROF ou PROF_ES)"
        string contrato "HORISTA ou MENSAL"
    }
    CURSO {
        int id PK
        string tipo "CAI ou CT"
        string titulo
    }
    TURMA {
        int id PK
        int curso_id FK
        string nome "CT: A (B só em Eletroeletrônica); CAI: sem letra"
        string turno "CAI: manha ou tarde (uma de cada); CT: integral"
    }
    UNIDADE_CURRICULAR {
        int id PK
        int curso_id FK
        string nome
    }
    UNIDADE_SEMESTRE {
        int unidade_id PK, FK
        int semestre PK "1 a 4"
        int carga_horaria
    }
    AMBIENTE {
        int id PK
        string identificacao
        int numero_postos "capacidade de alunos: 16, 20, 32, 40 ou personalizada (1 a 999)"
    }
    VINCULO {
        int id PK
        int docente_id FK
        int unidade_id FK
        int semestre
        int ano
        datetime criado_em
    }
    ALOCACAO {
        int id PK
        int docente_id FK
        int unidade_id FK
        int ambiente_id FK
        int semestre
        int ano
        datetime criada_em
    }
    USUARIO {
        int id PK
        string login UK
        string senha_hash
        string role "admin ou operador"
        bool ativo
        datetime criado_em
    }
    AUDITORIA {
        int id PK
        int usuario_id
        string usuario_login
        string acao
        string entidade
        int entidade_id
        string resumo
        datetime criado_em
    }
```

Uma unidade curricular pode ser oferecida em um ou mais semestres; `UNIDADE_SEMESTRE` guarda cada combinação e sua carga horária. `VINCULO` registra a etapa 1 do planejamento: o docente e as unidades curriculares que ele ministra em cada semestre/ano. `ALOCACAO` (etapa 2) só é aceita para um vínculo existente e liga esse docente habilitado a uma unidade curricular, ao semestre e a um ambiente. Um mesmo vínculo pode ocupar mais de um ambiente, com um registro por ambiente. O índice único impede duplicar o mesmo docente, unidade, ambiente, semestre e ano. Cada unidade curricular tem um único docente por semestre/ano: o vínculo de outro docente à mesma unidade, semestre e ano é recusado.

`SIPAE_CONFIG` guarda configurações do sistema em pares chave/valor. A chave `ano_ativo` é o ano letivo ativo, igual para todos os usuários: as telas mostram e editam só os vínculos e alocações desse ano. Trocar o ano (só administradores, com senha) não apaga os outros anos.

O diagrama relacional corresponde ao arquivo `schema.sql`. A planilha de componentes contém matrizes de até quatro semestres; esses dados foram mantidos, embora a tela de planejamento permita selecionar cada semestre individualmente. A auditoria guarda o usuário e o tipo da operação em cada alteração; não armazena senhas nem conteúdo sensível dos formulários.
