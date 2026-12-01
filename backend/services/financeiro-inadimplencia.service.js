'use strict';

/**
 * Atlas Pay Fase 4+ — avaliador de inadimplência (controle $$$).
 * Carência após vencimento + lista de faturas + (opcional) avisos WA.
 * Sem flag/tabela de bloqueio. Reversão = próxima avaliação após PAGA/CANCELADA.
 */

const { pool } = require('../config/db');
const { getDefaultTenantId } = require('../middleware/tenant.middleware');
const { buscarContratoVigente } = require('./financeiro-cobranca.service');
const fusoSp = require('./financeiro-fuso-sp');

const CODE_BLOQUEIO = 'FIN_INADIMPLENTE_BLOQUEIO';
const CODE_ALERTA = 'FIN_INADIMPLENTE_ALERTA';
const CODE_FAIL_OPEN = 'FIN_INAD_FAIL_OPEN';
const MSG_FAIL_OPEN =
  'Não foi possível verificar a situação financeira no momento. A operação foi liberada; tente novamente ou consulte o Atlas Pay.';

const DEFAULT_DIAS_BLOQUEIO = 3;

function liberadoBase(extra) {
  return Object.assign(
    {
      politica: null,
      fgRegraAtiva: null,
      diasBloqueioAposVencimento: DEFAULT_DIAS_BLOQUEIO,
      qtdAbertas: 0,
      qtdVencidas: 0,
      qtdBloqueaveis: 0,
      totalCentavosAbertas: 0,
      totalCentavosVencidas: 0,
      cobrancas: [],
      fase: null,
      modo: 'LIBERADO',
      code: null,
      motivo: null,
      failOpen: false,
      fuso: fusoSp.TZ,
      agoraSp: null,
    },
    extra || {}
  );
}

function isVencida(dhVencimento, agoraWall) {
  if (dhVencimento == null || dhVencimento === '') return false;
  const wall = fusoSp.toSpWall(dhVencimento);
  if (!wall) return false;
  return fusoSp.wallToOrderMs(wall) < fusoSp.wallToOrderMs(agoraWall);
}

function diasAtraso(dhVencimento, agoraWall) {
  if (!isVencida(dhVencimento, agoraWall)) return 0;
  return fusoSp.diasEntre(dhVencimento, agoraWall) || 0;
}

function normalizarDiasBloqueio(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_DIAS_BLOQUEIO;
  return Math.min(3650, Math.floor(n));
}

function fmtListaCobrancas(cobrancas, max) {
  const list = Array.isArray(cobrancas) ? cobrancas : [];
  const lim = max != null ? max : 8;
  const partes = list.slice(0, lim).map((c) => {
    const valor = (Number(c.valorCentavos) / 100).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
    const atr = c.diasAtraso > 0 ? ` · ${c.diasAtraso}d atraso` : '';
    const vi = c.idViagem != null ? ` · viagem ${c.idViagem}` : '';
    return `#${c.id} ${valor}${atr}${vi}`;
  });
  const extra = list.length > lim ? ` (+${list.length - lim})` : '';
  return partes.length ? partes.join('; ') + extra : '';
}

