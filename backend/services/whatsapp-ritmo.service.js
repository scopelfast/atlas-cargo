'use strict';

const DELAY_MIN_MS = 8000;
const ultimoEnvio = new Map();

function erroPareceRestricaoWhatsApp(texto) {
  return /spam|restring|restrict|quality|blocked|bloquead|baniment|banned|\bban\b|too many|rate limit|limite de envio|not allowed to send|conta banida/i.test(String(texto || ''));
}

/** Sessão caída ou risco de bloqueio param a fila. Ticket em outro atendimento não para: fica no log e segue o próximo número. */
function erroInterrompeFila(texto) {
  const t = String(texto || '');
  if (/ERR_WAPP_NOT_INITIALIZED|WAPP_NOT_INITIALIZED/i.test(t)) return true;
  return erroPareceRestricaoWhatsApp(t);
}

function chaveCanalSwitch(token, tenantId) {
  const tok = String(token || '').replace(/\s/g, '');
  if (tok.length >= 8) return 'canal:' + tok.slice(-16);
  return 'tenant:' + String(tenantId || 'default').trim();
}

async function aguardarIntervaloDisparo(chave) {
  const id = String(chave || 'default');
  const agora = Date.now();
  const anterior = ultimoEnvio.get(id) || 0;
  const falta = DELAY_MIN_MS - (agora - anterior);
  if (falta > 0) await new Promise((resolve) => setTimeout(resolve, falta));
  ultimoEnvio.set(id, Date.now());
}

module.exports = {
  DELAY_MIN_MS,
  erroPareceRestricaoWhatsApp,
  erroInterrompeFila,
  chaveCanalSwitch,
  aguardarIntervaloDisparo,
};
