// Limite de tentativas de login, em memória (o SIPAE roda em instância única).
// Conta os erros por usuário (contra adivinhar a senha de uma conta) e por endereço IP
// (contra testar muitas contas a partir do mesmo lugar). Ao estourar, bloqueia por um tempo.
import { LOGIN_IP_MAX_ATTEMPTS, LOGIN_LOCK_MS, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS } from './config.js';

const porUsuario = new Map();
const porIp = new Map();

const chaveUsuario = login => String(login || '').trim().toLowerCase();

function restante(mapa, chave) {
  const e = mapa.get(chave);
  if (!e) return 0;
  const agora = Date.now();
  if (e.bloqueadoAte > agora) return e.bloqueadoAte - agora;
  if (e.bloqueadoAte || agora - e.ultimaFalha > LOGIN_WINDOW_MS) mapa.delete(chave);
  return 0;
}

function falhou(mapa, chave, limite) {
  const agora = Date.now();
  const e = mapa.get(chave);
  const falhas = (e && agora - e.ultimaFalha <= LOGIN_WINDOW_MS ? e.falhas : 0) + 1;
  const bloquear = falhas >= limite;
  mapa.set(chave, { falhas: bloquear ? 0 : falhas, ultimaFalha: agora, bloqueadoAte: bloquear ? agora + LOGIN_LOCK_MS : 0 });
}

// Quanto falta (ms) para poder tentar de novo; 0 se liberado.
export function bloqueioLogin(ip, login) {
  return Math.max(restante(porIp, ip), restante(porUsuario, chaveUsuario(login)));
}

export function registrarFalhaLogin(ip, login) {
  falhou(porIp, ip, LOGIN_IP_MAX_ATTEMPTS);
  if (chaveUsuario(login)) falhou(porUsuario, chaveUsuario(login), LOGIN_MAX_ATTEMPTS);
}

// Login certo: zera o contador daquela conta (o do IP segue valendo para outras contas).
export function registrarSucessoLogin(login) {
  porUsuario.delete(chaveUsuario(login));
}

export function tempoTexto(ms) {
  const seg = Math.ceil(ms / 1000);
  if (seg < 60) return `${seg} segundo${seg === 1 ? '' : 's'}`;
  const min = Math.ceil(seg / 60);
  return `${min} minuto${min === 1 ? '' : 's'}`;
}