function montarMotivo(av) {
  const isTenant = String(av.tipoPagador || '').toUpperCase() === 'TENANT';
  const valorVenc = (Number(av.totalCentavosVencidas) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const valorAbertas = (Number(av.totalCentavosAbertas) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const lista = fmtListaCobrancas(av.cobrancas);
  const listaPart = lista ? ` Faturas: ${lista}.` : '';
  const carencia = Number(av.diasBloqueioAposVencimento);

  if (av.modo === 'BLOQUEADO') {
    if (isTenant) {
      return (
        `Operação bloqueada: ${av.qtdBloqueaveis} fatura(s) de uso com atraso ≥ ${carencia} dia(s) (${valorVenc}).` +
        listaPart +
        ' Quite com a Atlas; a baixa no sistema é da instalação padrão.'
      );
    }
    return (
      `Operação bloqueada: ${av.qtdBloqueaveis} cobrança(s) com atraso ≥ ${carencia} dia(s) (${valorVenc}).` +
      listaPart +
      ' Regularize no Atlas Pay (baixa ou cancelamento) para liberar.'
    );
  }
  if (av.modo === 'ALERTA') {
    if (av.fase === 'PRE_BLOQUEIO') {
      const restam = Math.max(
        0,
        carencia -
          Math.max.apply(
            null,
            (av.cobrancas || []).map((c) => Number(c.diasAtraso) || 0).concat([0])
          )
      );
      return (
        `Pré-bloqueio: há ${av.qtdVencidas} fatura(s) vencida(s) (${valorVenc}).` +
        ` Carência ${carencia} dia(s) após vencimento` +
        (restam > 0 ? ` · ~${restam} dia(s) até o bloqueio` : '') +
        '.' +
        listaPart +
        ' Regularize no Atlas Pay.'
      );
    }
    const vencPart = av.qtdVencidas > 0 ? ` Destas, ${av.qtdVencidas} vencida(s).` : '';
    if (isTenant) {
      return (
        `Há ${av.qtdAbertas} fatura(s) de uso em aberto com a Atlas (${valorAbertas}).` +
        vencPart +
        listaPart +
        ' Acompanhe em Cobranças — a baixa é da Atlas após o pagamento.'
      );
    }
    return (
      `Há ${av.qtdAbertas} cobrança(s) em aberto (${valorAbertas}).` +
      vencPart +
      listaPart +
      ' Regularize no Atlas Pay quando possível.'
    );
  }
  return null;
}

/**
 * Avalia pagador MOTORISTA ou TENANT no tenant da operação.
 */
async function avaliarPagador(opts) {
  const tipo = String((opts && opts.tipo) || '').toUpperCase();
  const tenantId = String((opts && opts.tenantId) || '').trim();
  const agoraWall = fusoSp.nowSpWall(opts && opts.nowMs);
  const q = (opts && opts.q) || ((sql, params) => pool.query(sql, params));

  if (!tenantId || (tipo !== 'MOTORISTA' && tipo !== 'TENANT')) {
    return liberadoBase({ agoraSp: agoraWall, motivo: 'Parâmetros inválidos — liberado.' });
  }

  let contrato = null;
  try {
    contrato = await buscarContratoVigente(q, tenantId);
  } catch (e) {
    console.error('[fin-inad] falha contrato vigente (fail-open):', e && e.message ? e.message : e);
    return liberadoBase({
      agoraSp: agoraWall,
      failOpen: true,
      code: CODE_FAIL_OPEN,
      motivo: MSG_FAIL_OPEN,
    });
  }

  const fgRegra = contrato ? String(contrato.FG_REGRA_ATIVA || 'N').toUpperCase() : 'N';
  const politica = contrato
    ? String(contrato.POLITICA_INADIMPLENCIA || 'ALERTA').toUpperCase() === 'BLOQUEIO'
      ? 'BLOQUEIO'
      : 'ALERTA'
    : null;
  const diasBloqueio = contrato
    ? normalizarDiasBloqueio(
        contrato.DIAS_BLOQUEIO_APOS_VENCIMENTO != null
          ? contrato.DIAS_BLOQUEIO_APOS_VENCIMENTO
          : contrato.dias_bloqueio_apos_vencimento
      )
    : DEFAULT_DIAS_BLOQUEIO;

  if (!contrato || fgRegra !== 'S') {
    return liberadoBase({
      agoraSp: agoraWall,
      politica,
      fgRegraAtiva: fgRegra,
      diasBloqueioAposVencimento: diasBloqueio,
      motivo: 'Regra financeira desligada ou sem contrato — sem enforcement.',
    });
  }

  let rows = [];
  try {
    if (tipo === 'MOTORISTA') {
      const cd = Number(opts.cdCadastro);
      if (!Number.isFinite(cd)) {
        return liberadoBase({
          agoraSp: agoraWall,
          politica,
          fgRegraAtiva: fgRegra,
          diasBloqueioAposVencimento: diasBloqueio,
          motivo: 'Motorista inválido — liberado.',
        });
      }
      const r = await q(
        `SELECT c."ID", c."VALOR_CENTAVOS", c."DH_VENCIMENTO", c."STATUS", c."MODALIDADE",
                c."IDVIAGEM", c."IDCONVOCACAO"
           FROM "FIN_COBRANCA" c
          WHERE c."TENANT_ID" = $1
            AND c."PAGADOR_TIPO" = 'MOTORISTA'
            AND c."PAGADOR_CDCADASTRO" = $2
            AND c."STATUS" = 'ABERTA'
          ORDER BY c."DH_VENCIMENTO" NULLS LAST, c."ID"`,
        [tenantId, cd]
      );
      rows = r.rows || [];
    } else {
      const r = await q(
        `SELECT c."ID", c."VALOR_CENTAVOS", c."DH_VENCIMENTO", c."STATUS", c."MODALIDADE",
                c."IDVIAGEM", c."IDCONVOCACAO", c."PAGADOR_TENANT_ID", c."TENANT_ID"
           FROM "FIN_COBRANCA" c
          WHERE c."PAGADOR_TIPO" = 'TENANT'
            AND c."PAGADOR_TENANT_ID" = $1
            AND c."STATUS" = 'ABERTA'
          ORDER BY c."DH_VENCIMENTO" NULLS LAST, c."ID"`,
        [tenantId]
      );
      rows = r.rows || [];
    }
  } catch (e) {
    console.error('[fin-inad] falha consulta cobranças (fail-open):', e && e.message ? e.message : e);
    return liberadoBase({
      agoraSp: agoraWall,
      politica,
      fgRegraAtiva: fgRegra,
      diasBloqueioAposVencimento: diasBloqueio,
      failOpen: true,
      code: CODE_FAIL_OPEN,
      motivo: MSG_FAIL_OPEN,
    });
  }

  let qtdAbertas = 0;
  let qtdVencidas = 0;
  let qtdBloqueaveis = 0;
  let totalCentavosAbertas = 0;
  let totalCentavosVencidas = 0;
  const cobrancas = [];

  for (const row of rows) {
    const cent = Number(row.VALOR_CENTAVOS != null ? row.VALOR_CENTAVOS : row.valor_centavos) || 0;
    const dhVenc = row.DH_VENCIMENTO != null ? row.DH_VENCIMENTO : row.dh_vencimento;
    const vencida = isVencida(dhVenc, agoraWall);
    const atraso = diasAtraso(dhVenc, agoraWall);
    const bloqueavel = vencida && atraso >= diasBloqueio;
    qtdAbertas += 1;
    totalCentavosAbertas += cent;
    if (vencida) {
      qtdVencidas += 1;
      totalCentavosVencidas += cent;
    }
    if (bloqueavel) qtdBloqueaveis += 1;
    cobrancas.push({
      id: row.ID != null ? row.ID : row.id,
      valorCentavos: cent,
      dhVencimento: dhVenc,
      diasAtraso: atraso,
      vencida,
      bloqueavel,
      modalidade: row.MODALIDADE || row.modalidade || null,
      idViagem: row.IDVIAGEM != null ? row.IDVIAGEM : row.idviagem != null ? row.idviagem : null,
      idConvocacao:
        row.IDCONVOCACAO != null
          ? row.IDCONVOCACAO
          : row.idconvocacao != null
            ? row.idconvocacao
            : null,
    });
  }

  const av = {
    politica,
    fgRegraAtiva: fgRegra,
    diasBloqueioAposVencimento: diasBloqueio,
    qtdAbertas,
    qtdVencidas,
    qtdBloqueaveis,
    totalCentavosAbertas,
    totalCentavosVencidas,
    cobrancas,
    fase: null,
    modo: 'LIBERADO',
    code: null,
    motivo: null,
    failOpen: false,
    fuso: fusoSp.TZ,
    agoraSp: agoraWall,
    tipoPagador: tipo,
    tenantId,
    cdCadastro: tipo === 'MOTORISTA' ? opts.cdCadastro : null,
  };

  if (qtdAbertas <= 0) {
    av.motivo = 'Sem cobranças em aberto.';
    return av;
  }

  const isDefaultTenant = tipo === 'TENANT' && tenantId === getDefaultTenantId();

  if (politica === 'BLOQUEIO' && qtdBloqueaveis > 0 && !isDefaultTenant) {
    av.modo = 'BLOQUEADO';
    av.fase = 'BLOQUEIO';
    av.code = CODE_BLOQUEIO;
    av.motivo = montarMotivo(av);
    return av;
  }

  av.modo = 'ALERTA';
  av.code = CODE_ALERTA;
  if (politica === 'BLOQUEIO' && qtdVencidas > 0) {
    av.fase = 'PRE_BLOQUEIO';
  } else {
    av.fase = 'ALERTA';
  }
  av.motivo = montarMotivo(av);
  if (isDefaultTenant && politica === 'BLOQUEIO' && qtdBloqueaveis > 0) {
    av.motivo =
      'Tenant default: atraso gera apenas alerta (bloqueio contra si mesmo é proibido). ' +
      av.motivo;
  }
  return av;
}

function warningFromAvaliacao(av) {
  if (!av) return null;
  if (av.failOpen) {
    return {
      code: CODE_FAIL_OPEN,
      message: av.motivo || MSG_FAIL_OPEN,
      failOpen: true,
      politica: av.politica,
      fase: av.fase,
      qtdAbertas: av.qtdAbertas,
      qtdVencidas: av.qtdVencidas,
      qtdBloqueaveis: av.qtdBloqueaveis,
      diasBloqueioAposVencimento: av.diasBloqueioAposVencimento,
      totalCentavosAbertas: av.totalCentavosAbertas,
      totalCentavosVencidas: av.totalCentavosVencidas,
      cobrancas: av.cobrancas || [],
    };
  }
  if (av.modo !== 'ALERTA') return null;
  return {
    code: CODE_ALERTA,
    message: av.motivo,
    politica: av.politica,
    fase: av.fase,
    qtdAbertas: av.qtdAbertas,
    qtdVencidas: av.qtdVencidas,
    qtdBloqueaveis: av.qtdBloqueaveis,
    diasBloqueioAposVencimento: av.diasBloqueioAposVencimento,
    totalCentavosAbertas: av.totalCentavosAbertas,
    totalCentavosVencidas: av.totalCentavosVencidas,
    cobrancas: av.cobrancas || [],
  };
}

function erroBloqueio(av) {
  const e = new Error((av && av.motivo) || 'Operação bloqueada por inadimplência.');
  e.statusCode = 403;
  e.code = CODE_BLOQUEIO;
  e.avaliacao = av;
  e.cobrancas = (av && av.cobrancas) || [];
  return e;
}

/**
 * Avisos WA (motorista / tenant / suporte) com dedup 1×/dia — não derruba o gate.
 */
async function dispararAvisosInadimplencia(av, req) {
  if (!av || (av.modo !== 'BLOQUEADO' && av.fase !== 'PRE_BLOQUEIO')) return;
  try {
    const finWa = require('./financeiro-whatsapp.service');
    if (typeof finWa.avisarInadimplencia === 'function') {
      await finWa.avisarInadimplencia({ avaliacao: av, req });
    }
  } catch (e) {
    console.warn('[fin-inad] aviso WA:', e && e.message);
  }
}

async function aplicarGate(opts) {
  try {
    const avaliacao = await avaliarPagador(opts);
    // Avisos em background lógico (não bloqueia resposta se falhar)
    dispararAvisosInadimplencia(avaliacao, opts && opts.req).catch(() => {});
    if (avaliacao.modo === 'BLOQUEADO') throw erroBloqueio(avaliacao);
    return {
      avaliacao,
      warning: warningFromAvaliacao(avaliacao),
      failOpen: !!avaliacao.failOpen,
    };
  } catch (e) {
    if (e && e.statusCode === 403 && e.code === CODE_BLOQUEIO) {
      dispararAvisosInadimplencia(e.avaliacao, opts && opts.req).catch(() => {});
      throw e;
    }
    console.error('[fin-inad] aplicarGate fail-open:', e && e.message ? e.message : e);
    const avaliacao = liberadoBase({
      failOpen: true,
      code: CODE_FAIL_OPEN,
      motivo: MSG_FAIL_OPEN,
      agoraSp: fusoSp.nowSpWall(),
    });
    return {
      avaliacao,
      warning: warningFromAvaliacao(avaliacao),
      failOpen: true,
    };
  }
}

function anexarWarning(payload, warning) {
  if (!warning) return payload;
  const out = payload && typeof payload === 'object' ? Object.assign({}, payload) : { success: true };
  out.warning = warning;
  return out;
}

module.exports = {
  CODE_BLOQUEIO,
  CODE_ALERTA,
  CODE_FAIL_OPEN,
  MSG_FAIL_OPEN,
  DEFAULT_DIAS_BLOQUEIO,
  avaliarPagador,
  aplicarGate,
  warningFromAvaliacao,
  erroBloqueio,
  anexarWarning,
  isVencida,
  liberadoBase,
  normalizarDiasBloqueio,
  fmtListaCobrancas,
};
