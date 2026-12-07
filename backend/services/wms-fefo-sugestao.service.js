'use strict';

const { pool } = require('../config/db');
const { listarPosicaoEstoque } = require('./wms-relatorio-posicao-estoque.service');
const { aplicarSaldoEstimadoPorLote } = require('./wms-relatorio-shelf-life-saldo.service');

const MENSAGEM_BASE = 'Não há sugestão FEFO confiável.';
const AVISO_INFORMATIVO =
  'Sugestão informativa. Não seleciona, não reserva, não baixa e não movimenta estoque. A quantidade do lote não passa do saldo disponível já calculado. O saldo do lote é a estimativa FEFO do shelf-life, não uma contagem física.';

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function semFefo(detalhe) {
  const extra = detalhe != null ? String(detalhe).trim() : '';
  return {
    confiavel: false,
    validade: null,
    validadeBr: null,
    lotes: [],
    qtdDisponivelSku: null,
    mensagem: extra ? `${MENSAGEM_BASE} ${extra}` : MENSAGEM_BASE,
    aviso: null,
  };
}

function arred6(n) {
  return Number(Number(n).toFixed(6));
}

function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dataReferenciaIso(raw) {
  const informada = validadeIso(raw);
  if (informada) return informada;
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

function linhaEntraNoRateio(r) {
  if (r.SEM_ENTRADA_ENCERRADA && !r.ORIGEM_INVENTARIO && !r.ORIGEM_TRANSFERENCIA) return false;
  return true;
}

function saldoDaLinha(r) {
  const s = numero(r && r.QTD_SALDO_SKU);
  return s == null ? 0 : s;
}

function disponivelDaLinha(r) {
  const informado = numero(r && r.QTD_DISPONIVEL_SKU);
  if (informado != null) return informado;
  const saldo = numero(r && r.QTD_SALDO_SKU);
  const reserva = numero(r && r.QTD_RESERVA_SKU) || 0;
  if (saldo == null) return 0;
  return arred6(saldo - reserva);
}

function validadeIso(raw) {
  const s = String(raw || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : s;
}

function validadeBr(iso) {
  const s = validadeIso(iso);
  if (!s) return null;
  const [ano, mes, dia] = s.split('-');
  return `${dia}/${mes}/${ano}`;
}

function pareceData(raw) {
  const s = String(raw || '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s);
}

/**
 * Ordena os lotes com saldo para separação: validade mais próxima primeiro.
 * Lote vencido não entra. Lote sem validade fica depois de quem tem validade válida.
 * A quantidade sugerida não passa do disponível do SKU nem do estimado do lote.
 * Usa o rateio de `aplicarSaldoEstimadoPorLote`. Não grava e não escolhe consumo.
 * @param {Array<object>} linhasPosicao
 * @param {number|string} cdDono
 * @param {number|string} cdProduto
 * @param {{ dataReferencia?: string }} [opcoes]
 */
function montarSugestaoFefo(linhasPosicao, cdDono, cdProduto, opcoes) {
  const dono = parseInt(cdDono, 10);
  const prod = parseInt(cdProduto, 10);
  if (!Number.isFinite(dono) || !Number.isFinite(prod)) {
    return semFefo('Informe o dono e o SKU.');
  }

  const ref = dataReferenciaIso(opcoes && opcoes.dataReferencia);
  const doSku = (Array.isArray(linhasPosicao) ? linhasPosicao : []).filter(
    (r) => parseInt(r.CD_DONO, 10) === dono && parseInt(r.CD_PRODUTO, 10) === prod
  );
  if (!doSku.length) return semFefo('Não há validade cadastrada para este SKU.');
  const elegiveis = doSku.filter(linhaEntraNoRateio);
  const base = elegiveis[0] || doSku[0] || null;
  const saldoSku = base ? saldoDaLinha(base) : 0;
  const disponivelSku = base ? disponivelDaLinha(base) : 0;
  const estimados = aplicarSaldoEstimadoPorLote(elegiveis);

  const porLoteValido = new Map();
  let somaEstimadoDatado = 0;
  let pulouVencido = false;
  for (const r of estimados) {
    const iso = validadeIso(r.VALIDADE);
    const lote = String(r.LOTE || '').trim();
    const qtd = Number(r.QTD_SALDO_ESTIMADO);
    if (!iso || !Number.isFinite(qtd) || qtd <= 1e-6) continue;
    somaEstimadoDatado = arred6(somaEstimadoDatado + qtd);
    if (!lote) continue;
    if (iso < ref) {
      pulouVencido = true;
      continue;
    }
    const k = `${lote}|${iso}`;
    const prev = porLoteValido.get(k);
    if (!prev) porLoteValido.set(k, { lote, validade: iso, qtdTeto: qtd, semValidade: false });
    else prev.qtdTeto = arred6(prev.qtdTeto + qtd);
  }

  const datados = [...porLoteValido.values()].filter((g) => g.qtdTeto > 1e-6);
  datados.sort((a, b) => {
    const c = a.validade.localeCompare(b.validade);
    if (c !== 0) return c;
    return a.lote.localeCompare(b.lote, 'pt-BR');
  });

  const porLoteSemData = new Map();
  let validadeIlegivel = false;
  for (const r of elegiveis) {
    const bruto = String(r.VALIDADE || '').trim();
    if (bruto) {
      if (!validadeIso(bruto) && pareceData(bruto)) validadeIlegivel = true;
      continue;
    }
    const lote = String(r.LOTE || '').trim();
    const entrada = Number(r.QTD_ENTRADA) || 0;
    if (!lote || entrada <= 1e-6) continue;
    const prev = porLoteSemData.get(lote);
    if (!prev) porLoteSemData.set(lote, { lote, entrada });
    else prev.entrada = arred6(prev.entrada + entrada);
  }

  let sobraSemData = Math.max(0, arred6(saldoSku - somaEstimadoDatado));
  const semData = [...porLoteSemData.values()].sort((a, b) => a.lote.localeCompare(b.lote, 'pt-BR'));
  const candidatos = datados.slice();
  for (const item of semData) {
    const teto = Math.min(item.entrada, sobraSemData);
    if (teto <= 1e-6) continue;
    candidatos.push({ lote: item.lote, validade: null, qtdTeto: arred6(teto), semValidade: true });
    sobraSemData = arred6(sobraSemData - teto);
  }

  const lotes = [];
  let resto = Math.max(0, disponivelSku);
  for (const c of candidatos) {
    const qtd = Math.min(c.qtdTeto, resto);
    if (!Number.isFinite(qtd) || qtd <= 1e-6) continue;
    const sugerida = arred6(qtd);
    resto = arred6(resto - sugerida);
    lotes.push({
      ordem: lotes.length + 1,
      lote: c.lote,
      validade: c.validade,
      validadeBr: c.validade ? validadeBr(c.validade) : null,
      qtdEstimada: sugerida,
      qtdDisponivel: sugerida,
      semValidade: c.semValidade === true,
    });
  }

  if (!lotes.length) {
    const comIso = elegiveis.filter((r) => validadeIso(r.VALIDADE));
    const comLote = comIso.filter((r) => String(r.LOTE || '').trim());
    if (pulouVencido && !datados.length && somaEstimadoDatado > 1e-6) {
      return semFefo('Os lotes com saldo estão vencidos.');
    }
    if (!comIso.length) {
      if (validadeIlegivel || doSku.some((r) => pareceData(r.VALIDADE) && !validadeIso(r.VALIDADE))) {
        return semFefo('A validade cadastrada não pôde ser lida.');
      }
      if (porLoteSemData.size && saldoSku > 1e-6 && disponivelSku <= 1e-6) {
        return semFefo('Não há saldo disponível.');
      }
      return semFefo('Não há validade cadastrada para este SKU.');
    }
    if (!comLote.length) return semFefo('Há validade sem lote cadastrado.');
    if (somaEstimadoDatado > 1e-6 && disponivelSku <= 1e-6) {
      return semFefo('Não há saldo disponível.');
    }
    return semFefo('Nenhum lote com saldo estimado.');
  }

  const primeiraData = lotes.find((l) => l.validade);
  const extras = [];
  if (lotes.some((l) => l.semValidade)) {
    extras.push('Lote sem validade não fica à frente de lote com validade válida.');
  }
  if (pulouVencido) extras.push('Lote vencido não entra na sugestão.');
  return {
    confiavel: true,
    validade: primeiraData ? primeiraData.validade : null,
    validadeBr: primeiraData ? primeiraData.validadeBr : null,
    lotes,
    qtdDisponivelSku: arred6(Math.max(0, disponivelSku)),
    mensagem: null,
    aviso: extras.length ? `${AVISO_INFORMATIVO} ${extras.join(' ')}` : AVISO_INFORMATIVO,
  };
}

async function produtoPertenceAoDono(tenantId, cdDono, cdProduto) {
  const r = await pool.query(
    `SELECT 1
       FROM "WMS_PRODUTO_DONO" p
      WHERE p."TENANT_ID" = $1
        AND p."CD_DONO" = $2::integer
        AND p."CD_PRODUTO" = $3::integer
        AND COALESCE(p."FGACTIVE", 'S') = 'S'
      LIMIT 1`,
    [tenantId, cdDono, cdProduto]
  );
  return r.rowCount > 0;
}

/**
 * Sugestão FEFO só leitura para um SKU do dono, no tenant da sessão.
 * Não cria linha quando falta lote, validade ou saldo estimado.
 */
async function sugerirFefoSku(tenantId, cdDono, cdProduto) {
  const dono = parseInt(cdDono, 10);
  const prod = parseInt(cdProduto, 10);
  if (!String(tenantId || '').trim() || !Number.isFinite(dono) || !Number.isFinite(prod)) {
    return semFefo('Informe o dono e o SKU.');
  }
  try {
    const ok = await produtoPertenceAoDono(tenantId, dono, prod);
    if (!ok) return semFefo('O SKU não pertence a este dono.');
  } catch (e) {
    if (schemaMissing(e)) return semFefo('Não foi possível confirmar o SKU deste dono.');
    throw e;
  }
  try {
    const pos = await listarPosicaoEstoque(tenantId, dono);
    return montarSugestaoFefo(pos.linhas || [], dono, prod);
  } catch (e) {
    if (schemaMissing(e) || e.code === 'SCHEMA') {
      return semFefo('Não foi possível ler lote e validade.');
    }
    throw e;
  }
}

module.exports = {
  MENSAGEM_BASE,
  AVISO_INFORMATIVO,
  montarSugestaoFefo,
  sugerirFefoSku,
};
