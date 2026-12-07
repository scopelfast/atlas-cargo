'use strict';

/**
 * Atlas Pay — WhatsApp pré-PIX + controle de automação.
 * Switch = canal do tenant que cobra (conexão: beneficiário; uso: default).
 * Sem inventar número. Toda tentativa (envio ou skip) vai para FIN_WHATSAPP_LOG.
 */

const { pool } = require('../config/db');
const { getDefaultTenantId } = require('../middleware/tenant.middleware');
const { enviarUmaMensagemSwitchDigital } = require('./whatsapp-switch-digital.service');
const fin = require('./financeiro-cobranca.service');

const CHAVES_PIX = {
  chave: 'fin_pix_chave',
  tipo: 'fin_pix_tipo',
  titular: 'fin_pix_titular',
  cidade: 'fin_pix_cidade',
};

const CHAVE_TPL_AVISO = 'fin_wa_tpl_aviso';
const CHAVE_TPL_PIX = 'fin_wa_tpl_pix';
const CHAVE_TPL_BAIXA_PAGADOR = 'fin_wa_tpl_baixa_pagador';
const CHAVE_TPL_BAIXA_TENANT = 'fin_wa_tpl_baixa_tenant';
const CHAVE_CONTATO_CENTRAL = 'fin_wa_contato_central';

const CHAVE_PIX_NA_CONFIRMACAO = 'fin_wa_pix_na_confirmacao';
const CHAVE_PIX_NO_GERAR_USO = 'fin_wa_pix_no_gerar_uso';
const CHAVE_BAIXA_PAGADOR = 'fin_wa_na_baixa_pagador';
const CHAVE_BAIXA_TENANT = 'fin_wa_na_baixa_tenant';

const TPL_AVISO_PADRAO =
  'Olá{{saudacao_nome}}!\n\n' +
  'Há uma fatura Atlas Pay em aberto (#{{id}}, {{modalidade}}) no valor de {{valor}}{{linha_vencimento}}.\n' +
  '{{linha_ajuste}}' +
  '{{linha_viagem}}{{linha_rota}}' +
  'Qualquer dúvida, fale com a central{{linha_central}}.';

const TPL_PIX_PADRAO =
  'Olá{{saudacao_nome}}!\n\n' +
  'Segue a chave PIX para pagamento da fatura Atlas Pay #{{id}} — {{valor}}{{linha_venc_curto}}.\n' +
  '{{linha_ajuste}}' +
  '{{linha_viagem}}{{linha_rota}}\n' +
  '{{bloco_pix}}' +
  'Após o pagamento, envie o comprovante. Obrigado{{linha_central}}.';

const TPL_BAIXA_PAGADOR_PADRAO =
  'Olá{{saudacao_nome}}!\n\n' +
  'Confirmamos o recebimento da fatura Atlas Pay #{{id}} ({{modalidade}}) no valor de {{valor}}.\n' +
  '{{linha_ajuste}}' +
  '{{linha_viagem}}{{linha_rota}}' +
  'Obrigado. Qualquer dúvida, fale com a central{{linha_central}}.';

const TPL_BAIXA_TENANT_PADRAO =
  'Olá{{saudacao_nome}}!\n\n' +
  'Atlas Pay — baixa registrada.\n' +
  'Fatura #{{id}} ({{modalidade}}) no valor de {{valor}} foi quitada pelo pagador.\n' +
  '{{linha_ajuste}}' +
  '{{linha_viagem}}{{linha_rota}}' +
  'Controle operacional.';

function sn(v, def) {
  const s = String(v == null ? '' : v)
    .trim()
    .toUpperCase();
  if (s === 'S' || s === 'N') return s;
  return def || 'N';
}

function aplicarPlaceholders(template, vars) {
  if (template == null) return '';
  let out = String(template);
  Object.keys(vars).forEach((key) => {
    const val = vars[key] == null ? '' : String(vars[key]);
    const re = new RegExp(
      `\\{\\{\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`,
      'gi'
    );
    out = out.replace(re, val);
  });
  return out;
}

function soDigitos(v) {
  return String(v || '').replace(/\D/g, '');
}

function mascaraDestino(num) {
  const d = soDigitos(num);
  if (d.length < 4) return '••••';
  return '••••' + d.slice(-4);
}

function normalizarDestino(raw, ddi) {
  let d = soDigitos(raw);
  if (!d) return '';
  if (d.startsWith('0')) d = d.slice(1);
  const dd = soDigitos(ddi);
  if ((d.length === 10 || d.length === 11) && dd) {
    d = dd + d;
  } else if (d.length === 10 || d.length === 11) {
    d = '55' + d;
  }
  if (d.length < 12 || d.length > 15) return '';
  return d;
}

