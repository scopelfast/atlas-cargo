'use strict';

/**
 * Envio Switch Digital + logs usados em fluxos de convocação (torre / divergência).
 */

const sql = require('../config/mssql-compat');
const { getSgUser } = require('../utils/audit');
const { tenantIdForRequest } = require('../utils/tenant-context');
const ritmoWa = require('./whatsapp-ritmo.service');

function limparTextoSwitch(txt) {
  return String(txt || '')
    .replace(/Atendente:\s*(undefined|null)\b/gi, 'Atendente: não informado')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSwitchSendSignatureFromDb(val) {
  if (val == null || String(val).trim() === '') return true;
  const u = String(val).trim().toUpperCase();
  return u === 'S' || u === 'SIM' || u === '1' || u === 'TRUE' || u === 'YES';
}

function parseSwitchCloseTicketFromDb(val) {
  if (val == null || String(val).trim() === '') return true;
  const u = String(val).trim().toUpperCase();
  if (u === 'N' || u === 'NAO' || u === 'NÃO' || u === '0' || u === 'FALSE' || u === 'NO') return false;
  return true;
}

function horaMinutoAgora(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function valorIdSwitch(valor) {
  const s = String(valor == null ? '' : valor).trim();
  if (!s) return null;
  return /^\d+$/.test(s) ? Number(s) : s;
}

/** Corpo do POST /messages/send com userId, fila, assinatura e encerrar ticket da configuração. */
function montarPayloadSwitch(config, number, body) {
  const payload = {
    number,
    body: String(body || ''),
    sendSignature: !!(config && config.sendSignature),
    closeTicket: !!(config && config.closeTicket),
  };
  const userId = valorIdSwitch(config && config.userId);
  const queueId = valorIdSwitch(config && config.queueId);
  if (userId != null) payload.userId = userId;
  if (queueId != null) payload.queueId = queueId;
  return payload;
}

/** Ano, mês, dia, hora, minuto, segundo e os dois primeiros dígitos do milissegundo. Ex.: 2026120615240101 */
function protocoloInstante(date = new Date(), timeZone) {
  const pad = (n) => String(n).padStart(2, '0');
  const ms2 = String(date.getMilliseconds()).padStart(3, '0').slice(0, 2);
  const tz = timeZone && String(timeZone).trim();
  if (tz) {
    try {
      const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      });
      const map = {};
      for (const part of dtf.formatToParts(date)) {
        if (part.type !== 'literal') map[part.type] = part.value;
      }
      const hora = map.hour === '24' ? '00' : map.hour;
      return `${map.year}${map.month}${map.day}${hora}${map.minute}${map.second}${ms2}`;
    } catch (_) { /* fuso inválido: usa o relógio do processo */ }
  }
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}${ms2}`;
}

/** Última linha do texto enviado à Meta. Troca um Ref. antigo pelo protocolo deste envio. */
function anexarProtocoloWhatsApp(corpo, ref) {
  let texto = String(corpo || '').replace(/\s+$/, '');
  texto = texto.replace(/\n*Ref\.\s*[^\n]+\s*$/i, '').replace(/\s+$/, '');
  const codigo = String(ref || '').trim();
  if (!texto || !codigo) return texto;
  const linha = `Ref. ${codigo}`;
  if (texto.endsWith(linha)) return texto;
  return `${texto}\n\n${linha}`;
}

function refDeConvocacao(idConvocacao) {
  if (idConvocacao == null || String(idConvocacao).trim() === '') return '';
  const n = Number(idConvocacao);
  if (!Number.isFinite(n)) return '';
  return `CV-${parseInt(n, 10)}`;
}

async function registrarResumoEtapaWhatsApp(pool, {
  idConvocacao,
  etapa,
  mensagem,
  detalhes,
  status = 'info',
  sgUser = 'SYSTEM'
}) {
  try {
    const titulo = `Fluxo WhatsApp - ${String(etapa || 'ETAPA').toUpperCase()}`;
    await pool.request()
      .input('IDCONVOCACAO', sql.Int, Number.isFinite(Number(idConvocacao)) ? Number(idConvocacao) : null)
      .input('TIPO', String(status || 'info').toLowerCase())
      .input('TITULO', titulo.substring(0, 120))
      .input('MENSAGEM', String(mensagem || '').substring(0, 1000))
      .input('DETALHES', detalhes ? String(detalhes).substring(0, 4000) : null)
      .input('STATUS_HTTP', null)
      .input('TEMPO_RESPOSTA', null)
      .input('sgUser', sql.VarChar(50), String(sgUser || 'SYSTEM').substring(0, 50))
      .query(`
        INSERT INTO [dbo].[LOGSWEBHOOKMETA]
          ([IDCONVOCACAO], [TIPO], [TITULO], [MENSAGEM], [DETALHES], [STATUS_HTTP], [TEMPO_RESPOSTA], [DHLOG], [DHMAINTENANCE], [SGUSER], [SERVERORIG])
        VALUES
          (@IDCONVOCACAO, @TIPO, @TITULO, @MENSAGEM, @DETALHES, @STATUS_HTTP, @TEMPO_RESPOSTA, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, @sgUser, 'AppDVcargas')
      `);
  } catch (e) {
    console.warn('[WHATSAPP ETAPA] Falha ao registrar resumo:', e.message);
  }
}

async function gravarLogEnvioWhatsapp(pool, req, { idConvocacao, numero, status, erro, dhEnvio, tenantId }) {
  try {
    const idNum = Number(idConvocacao);
    if (!Number.isFinite(idNum) || idNum <= 0) return;
    const tid = String(tenantId || tenantIdForRequest(req) || 'default').trim() || 'default';
    await pool.request()
      .input('IDCONVOCACAO', sql.Int, Number.isFinite(idNum) ? idNum : null)
      .input('NRCELULAR', String(numero || '').replace(/\D/g, '').slice(0, 20))
      .input('STATUS_ENVIO', status)
      .input('MENSAGEM_ERRO', erro ? String(erro).slice(0, 500) : null)
      .input('DHENVIO', dhEnvio || null)
      .input('DHRESPOSTA_API', dhEnvio || null)
      .input('TENTATIVAS', 1)
      .input('sgUser', getSgUser(req) || 'SYSTEM')
      .input('TENANT_ID', sql.VarChar(64), tid.slice(0, 64))
      .query(`
        INSERT INTO [dbo].[LOG_ENVIO_WHATSAPP]
          ([IDCONVOCACAO], [NRCELULAR], [STATUS_ENVIO], [MENSAGEM_ERRO], [DHENVIO], [DHRESPOSTA_API], [TENTATIVAS], [DHMAINTENANCE], [SGUSER], [SERVERORIG], [TENANT_ID])
        VALUES
          (@IDCONVOCACAO, @NRCELULAR, @STATUS_ENVIO, @MENSAGEM_ERRO, @DHENVIO, @DHRESPOSTA_API, @TENTATIVAS, CURRENT_TIMESTAMP, @sgUser, 'AppDVcargas', @TENANT_ID)
      `);
  } catch (logErr) {
    console.error('[SWITCH DIGITAL] Erro ao gravar LOG_ENVIO_WHATSAPP:', logErr.message);
  }
}

/**
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
async function enviarUmaMensagemSwitchDigital(pool, req, { idConvocacao, numeroCelular, corpoMensagem, tenantId, jaTemDdi, protocolo }) {
  const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
  const tidSw = tenantId != null && String(tenantId).trim() !== ''
    ? String(tenantId).trim()
    : tenantIdForRequest(req);
  const configQuery = await pool
    .request()
    .input('tenantId', sql.NVarChar(64), tidSw)
    .query(`
    SELECT "CHAVE", "VALOR" FROM "CONFIGURACAO"
    WHERE "TENANT_ID" = @tenantId
      AND "CHAVE" IN ('switch_digital_endpoint', 'switch_digital_metodo', 'switch_digital_content_type', 'switch_digital_token', 'switch_digital_user_id', 'switch_digital_queue_id', 'switch_digital_send_signature', 'switch_digital_close_ticket')
  `);
  const config = {
    endpoint: 'https://api.switchdigital.com.br/api/messages/send',
    metodo: 'POST',
    contentType: 'application/json',
    token: '',
    userId: '',
    queueId: '',
    sendSignature: true,
    closeTicket: true
  };
  if (configQuery.recordset) {
    configQuery.recordset.forEach(r => {
      const k = r.CHAVE || r.chave;
      const v = r.VALOR || r.valor;
      if (k === 'switch_digital_endpoint') config.endpoint = v;
      if (k === 'switch_digital_metodo') config.metodo = v;
      if (k === 'switch_digital_content_type') config.contentType = v;
      if (k === 'switch_digital_token') config.token = v;
      if (k === 'switch_digital_user_id') config.userId = v;
      if (k === 'switch_digital_queue_id') config.queueId = v;
      if (k === 'switch_digital_send_signature') config.sendSignature = parseSwitchSendSignatureFromDb(v);
      if (k === 'switch_digital_close_ticket') config.closeTicket = parseSwitchCloseTicketFromDb(v);
    });
  }
  if (!config.token || String(config.token).trim() === '') {
    await gravarLogEnvioWhatsapp(pool, req, {
      idConvocacao,
      numero: numeroCelular,
      status: 'ERRO',
      erro: 'Token Switch Digital não configurado',
    });
    return { ok: false, error: 'Token Switch Digital não configurado' };
  }
  const numeroBase = String(numeroCelular || '').replace(/\D/g, '');
  let numeroLimpo = numeroBase;
  if (!jaTemDdi && (numeroLimpo.length === 10 || numeroLimpo.length === 11)) {
    numeroLimpo = `55${numeroLimpo}`;
  }
  const minimo = jaTemDdi ? 10 : 12;
  if (!numeroLimpo || numeroLimpo.length < minimo || numeroLimpo.length > 15) {
    await gravarLogEnvioWhatsapp(pool, req, {
      idConvocacao,
      numero: numeroLimpo || numeroBase,
      status: 'ERRO',
      erro: 'Número de celular inválido',
    });
    return { ok: false, error: 'Número de celular inválido' };
  }
  console.log(
    '[SWITCH DIGITAL] enviarUmaMensagem (CONFIGURACAO): sendSignature=%s closeTicket=%s userId=%s queueId=%s endpoint=%s',
    config.sendSignature,
    config.closeTicket,
    (config.userId && String(config.userId).trim()) || '(omitido)',
    (config.queueId && String(config.queueId).trim()) || '(omitido)',
    (config.endpoint && String(config.endpoint).split('?')[0]) || ''
  );
  const refEnvio = String(protocolo || '').trim() || protocoloInstante();
  const corpoEnvio = refEnvio ? anexarProtocoloWhatsApp(corpoMensagem, refEnvio) : String(corpoMensagem || '');
  const requestBody = montarPayloadSwitch(config, numeroLimpo, corpoEnvio);
  await ritmoWa.aguardarIntervaloDisparo(ritmoWa.chaveCanalSwitch(config.token, tidSw));

  let logStatusEnvio = 'ERRO';
  let logMensagemErro = null;
  let logDhEnvio = null;
  let logStatusHttp = null;
  let logTempoResposta = null;
  let logDetalhesJson = null;

  const postarSwitch = async (body) => {
    const inicio = Date.now();
    const switchRes = await fetch(config.endpoint, {
      method: config.metodo,
      headers: {
        'Authorization': `Bearer ${config.token}`,
        'Content-Type': config.contentType
      },
      body: JSON.stringify(body)
    });
    const tempo = Date.now() - inicio;
    const responseText = await switchRes.text();
    let responseData;
    try { responseData = JSON.parse(responseText); } catch (e) { responseData = responseText; }
    return { switchRes, tempo, responseData };
  };

  try {
    const { switchRes, tempo, responseData } = await postarSwitch(requestBody);

    logDhEnvio = new Date();
    if (switchRes.ok) {
      logStatusEnvio = 'ENVIADO';
      logStatusHttp = switchRes.status;
      logTempoResposta = tempo;
      logDetalhesJson = typeof responseData === 'object' ? JSON.stringify(responseData) : String(responseData);
    } else {
      logMensagemErro = (typeof responseData === 'object' ? (responseData.message || responseData.error || JSON.stringify(responseData)) : String(responseData)).substring(0, 500);
      logStatusHttp = switchRes.status;
      logTempoResposta = tempo;
      logDetalhesJson = typeof responseData === 'object' ? JSON.stringify(responseData) : String(responseData);
    }
  } catch (errApi) {
    logDhEnvio = logDhEnvio || new Date();
    logMensagemErro = (errApi.message || '').substring(0, 500);
    logDetalhesJson = JSON.stringify({ error: errApi.message });
  }

  if (logMensagemErro) logMensagemErro = limparTextoSwitch(logMensagemErro).substring(0, 500);

  const sgUserLog = getSgUser(req) || 'SYSTEM';
  const detalhesStr = (logDetalhesJson || '').substring(0, 4000);

  const idConvLog = Number(idConvocacao);
  const temConvocacao = Number.isFinite(idConvLog) && idConvLog > 0;

  if (temConvocacao) {
    await gravarLogEnvioWhatsapp(pool, req, {
      idConvocacao: idConvLog,
      numero: numeroLimpo,
      status: logStatusEnvio,
      erro: logMensagemErro,
      dhEnvio: logDhEnvio,
    });
  }

  try {
    if (!temConvocacao) {
      return {
        ok: logStatusEnvio === 'ENVIADO',
        error: logMensagemErro || undefined,
        interromperFila: ritmoWa.erroInterrompeFila(logMensagemErro),
      };
    }
    await pool.request()
      .input('IDCONVOCACAO', sql.Int, idConvLog)
      .input('TIPO', 'envio_switch')
      .input('TITULO', `Switch Digital - ${logStatusEnvio === 'ENVIADO' ? 'Enviado' : 'Erro'}`)
      .input('MENSAGEM', logStatusEnvio === 'ENVIADO' ? `Enviado para ${numeroLimpo}` : (logMensagemErro || 'Erro no envio'))
      .input('DETALHES', detalhesStr)
      .input('STATUS_HTTP', logStatusHttp)
      .input('TEMPO_RESPOSTA', logTempoResposta)
      .input('sgUser', sgUserLog)
      .query(`
        INSERT INTO [dbo].[LOGSWEBHOOKMETA]
          ([IDCONVOCACAO], [TIPO], [TITULO], [MENSAGEM], [DETALHES], [STATUS_HTTP], [TEMPO_RESPOSTA], [DHLOG], [DHMAINTENANCE], [SGUSER], [SERVERORIG])
        VALUES
          (@IDCONVOCACAO, @TIPO, @TITULO, @MENSAGEM, @DETALHES, @STATUS_HTTP, @TEMPO_RESPOSTA, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, @sgUser, 'AppDVcargas')
      `);
  } catch (logErr) {
    console.error('[SWITCH DIGITAL] Erro ao gravar LOGSWEBHOOKMETA:', logErr.message);
  }

  return {
    ok: logStatusEnvio === 'ENVIADO',
    error: logMensagemErro || undefined,
    interromperFila: ritmoWa.erroInterrompeFila(logMensagemErro),
  };
}

module.exports = {
  parseSwitchSendSignatureFromDb,
  parseSwitchCloseTicketFromDb,
  horaMinutoAgora,
  protocoloInstante,
  montarPayloadSwitch,
  anexarProtocoloWhatsApp,
  refDeConvocacao,
  registrarResumoEtapaWhatsApp,
  enviarUmaMensagemSwitchDigital,
};
