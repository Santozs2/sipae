// Página principal e carga consolidada de dados para o front-end.
import path from 'node:path';
import { Router } from 'express';

import { STATIC_DIR } from '../config.js';
import { all, anoAtivo, anosComDados } from '../db.js';
import { handler } from '../utils.js';

const router = Router();

router.get('/', (req, res) => res.sendFile(path.join(STATIC_DIR, 'index.html')));

router.get('/api/data', handler((req, res) => {
  // Vínculos, alocações e horários vêm só do ano letivo ativo; os demais anos ficam guardados no banco.
  const ano = anoAtivo();
  res.json({
    ano,
    anos: anosComDados(),
    docentes: all('select * from docente order by nome'),
    cursos: all('select * from curso order by tipo,titulo'),
    unidades: all('select u.*,c.tipo,c.titulo curso from unidade_curricular u join curso c on c.id=u.curso_id order by c.titulo,u.nome'),
    semestres: all('select * from unidade_semestre'),
    turmas: all('select t.*,c.tipo,c.titulo curso from turma t join curso c on c.id=t.curso_id order by c.titulo,coalesce(t.nome,\'\'),case t.turno when \'manha\' then 1 when \'tarde\' then 2 else 3 end'),
    ambientes: all('select a.*,i.atualizada_em imagem_em from ambiente a left join ambiente_imagem i on i.ambiente_id=a.id order by a.identificacao'),
    vinculos: all('select v.*,d.nome docente,u.nome unidade,u.curso_id,c.titulo curso,c.tipo from vinculo v join docente d on d.id=v.docente_id join unidade_curricular u on u.id=v.unidade_id join curso c on c.id=u.curso_id where v.ano=? order by d.nome,c.titulo,v.semestre,u.nome', ano),
    alocacoes: all('select a.*,d.nome docente,u.nome unidade,c.titulo curso,c.tipo,e.identificacao ambiente from alocacao a join docente d on d.id=a.docente_id join unidade_curricular u on u.id=a.unidade_id join curso c on c.id=u.curso_id join ambiente e on e.id=a.ambiente_id where a.ano=? order by a.id desc', ano),
    horarios: all('select h.* from alocacao_horario h join alocacao a on a.id=h.alocacao_id where a.ano=? order by h.dia_semana,h.periodo', ano),
  });
}));

export default router;