function fmtReaisCentavos(cents) {
  const n = Number(cents) || 0;
  return (n / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

async function lerConfigPix(clientOrPool) {
  const db = clientOrPool || pool;
  const tid = getDefaultTenantId();
  const r = await db.query(
    `SELECT "CHAVE", "VALOR" FROM "CONFIGURACAO"
      WHERE "TENANT_ID" = $1
        AND "CHAVE" = ANY($2::text[])`,
    [tid, Object.values(CHAVES_PIX)]
  );
  const map = {};
  for (const row of r.rows || []) {
    const k = row.CHAVE || row.chave;
    const v = row.VALOR != null ? row.VALOR : row.valor;
    map[k] = v == null ? '' : String(v).trim();
  }
  return {
    chave: map[CHAVES_PIX.chave] || '',
    tipo: (map[CHAVES_PIX.tipo] || 'EVP').toUpperCase(),
    titular: map[CHAVES_PIX.titular] || '',
    cidade: map[CHAVES_PIX.cidade] || '',
  };
}

function tenantTemplateDaCobranca(cob) {
  const mod = String(cob.MODALIDADE || '').toUpperCase();
  if (mod === 'USO_PLATAFORMA') return getDefaultTenantId();
  return (
    String(
      cob.BENEFICIARIO_TENANT_ID ||
        cob.beneficiario_tenant_id ||
        cob.TENANT_ID ||
        cob.tenant_id ||
        ''
    ).trim() || getDefaultTenantId()
  );
}

/** Canal Switch = quem cobra (mesmo tenant dos textos). */
function tenantCanalSwitch(cob) {
  return tenantTemplateDaCobranca(cob);
}

async function switchTokenConfigurado(tenantId) {
  const tid = String(tenantId || '').trim() || getDefaultTenantId();
  const r = await pool.query(
    `SELECT "VALOR" FROM "CONFIGURACAO"
      WHERE "TENANT_ID" = $1 AND "CHAVE" = 'switch_digital_token'
      LIMIT 1`,
    [tid]
  );
  const v = r.rows && r.rows[0] ? r.rows[0].VALOR || r.rows[0].valor : '';
  return !!(v && String(v).trim());
}

async function lerAutomacaoWa(tenantId) {
  const tid = String(tenantId || '').trim() || getDefaultTenantId();
  const isDefault = tid === String(getDefaultTenantId()).trim();
  const chaves = [
    CHAVE_PIX_NA_CONFIRMACAO,
    CHAVE_PIX_NO_GERAR_USO,
    CHAVE_BAIXA_PAGADOR,
    CHAVE_BAIXA_TENANT,
    CHAVE_TPL_BAIXA_PAGADOR,
    CHAVE_TPL_BAIXA_TENANT,
  ];
  const r = await pool.query(
    `SELECT "CHAVE", "VALOR" FROM "CONFIGURACAO"
      WHERE "TENANT_ID" = $1 AND "CHAVE" = ANY($2::text[])`,
    [tid, chaves]
  );
  const map = {};
  for (const row of r.rows || []) {
    const k = row.CHAVE || row.chave;
    map[k] = row.VALOR != null ? row.VALOR : row.valor;
  }
  const switchOk = await switchTokenConfigurado(tid);
  const pixConfirmacao = sn(map[CHAVE_PIX_NA_CONFIRMACAO], 'N');
  const pixNoGerarUso = isDefault ? sn(map[CHAVE_PIX_NO_GERAR_USO], 'N') : 'N';
  const baixaPagador = sn(map[CHAVE_BAIXA_PAGADOR], 'N');
  const baixaTenant = sn(map[CHAVE_BAIXA_TENANT], 'N');
  const algumMarcado =
    pixConfirmacao === 'S' ||
    pixNoGerarUso === 'S' ||
    baixaPagador === 'S' ||
    baixaTenant === 'S';
  return {
    tenantId: tid,
    isDefault,
    switchConfigurado: switchOk,
    pixNaConfirmacao: pixConfirmacao,
    pixNoGerarUso,
    naBaixaPagador: baixaPagador,
    naBaixaTenant: baixaTenant,
    tplBaixaPagador: map[CHAVE_TPL_BAIXA_PAGADOR] == null ? '' : String(map[CHAVE_TPL_BAIXA_PAGADOR]),
    tplBaixaTenant: map[CHAVE_TPL_BAIXA_TENANT] == null ? '' : String(map[CHAVE_TPL_BAIXA_TENANT]),
    automacaoAtiva: algumMarcado && switchOk,
    algumEnvioMarcado: algumMarcado,
    avisoGestor: !algumMarcado
      ? 'WhatsApp financeiro sem disparo marcado neste tenant. Baixas e cobranças seguem controladas na tela; configure em Configurações → Atlas Pay — automação.'
      : !switchOk
        ? 'Há disparo WhatsApp marcado, mas a integração Switch Digital não está ativa neste tenant (token). Configure o Switch ou desmarque os envios.'
        : null,
  };
}

async function resolverDestinoCobranca(cob) {
  const mod = String(cob.MODALIDADE || '').toUpperCase();
  if (mod === 'USO_PLATAFORMA') {
    const pagadorTid = String(cob.PAGADOR_TENANT_ID || cob.TENANT_ID || '').trim();
    let row = null;
    try {
      const r = await pool.query(
        `SELECT "TELEFONE", "DDI", "NM_CLIENTE", "NM_CONTATO"
           FROM "SAAS_CLIENTE_CONTRATANTE"
          WHERE TRIM("TENANT_ID") = $1
          LIMIT 1`,
        [pagadorTid]
      );
      row = (r.rows && r.rows[0]) || null;
    } catch (e) {
      if (e.code !== '42703') throw e;
      const r2 = await pool.query(
        `SELECT "NM_CLIENTE" FROM "SAAS_CLIENTE_CONTRATANTE"
          WHERE TRIM("TENANT_ID") = $1 LIMIT 1`,
        [pagadorTid]
      );
      row = (r2.rows && r2.rows[0]) || null;
    }
    if (!row) {
      throw new fin.ErroFinanceiro(
        'Cliente SaaS do pagador não encontrado para WhatsApp.',
        422,
        'FIN_WA_SEM_CLIENTE'
      );
    }
    const dest = normalizarDestino(row.TELEFONE || row.telefone, row.DDI || row.ddi);
    if (!dest) {
      throw new fin.ErroFinanceiro(
        'Cadastre o telefone do cliente em 9.5 → Clientes (TELEFONE) para enviar WhatsApp.',
        422,
        'FIN_WA_SEM_TELEFONE'
      );
    }
    return {
      destino: dest,
      nome: row.NM_CONTATO || row.nm_contato || row.NM_CLIENTE || row.nm_cliente || pagadorTid,
    };
  }

  const cd = cob.PAGADOR_CDCADASTRO;
  if (cd == null) {
    throw new fin.ErroFinanceiro(
      'Cobrança sem motorista pagador para WhatsApp.',
      422,
      'FIN_WA_SEM_PAGADOR'
    );
  }
  const r = await pool.query(
    `SELECT "NRCELULAR", "RZSOCIAL", "NMFANTASIA"
       FROM "CADASTROGERAL"
      WHERE "CDCADASTRO" = $1
      LIMIT 1`,
    [cd]
  );
  const row = (r.rows && r.rows[0]) || null;
  if (!row) {
    throw new fin.ErroFinanceiro('Motorista não encontrado.', 422, 'FIN_WA_SEM_MOTORISTA');
  }
  const dest = normalizarDestino(row.NRCELULAR || row.nrcelular, null);
  if (!dest) {
    throw new fin.ErroFinanceiro(
      'Motorista sem celular válido no cadastro.',
      422,
      'FIN_WA_SEM_TELEFONE'
    );
  }
  const nome =
    row.RZSOCIAL || row.rzsocial || row.NMFANTASIA || row.nmfantasia || String(cd);
  return { destino: dest, nome: String(nome).trim() };
}

async function resolverDestinoTenantBeneficiario(cob) {
  const tidBen = tenantTemplateDaCobranca(cob);
  let row = null;
  try {
    const r = await pool.query(
      `SELECT "TELEFONE", "DDI", "NM_CLIENTE", "NM_CONTATO", "TENANT_ID"
         FROM "SAAS_CLIENTE_CONTRATANTE"
        WHERE TRIM("TENANT_ID") = $1
        LIMIT 1`,
      [tidBen]
    );
    row = (r.rows && r.rows[0]) || null;
  } catch (e) {
    if (e.code !== '42703') throw e;
  }
  if (!row) {
    return {
      ok: false,
      erro: `Sem cliente SaaS / telefone para avisar o tenant ${tidBen}.`,
      tenantId: tidBen,
    };
  }
  const dest = normalizarDestino(row.TELEFONE || row.telefone, row.DDI || row.ddi);
  if (!dest) {
    return {
      ok: false,
      erro: `Tenant ${tidBen} sem telefone em 9.5 → Clientes.`,
      tenantId: tidBen,
    };
  }
  return {
    ok: true,
    destino: dest,
    nome: row.NM_CONTATO || row.nm_contato || row.NM_CLIENTE || row.nm_cliente || tidBen,
    tenantId: tidBen,
  };
}

async function garantirLog() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "FIN_WHATSAPP_LOG" (
      "ID" bigserial PRIMARY KEY,
      "DH" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "ID_COBRANCA" bigint NULL,
      "TENANT_ID" varchar(64) NOT NULL,
      "TIPO" varchar(30) NOT NULL,
      "SGUSUARIO" varchar(80) NULL,
      "RESULTADO" char(1) NOT NULL,
      "DETALHE" varchar(400) NULL,
      "DESTINO_MASCARA" varchar(20) NULL,
      "IP" varchar(64) NULL
    )
  `);
}

async function registrarLog(row) {
  await garantirLog();
  try {
    await pool.query(
      `INSERT INTO "FIN_WHATSAPP_LOG"
        ("ID_COBRANCA", "TENANT_ID", "TIPO", "SGUSUARIO", "RESULTADO", "DETALHE", "DESTINO_MASCARA", "IP")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        row.idCobranca || null,
        row.tenantId,
        row.tipo,
        row.usuario || null,
        row.resultado,
        String(row.detalhe || '').slice(0, 400) || null,
        row.destinoMascara || null,
        row.ip || null,
      ]
    );
  } catch (e) {
    // Ambiente sem migration: tenta tipos legados só se CHECK bloquear
    if (e && String(e.message || '').includes('CK_FIN_WA_TIPO')) {
      const tipoLegado =
        row.tipo === 'PIX_CONFIRMACAO'
          ? 'PIX'
          : row.tipo === 'BAIXA_PAGADOR' || row.tipo === 'BAIXA_TENANT' || row.tipo === 'SKIP_CONFIG'
            ? 'AVISO_ABERTA'
            : row.tipo;
      await pool.query(
        `INSERT INTO "FIN_WHATSAPP_LOG"
          ("ID_COBRANCA", "TENANT_ID", "TIPO", "SGUSUARIO", "RESULTADO", "DETALHE", "DESTINO_MASCARA", "IP")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          row.idCobranca || null,
          row.tenantId,
          tipoLegado,
          row.usuario || null,
          row.resultado,
          String(`[${row.tipo}] ${row.detalhe || ''}`).slice(0, 400) || null,
          row.destinoMascara || null,
          row.ip || null,
        ]
      );
      return;
    }
    throw e;
  }
}

function fmtDataSp(v) {
  if (!v) return '';
  try {
    return new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  } catch (_) {
    return '';
  }
}

function fmtDataHoraSp(v) {
  if (!v) return '';
  try {
    return new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  } catch (_) {
    return '';
  }
}

function fmtVencimentoCobranca(cob) {
  return fmtDataSp(cob.DH_VENCIMENTO || cob.dh_vencimento);
}

function fmtTelefoneExibicao(raw) {
  const d = soDigitos(raw);
  if (!d) return '';
  // Remove DDI 55 só para exibir estilo local quando BR
  const local = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return local || d;
}

async function lerContatoCentral(tenantId) {
  const tid = String(tenantId || '').trim() || getDefaultTenantId();
  const r = await pool.query(
    `SELECT "CHAVE", "VALOR" FROM "CONFIGURACAO"
      WHERE "TENANT_ID" = $1
        AND "CHAVE" = ANY($2::text[])`,
    [tid, [CHAVE_CONTATO_CENTRAL, 'whatsapp_destino_suporte']]
  );
  let fin = '';
  let suporte = '';
  for (const row of r.rows || []) {
    const k = row.CHAVE || row.chave;
    const v = row.VALOR != null ? String(row.VALOR).trim() : '';
    if (k === CHAVE_CONTATO_CENTRAL) fin = v;
    if (k === 'whatsapp_destino_suporte') suporte = v;
  }
  const raw = fin || suporte || String(process.env.TELEFONE_SUPORTE || '').trim();
  return {
    raw,
    exibicao: fmtTelefoneExibicao(raw),
  };
}

async function carregarContextoViagem(cob) {
  const idViagem = cob.IDVIAGEM != null ? cob.IDVIAGEM : cob.idviagem;
  const tid = String(cob.TENANT_ID || cob.tenant_id || '').trim();
  const vazio = {
    id_viagem: idViagem != null ? String(idViagem) : '',
    id_convocacao:
      cob.IDCONVOCACAO != null
        ? String(cob.IDCONVOCACAO)
        : cob.idconvocacao != null
          ? String(cob.idconvocacao)
          : '',
    origem: '',
    destino: '',
    rota: '',
    data_carregamento: '',
    data_descarga: '',
    frete: '',
    roteiro: '',
    contratador_nome: '',
    contratador_contato: '',
  };
  if (idViagem == null || idViagem === '' || !tid) return vazio;
  try {
    const r = await pool.query(
      `SELECT
          v."IDVIAGEM",
          v."VLFRETE",
          v."DTPREVINICIO",
          v."DTPREVFINAL",
          r."DSROTEIRO",
          co."NMCIDADE" AS ORIGEM_CIDADE,
          co."ESTADO" AS ORIGEM_ESTADO,
          cd."NMCIDADE" AS DESTINO_CIDADE,
          cd."ESTADO" AS DESTINO_ESTADO,
          upper(COALESCE(NULLIF(TRIM(cg."RZSOCIAL"), ''), TRIM(cg."NMFANTASIA"))) AS CONTRATADOR_NOME,
          cg."NRCELULAR" AS CONTRATADOR_CELULAR
         FROM "VIAGEMMESTRE" v
         LEFT JOIN "ROTEIRO" r
           ON r."IDROTEIRO" = v."IDROTEIRO"
          AND (r."TENANT_ID" = v."TENANT_ID" OR r."TENANT_ID" = 'default')
         LEFT JOIN "CIDADE" co ON co."CDCIDADE" = r."CDCIDADEORIGEM"
         LEFT JOIN "CIDADE" cd ON cd."CDCIDADE" = r."CDCIDADEDESTINO"
         LEFT JOIN "CADASTROGERAL" cg
           ON cg."CDCADASTRO" = v."CDCONTRATADOR"
          AND cg."TENANT_ID" = v."TENANT_ID"
        WHERE v."IDVIAGEM" = $1 AND TRIM(v."TENANT_ID") = $2
        LIMIT 1`,
      [idViagem, tid]
    );
    const row = (r.rows && r.rows[0]) || null;
    if (!row) return vazio;
    const oc = (row.ORIGEM_CIDADE || row.origem_cidade || '').toString().trim();
    const oe = (row.ORIGEM_ESTADO || row.origem_estado || '').toString().trim();
    const dc = (row.DESTINO_CIDADE || row.destino_cidade || '').toString().trim();
    const de = (row.DESTINO_ESTADO || row.destino_estado || '').toString().trim();
    const origem = [oc, oe].filter(Boolean).join('/') || oc;
    const destino = [dc, de].filter(Boolean).join('/') || dc;
    const freteNum = row.VLFRETE != null ? Number(row.VLFRETE) : NaN;
    return {
      id_viagem: String(row.IDVIAGEM != null ? row.IDVIAGEM : idViagem),
      id_convocacao: vazio.id_convocacao,
      origem,
      destino,
      rota: origem && destino ? `${origem} → ${destino}` : origem || destino || '',
      data_carregamento: fmtDataHoraSp(row.DTPREVINICIO || row.dtprevinicio),
      data_descarga: fmtDataHoraSp(row.DTPREVFINAL || row.dtprevfinal),
      frete: Number.isFinite(freteNum)
        ? freteNum.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
        : '',
      roteiro: (row.DSROTEIRO || row.dsroteiro || '').toString().trim(),
      contratador_nome: (row.CONTRATADOR_NOME || row.contratador_nome || '').toString().trim(),
      contratador_contato: fmtTelefoneExibicao(
        row.CONTRATADOR_CELULAR || row.contratador_celular || ''
      ),
    };
  } catch (e) {
    console.warn('[atlas-pay] contexto viagem p/ WhatsApp:', e && e.message);
    return vazio;
  }
}

function capitalizarLinha(s) {
  const t = String(s || '').trim();
  if (!t) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function aplicarLinhaAjuste(texto, linha) {
  const t = String(texto || '').trim();
  const l = String(linha || '').trim();
  if (!l) return t;
  if (t.indexOf(l) >= 0) return t;
  return `${t}\n${l}`;
}

function ajusteDaCobranca(cob) {
  return fin.textoAjusteFinanceiro(
    cob.VALOR_CENTAVOS != null ? cob.VALOR_CENTAVOS : cob.valor_centavos,
    cob.AJUSTE_CENTAVOS != null ? cob.AJUSTE_CENTAVOS : cob.ajuste_centavos,
    cob.VL_LIQUIDADO_CENTAVOS != null ? cob.VL_LIQUIDADO_CENTAVOS : cob.vl_liquidado_centavos
  );
}

function detalheEnvioOk(cob) {
  const aj = ajusteDaCobranca(cob);
  if (aj.linha) return `enviado · ${aj.linha}`;
  return `enviado · ${fmtReaisCentavos(aj.fatura)}`;
}

async function varsCobranca(cob, nome) {
  const id = cob.ID || cob.id;
  const aj = ajusteDaCobranca(cob);
  const valor = fmtReaisCentavos(aj.valorExibir);
  const linhaAjuste = capitalizarLinha(aj.linha);
  const mod =
    String(cob.MODALIDADE || '').toUpperCase() === 'USO_PLATAFORMA'
      ? 'uso da plataforma'
      : 'conexão';
  const vencTxt = fmtVencimentoCobranca(cob);
  const nomeStr = nome ? String(nome).trim() : '';
  const primeiro = nomeStr ? nomeStr.split(/\s+/)[0] : '';
  const tidCfg = tenantTemplateDaCobranca(cob);
  const [ctx, central] = await Promise.all([
    carregarContextoViagem(cob),
    lerContatoCentral(tidCfg),
  ]);
  const centralTxt = central.exibicao || central.raw || '';
  return {
    id: String(id),
    valor,
    valor_fatura: fmtReaisCentavos(aj.fatura),
    valor_liquidado: fmtReaisCentavos(aj.liquidado),
    linha_ajuste: linhaAjuste ? `${linhaAjuste}\n` : '',
    modalidade: mod,
    vencimento: vencTxt,
    linha_vencimento: vencTxt ? `, vencimento ${vencTxt}` : '',
    linha_venc_curto: vencTxt ? ` (venc. ${vencTxt})` : '',
    nome: nomeStr,
    primeiro_nome: primeiro,
    saudacao_nome: primeiro ? `, ${primeiro}` : '',
    data_hoje: fmtDataSp(new Date()),
    id_viagem: ctx.id_viagem,
    id_convocacao: ctx.id_convocacao,
    origem: ctx.origem,
    destino: ctx.destino,
    rota: ctx.rota,
    data_carregamento: ctx.data_carregamento,
    data_descarga: ctx.data_descarga,
    frete: ctx.frete,
    roteiro: ctx.roteiro,
    contratador_nome: ctx.contratador_nome,
    contratador_contato: ctx.contratador_contato,
    central_contato: centralTxt,
    linha_viagem: ctx.id_viagem ? `Viagem: ${ctx.id_viagem}\n` : '',
    linha_rota: ctx.rota ? `Rota: ${ctx.rota}\n` : '',
    linha_central: centralTxt ? ` (${centralTxt})` : '',
    bloco_contratador:
      ctx.contratador_nome || ctx.contratador_contato
        ? `Contratador: ${ctx.contratador_nome || '—'}${
            ctx.contratador_contato ? ` · ${ctx.contratador_contato}` : ''
          }\n`
        : '',
  };
}

async function lerTemplatesWa(tenantId) {
  const tid = String(tenantId || '').trim() || getDefaultTenantId();
  const r = await pool.query(
    `SELECT "CHAVE", "VALOR" FROM "CONFIGURACAO"
      WHERE "TENANT_ID" = $1
        AND "CHAVE" = ANY($2::text[])`,
    [tid, [CHAVE_TPL_AVISO, CHAVE_TPL_PIX, CHAVE_TPL_BAIXA_PAGADOR, CHAVE_TPL_BAIXA_TENANT]]
  );
  const map = {
    [CHAVE_TPL_AVISO]: '',
    [CHAVE_TPL_PIX]: '',
    [CHAVE_TPL_BAIXA_PAGADOR]: '',
    [CHAVE_TPL_BAIXA_TENANT]: '',
  };
  for (const row of r.rows || []) {
    const k = row.CHAVE || row.chave;
    const v = row.VALOR != null ? row.VALOR : row.valor;
    if (k && map[k] !== undefined) map[k] = v == null ? '' : String(v);
  }
  return {
    tenantId: tid,
    aviso: map[CHAVE_TPL_AVISO],
    pix: map[CHAVE_TPL_PIX],
    baixaPagador: map[CHAVE_TPL_BAIXA_PAGADOR],
    baixaTenant: map[CHAVE_TPL_BAIXA_TENANT],
  };
}

async function montarTextoAviso(cob, nome, templateRaw) {
  const vars = await varsCobranca(cob, nome);
  const tpl =
    templateRaw != null && String(templateRaw).trim() ? String(templateRaw) : TPL_AVISO_PADRAO;
  return aplicarLinhaAjuste(aplicarPlaceholders(tpl, vars), vars.linha_ajuste);
}

async function montarTextoPix(cob, nome, pix, templateRaw) {
  const vars = await varsCobranca(cob, nome);
  const bloco = [];
  if (pix.titular) bloco.push(`Titular: ${pix.titular}`);
  if (pix.tipo) bloco.push(`Tipo: ${pix.tipo}`);
  bloco.push(`Chave PIX: ${pix.chave}`);
  if (pix.cidade) bloco.push(`Cidade: ${pix.cidade}`);
  bloco.push('');
  vars.titular = pix.titular || '';
  vars.tipo_pix = pix.tipo || '';
  vars.chave_pix = pix.chave || '';
  vars.cidade = pix.cidade || '';
  vars.bloco_pix = bloco.join('\n') + (bloco.length ? '\n' : '');
  const tpl =
    templateRaw != null && String(templateRaw).trim() ? String(templateRaw) : TPL_PIX_PADRAO;
  return aplicarLinhaAjuste(aplicarPlaceholders(tpl, vars), vars.linha_ajuste);
}

async function montarTextoBaixaPagador(cob, nome, templateRaw) {
  const vars = await varsCobranca(cob, nome);
  const tpl =
    templateRaw != null && String(templateRaw).trim()
      ? String(templateRaw)
      : TPL_BAIXA_PAGADOR_PADRAO;
  return aplicarLinhaAjuste(aplicarPlaceholders(tpl, vars), vars.linha_ajuste);
}

async function montarTextoBaixaTenant(cob, nome, templateRaw) {
  const vars = await varsCobranca(cob, nome);
  const tpl =
    templateRaw != null && String(templateRaw).trim()
      ? String(templateRaw)
      : TPL_BAIXA_TENANT_PADRAO;
  return aplicarLinhaAjuste(aplicarPlaceholders(tpl, vars), vars.linha_ajuste);
}

async function dispararSwitch({ cob, destino, texto, tipoLog, usuario, ip, req, protocolo }) {
  const tidSwitch = tenantCanalSwitch(cob);
  let ok = false;
  let detalhe = '';
  let interromperFila = false;
  try {
    const r = await enviarUmaMensagemSwitchDigital(pool, req || null, {
      idConvocacao: null,
      numeroCelular: destino,
      corpoMensagem: texto,
      tenantId: tidSwitch,
      jaTemDdi: true,
      protocolo: protocolo || `FIN-${tipoLog}-${cob.ID || cob.id}`,
    });
    ok = !!(r && r.ok === true);
    interromperFila = !!(r && r.interromperFila);
    if (!ok && r && r.error) detalhe = String(r.error);
    if (!ok && !detalhe) detalhe = 'Switch não confirmou envio';
  } catch (e) {
    detalhe = e.message || String(e);
    ok = false;
    interromperFila = require('./whatsapp-ritmo.service').erroInterrompeFila(detalhe);
  }

  await registrarLog({
    idCobranca: cob.ID || cob.id,
    tenantId: String(cob.TENANT_ID || tidSwitch),
    tipo: tipoLog,
    usuario,
    resultado: ok ? 'S' : 'N',
    detalhe: ok ? detalheEnvioOk(cob) : detalhe,
    destinoMascara: mascaraDestino(destino),
    ip,
  });

  return {
    ok,
    detalhe,
    destinoMascara: mascaraDestino(destino),
    tipo: tipoLog,
    interromperFila,
  };
}

async function enviarParaCobranca({ tenantId, id, usuario, ip, tipo, req }) {
  const cob = await fin.obterCobranca(tenantId, id);
  if (!cob) throw new fin.ErroFinanceiro('Cobrança não encontrada.', 404, 'NAO_ENCONTRADA');
  if (String(cob.STATUS).toUpperCase() !== 'ABERTA') {
    throw new fin.ErroFinanceiro('Só envia WhatsApp para cobrança em aberto.', 409, 'STATUS');
  }

  const { destino, nome } = await resolverDestinoCobranca(cob);
  const tidTpl = tenantTemplateDaCobranca(cob);
  const templates = await lerTemplatesWa(tidTpl);
  let texto;
  let tipoLog = tipo;

  if (tipo === 'PIX' || tipo === 'PIX_CONFIRMACAO' || tipo === 'PIX_GERAR_USO') {
    const pix = await lerConfigPix();
    if (!pix.chave) {
      throw new fin.ErroFinanceiro(
        'Configure a chave PIX em Configurações → Atlas Pay — chave PIX (tenant default).',
        422,
        'FIN_PIX_NAO_CONFIG'
      );
    }
    texto = await montarTextoPix(cob, nome, pix, templates.pix);
    if (tipo === 'PIX_CONFIRMACAO') tipoLog = 'PIX_CONFIRMACAO';
    else if (tipo === 'PIX_GERAR_USO') tipoLog = 'PIX_GERAR_USO';
    else tipoLog = 'PIX';
  } else {
    tipoLog = 'AVISO_ABERTA';
    texto = await montarTextoAviso(cob, nome, templates.aviso);
  }

  const r = await dispararSwitch({
    cob,
    destino,
    texto,
    tipoLog,
    usuario,
    ip,
    req,
    protocolo: `FIN-${tipoLog === 'AVISO_ABERTA' ? 'AVI' : 'PIX'}-${cob.ID || cob.id}`,
  });

  if (!r.ok) {
    throw new fin.ErroFinanceiro(r.detalhe || 'Falha ao enviar WhatsApp.', 502, 'FIN_WA_FALHA');
  }

  return {
    ok: true,
    destinoMascara: r.destinoMascara,
    tipo: tipoLog,
    cobrancaId: cob.ID || cob.id,
  };
}

async function reenviarFalha({ tenantId, id, tipo, usuario, ip, req }) {
  const t = String(tipo || '').trim().toUpperCase();
  if (t === 'PIX' || t === 'PIX_CONFIRMACAO' || t === 'PIX_GERAR_USO' || t === 'AVISO_ABERTA') {
    return enviarParaCobranca({ tenantId, id, usuario, ip, tipo: t, req });
  }
  if (t !== 'BAIXA_PAGADOR' && t !== 'BAIXA_TENANT') {
    throw new fin.ErroFinanceiro('Este tipo não reenvia nesta tela. Dispense se já resolveu.', 422, 'TIPO_SEM_REENVIO');
  }
  const cob = await fin.obterCobranca(tenantId, id);
  if (!cob) throw new fin.ErroFinanceiro('Cobrança não encontrada.', 404, 'NAO_ENCONTRADA');
  const tidTpl = tenantTemplateDaCobranca(cob);
  const templates = await lerTemplatesWa(tidTpl);
  if (t === 'BAIXA_PAGADOR') {
    const { destino, nome } = await resolverDestinoCobranca(cob);
    const texto = await montarTextoBaixaPagador(cob, nome, templates.baixaPagador);
    const r = await dispararSwitch({
      cob, destino, texto, tipoLog: 'BAIXA_PAGADOR', usuario, ip, req, protocolo: `FIN-BX-P-${id}`,
    });
    if (!r.ok) throw new fin.ErroFinanceiro(r.detalhe || 'Falha ao enviar WhatsApp.', 502, 'FIN_WA_FALHA');
    return { ok: true, tipo: t, cobrancaId: id, destinoMascara: r.destinoMascara };
  }
  const destT = await resolverDestinoTenantBeneficiario(cob);
  if (!destT.ok) throw new fin.ErroFinanceiro(destT.erro || 'Sem destino da torre.', 422, 'FIN_WA_SEM_DESTINO');
  const texto = await montarTextoBaixaTenant(cob, destT.nome, templates.baixaTenant);
  const r = await dispararSwitch({
    cob, destino: destT.destino, texto, tipoLog: 'BAIXA_TENANT', usuario, ip, req, protocolo: `FIN-BX-T-${id}`,
  });
  if (!r.ok) throw new fin.ErroFinanceiro(r.detalhe || 'Falha ao enviar WhatsApp.', 502, 'FIN_WA_FALHA');
  return { ok: true, tipo: t, cobrancaId: id, destinoMascara: r.destinoMascara };
}

async function enviarPix(opts) {
  return enviarParaCobranca({ ...opts, tipo: 'PIX' });
}

async function enviarAvisoAberta(opts) {
  return enviarParaCobranca({ ...opts, tipo: 'AVISO_ABERTA' });
}

/**
 * PIX automático ao gerar cobrança de uso (mensalidade SaaS). Só lê config do default.
 * Nunca derruba o Gerar.
 */
async function processarPixNoGerarUso({ cobranca, usuario, ip, req }) {
  const cob = cobranca;
  if (!cob || !(cob.ID || cob.id)) {
    return { status: 'IGNORADO', detalhe: 'Sem cobrança gerada' };
  }
  const mod = String(cob.MODALIDADE || '').toUpperCase();
  if (mod !== 'USO_PLATAFORMA') {
    return { status: 'IGNORADO', detalhe: 'Não é cobrança de uso' };
  }
  const tidCfg = getDefaultTenantId();
  const auto = await lerAutomacaoWa(tidCfg);
  const idCob = cob.ID || cob.id;

  if (auto.pixNoGerarUso !== 'S') {
    await registrarLog({
      idCobranca: idCob,
      tenantId: String(cob.TENANT_ID || tidCfg),
      tipo: 'SKIP_CONFIG',
      usuario,
      resultado: 'N',
      detalhe: 'PIX no gerar uso/mensalidade desmarcado (fin_wa_pix_no_gerar_uso=N)',
      destinoMascara: null,
      ip,
    });
    return {
      status: 'SKIP_CONFIG',
      avisoGestor:
        auto.avisoGestor ||
        'PIX na mensalidade (gerar uso) não está marcado no tenant default. Cobrança gerada; envie manualmente se precisar.',
    };
  }

  if (!auto.switchConfigurado) {
    await registrarLog({
      idCobranca: idCob,
      tenantId: String(cob.TENANT_ID || tidCfg),
      tipo: 'SKIP_CONFIG',
      usuario,
      resultado: 'N',
      detalhe: 'PIX no gerar uso marcado, mas Switch sem token no default',
      destinoMascara: null,
      ip,
    });
    return {
      status: 'SEM_SWITCH',
      avisoGestor: auto.avisoGestor,
    };
  }

  try {
    const data = await enviarParaCobranca({
      tenantId: String(cob.TENANT_ID),
      id: idCob,
      usuario,
      ip,
      tipo: 'PIX_GERAR_USO',
      req,
    });
    return { status: 'ENVIADO', destinoMascara: data.destinoMascara };
  } catch (e) {
    return {
      status: 'ERRO',
      avisoGestor: e.message || 'Falha no PIX automático ao gerar uso/mensalidade',
      detalhe: e.message,
    };
  }
}

/**
 * PIX automático na confirmação. Nunca derruba a confirmação.
 * @returns {{ status, avisoGestor?, destinoMascara?, detalhe? }}
 */
async function processarPixNaConfirmacao({ cobranca, usuario, ip, req }) {
  const cob = cobranca;
  if (!cob || !(cob.ID || cob.id)) {
    return { status: 'IGNORADO', detalhe: 'Sem cobrança gerada' };
  }
  const tidCfg = tenantTemplateDaCobranca(cob);
  const auto = await lerAutomacaoWa(tidCfg);
  const idCob = cob.ID || cob.id;

  if (auto.pixNaConfirmacao !== 'S') {
    await registrarLog({
      idCobranca: idCob,
      tenantId: String(cob.TENANT_ID || tidCfg),
      tipo: 'SKIP_CONFIG',
      usuario,
      resultado: 'N',
      detalhe: 'PIX na confirmação desmarcado (fin_wa_pix_na_confirmacao=N)',
      destinoMascara: null,
      ip,
    });
    return {
      status: 'SKIP_CONFIG',
      avisoGestor:
        auto.avisoGestor ||
        'PIX na confirmação não está marcado. Cobrança gerada; envie manualmente se precisar.',
    };
  }

  if (!auto.switchConfigurado) {
    await registrarLog({
      idCobranca: idCob,
      tenantId: String(cob.TENANT_ID || tidCfg),
      tipo: 'SKIP_CONFIG',
      usuario,
      resultado: 'N',
      detalhe: 'PIX na confirmação marcado, mas Switch sem token neste tenant',
      destinoMascara: null,
      ip,
    });
    return {
      status: 'SEM_SWITCH',
      avisoGestor: auto.avisoGestor,
    };
  }

  try {
    const data = await enviarParaCobranca({
      tenantId: String(cob.TENANT_ID),
      id: idCob,
      usuario,
      ip,
      tipo: 'PIX_CONFIRMACAO',
      req,
    });
    return { status: 'ENVIADO', destinoMascara: data.destinoMascara };
  } catch (e) {
    return {
      status: 'ERRO',
      avisoGestor: e.message || 'Falha no PIX automático na confirmação',
      detalhe: e.message,
    };
  }
}

/**
 * WhatsApp na baixa (pagador e/ou tenant). Nunca falha a baixa financeira.
 */
async function processarWhatsappNaBaixa({ cobranca, usuario, ip, req }) {
  const cob = cobranca;
  const tidCfg = tenantTemplateDaCobranca(cob);
  const auto = await lerAutomacaoWa(tidCfg);
  const idCob = cob.ID || cob.id;
  const tentativas = [];
  const avisos = [];

  const nenhum = auto.naBaixaPagador !== 'S' && auto.naBaixaTenant !== 'S';
  if (nenhum) {
    await registrarLog({
      idCobranca: idCob,
      tenantId: String(cob.TENANT_ID || tidCfg),
      tipo: 'SKIP_CONFIG',
      usuario,
      resultado: 'N',
      detalhe: 'Baixa sem WhatsApp marcado (fin_wa_na_baixa_*=N) — controle na tela',
      destinoMascara: null,
      ip,
    });
    return {
      status: 'SKIP_CONFIG',
      automacao: auto,
      avisoGestor:
        'Baixa registrada. Não há configuração ativa de WhatsApp na baixa neste tenant — controle só pela tela Atlas Pay. Ative em Configurações → Switch / WhatsApp → Atlas Pay — automação.',
      tentativas,
    };
  }

  if (!auto.switchConfigurado) {
    await registrarLog({
      idCobranca: idCob,
      tenantId: String(cob.TENANT_ID || tidCfg),
      tipo: 'SKIP_CONFIG',
      usuario,
      resultado: 'N',
      detalhe: 'Baixa com envio marcado, mas Switch sem token — gestor avisado',
      destinoMascara: null,
      ip,
    });
    return {
      status: 'SEM_SWITCH',
      automacao: auto,
      avisoGestor: auto.avisoGestor,
      tentativas,
    };
  }

  const templates = await lerTemplatesWa(tidCfg);
  let canalRecusou = false;

  if (auto.naBaixaPagador === 'S') {
    try {
      const { destino, nome } = await resolverDestinoCobranca(cob);
      const texto = await montarTextoBaixaPagador(cob, nome, templates.baixaPagador);
      const r = await dispararSwitch({
        cob,
        destino,
        texto,
        tipoLog: 'BAIXA_PAGADOR',
        usuario,
        ip,
        req,
        protocolo: `FIN-BX-P-${idCob}`,
      });
      tentativas.push(r);
      if (r.interromperFila) canalRecusou = true;
      if (!r.ok) avisos.push(`Pagador: ${r.detalhe}`);
    } catch (e) {
      await registrarLog({
        idCobranca: idCob,
        tenantId: String(cob.TENANT_ID || tidCfg),
        tipo: 'BAIXA_PAGADOR',
        usuario,
        resultado: 'N',
        detalhe: e.message || String(e),
        destinoMascara: null,
        ip,
      });
      tentativas.push({ ok: false, tipo: 'BAIXA_PAGADOR', detalhe: e.message });
      if (require('./whatsapp-ritmo.service').erroInterrompeFila(e.message)) canalRecusou = true;
      avisos.push(`Pagador: ${e.message || 'falha'}`);
    }
  }

  if (auto.naBaixaTenant === 'S' && !canalRecusou) {
    try {
      const destT = await resolverDestinoTenantBeneficiario(cob);
      if (!destT.ok) {
        await registrarLog({
          idCobranca: idCob,
          tenantId: String(cob.TENANT_ID || tidCfg),
          tipo: 'BAIXA_TENANT',
          usuario,
          resultado: 'N',
          detalhe: destT.erro,
          destinoMascara: null,
          ip,
        });
        tentativas.push({ ok: false, tipo: 'BAIXA_TENANT', detalhe: destT.erro });
        avisos.push(`Tenant: ${destT.erro}`);
      } else {
        const texto = await montarTextoBaixaTenant(cob, destT.nome, templates.baixaTenant);
        const r = await dispararSwitch({
          cob,
          destino: destT.destino,
          texto,
          tipoLog: 'BAIXA_TENANT',
          usuario,
          ip,
          req,
          protocolo: `FIN-BX-T-${idCob}`,
        });
        tentativas.push(r);
        if (!r.ok) avisos.push(`Tenant: ${r.detalhe}`);
      }
    } catch (e) {
      await registrarLog({
        idCobranca: idCob,
        tenantId: String(cob.TENANT_ID || tidCfg),
        tipo: 'BAIXA_TENANT',
        usuario,
        resultado: 'N',
        detalhe: e.message || String(e),
        destinoMascara: null,
        ip,
      });
      tentativas.push({ ok: false, tipo: 'BAIXA_TENANT', detalhe: e.message });
      avisos.push(`Tenant: ${e.message || 'falha'}`);
    }
  }

  const enviados = tentativas.filter((t) => t.ok).length;
  const status =
    enviados === tentativas.length && tentativas.length
      ? 'ENVIADO'
      : enviados > 0
        ? 'PARCIAL'
        : 'ERRO';

  return {
    status,
    automacao: auto,
    avisoGestor: avisos.length
      ? `Baixa OK. WhatsApp: ${avisos.join(' · ')}`
      : enviados
        ? null
        : null,
    tentativas,
    enviados,
  };
}

async function statusPixConfig() {
  const pix = await lerConfigPix();
  return {
    configurado: !!pix.chave,
    tipo: pix.tipo || null,
    titular: pix.titular || null,
    chaveMascara: pix.chave
      ? pix.chave.length <= 4
        ? '••••'
        : '••••' + pix.chave.slice(-4)
      : null,
  };
}

/**
 * Avisos de inadimplência (pré-bloqueio / bloqueio) → motorista, tenant e suporte.
 * Dedup: 1 envio/dia por tenant+tipoLog+destino mascara.
 */
async function avisarInadimplencia({ avaliacao, req }) {
  const av = avaliacao;
  if (!av) return { ok: false, motivo: 'sem avaliacao' };
  const tipoLog = av.modo === 'BLOQUEADO' ? 'INAD_BLOQ' : av.fase === 'PRE_BLOQUEIO' ? 'INAD_PRE' : null;
  if (!tipoLog) return { ok: false, motivo: 'fase sem aviso' };

  const tid = String(av.tenantId || '').trim() || getDefaultTenantId();
  const switchOk = await switchTokenConfigurado(tid);
  if (!switchOk) {
    await registrarLog({
      idCobranca: av.cobrancas && av.cobrancas[0] ? av.cobrancas[0].id : null,
      tenantId: tid,
      tipo: 'SKIP_CONFIG',
      usuario: 'sistema',
      resultado: 'N',
      detalhe: `${tipoLog}: Switch sem token — aviso inadimplência não enviado`,
      destinoMascara: null,
      ip: null,
    });
    return { ok: false, motivo: 'sem_switch' };
  }

  const finInad = require('./financeiro-inadimplencia.service');
  const lista = finInad.fmtListaCobrancas(av.cobrancas, 6);
  const titulo =
    tipoLog === 'INAD_BLOQ'
      ? 'Atlas Pay — BLOQUEIO por inadimplência'
      : 'Atlas Pay — pré-bloqueio (fatura vencida na carência)';
  const corpoBase =
    `${titulo}\n` +
    `${av.motivo || ''}\n` +
    (lista ? `Lista: ${lista}\n` : '') +
    `Carência: ${av.diasBloqueioAposVencimento} dia(s) após vencimento.`;

  const destinos = [];

  if (String(av.tipoPagador).toUpperCase() === 'MOTORISTA' && av.cdCadastro != null) {
    try {
      const r = await pool.query(
        `SELECT "NRCELULAR", "RZSOCIAL", "NMFANTASIA" FROM "CADASTROGERAL" WHERE "CDCADASTRO" = $1 LIMIT 1`,
        [av.cdCadastro]
      );
      const row = (r.rows && r.rows[0]) || null;
      const num = row ? normalizarDestino(row.NRCELULAR || row.nrcelular, null) : '';
      if (num) {
        destinos.push({
          papel: 'motorista',
          destino: num,
          texto: `Olá!\n\n${corpoBase}`,
        });
      }
    } catch (_) { /* ignore */ }
  }

  try {
    const r = await pool.query(
      `SELECT "TELEFONE", "DDI", "NM_CLIENTE" FROM "SAAS_CLIENTE_CONTRATANTE"
        WHERE TRIM("TENANT_ID") = $1 LIMIT 1`,
      [tid]
    );
    const row = (r.rows && r.rows[0]) || null;
    if (row) {
      const num = normalizarDestino(row.TELEFONE || row.telefone, row.DDI || row.ddi);
      if (num) {
        destinos.push({
          papel: 'tenant',
          destino: num,
          texto: `Olá!\n\n${corpoBase}`,
        });
      }
    }
  } catch (_) { /* ignore */ }

  const central = await lerContatoCentral(tid);
  const numCentral = normalizarDestino(central.raw, null);
  if (numCentral) {
    destinos.push({
      papel: 'suporte',
      destino: numCentral,
      texto: `[SUPORTE]\nTenant: ${tid}\nPagador: ${av.tipoPagador}\n${corpoBase}`,
      tipoOverride: 'INAD_SUPORTE',
    });
  }

  const enviados = [];
  for (const d of destinos) {
    const tipoEnvio = d.tipoOverride || tipoLog;
    const masc = mascaraDestino(d.destino);
    const ja = await pool.query(
      `SELECT 1 FROM "FIN_WHATSAPP_LOG"
        WHERE "TENANT_ID" = $1 AND "TIPO" = $2 AND "DESTINO_MASCARA" = $3
          AND "RESULTADO" = 'S'
          AND "DH"::date = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date
        LIMIT 1`,
      [tid, tipoEnvio, masc]
    );
    if (ja.rows && ja.rows.length) continue;

    const fakeCob = {
      ID: av.cobrancas && av.cobrancas[0] ? av.cobrancas[0].id : null,
      TENANT_ID: tid,
      BENEFICIARIO_TENANT_ID: tid,
      MODALIDADE: 'CONEXAO',
    };
    const r = await dispararSwitch({
      cob: fakeCob,
      destino: d.destino,
      texto: d.texto,
      tipoLog: tipoEnvio,
      usuario: 'sistema',
      ip: null,
      req,
      protocolo: `FIN-${tipoEnvio}-${tid}`,
    });
    enviados.push({ papel: d.papel, ok: r.ok, destinoMascara: masc });
  }
  return { ok: true, enviados };
}

module.exports = {
  enviarPix,
  enviarAvisoAberta,
  reenviarFalha,
  statusPixConfig,
  lerConfigPix,
  lerTemplatesWa,
  lerAutomacaoWa,
  processarPixNaConfirmacao,
  processarPixNoGerarUso,
  processarWhatsappNaBaixa,
  avisarInadimplencia,
  switchTokenConfigurado,
  CHAVE_TPL_AVISO,
  CHAVE_TPL_PIX,
  CHAVE_TPL_BAIXA_PAGADOR,
  CHAVE_TPL_BAIXA_TENANT,
  CHAVE_CONTATO_CENTRAL,
  CHAVE_PIX_NA_CONFIRMACAO,
  CHAVE_PIX_NO_GERAR_USO,
  CHAVE_BAIXA_PAGADOR,
  CHAVE_BAIXA_TENANT,
  TPL_AVISO_PADRAO,
  TPL_PIX_PADRAO,
  TPL_BAIXA_PAGADOR_PADRAO,
  TPL_BAIXA_TENANT_PADRAO,
  aplicarPlaceholders,
  montarTextoAviso,
  montarTextoPix,
  lerContatoCentral,
  sn,
};
