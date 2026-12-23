// Routers da API e das páginas do SIPAE.
import alocacoes from './alocacoes.js';
import ambientes from './ambientes.js';
import anoLetivo from './anoLetivo.js';
import auth from './auth.js';
import cursos from './cursos.js';
import dados from './dados.js';
import docentes from './docentes.js';
import health from './health.js';
import turmas from './turmas.js';
import usuarios from './usuarios.js';

export const routers = [health, auth, usuarios, dados, anoLetivo, docentes, cursos, turmas, ambientes, alocacoes];
