'use strict';

/**
 * Atlas Pay — WhatsApp pré-PIX (chave estática + aviso de fatura aberta).
 * Canal Switch do tenant default. Destino = cadastro do pagador (sem inventar número).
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
}

function montarTextoAviso(cob, nome) {
  const id = cob.ID || cob.id;
  const valor = fmtReaisCentavos(cob.VALOR_CENTAVOS);
  const mod = String(cob.MODALIDADE || '').toUpperCase() === 'USO_PLATAFORMA' ? 'uso da plataforma' : 'conexão';
  const venc = cob.DH_VENCIMENTO || cob.dh_vencimento;
  const vencTxt = venc
    ? new Date(venc).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    : 'a combinar';
  return (
    `Olá${nome ? ', ' + String(nome).split(' ')[0] : ''}!\n\n` +
    `Há uma fatura Atlas Pay em aberto (#${id}, ${mod}) no valor de ${valor}, vencimento ${vencTxt}.\n` +
    `Qualquer dúvida, fale com a Atlas Cargo.`
  );
}

function montarTextoPix(cob, nome, pix) {
  const id = cob.ID || cob.id;
  const valor = fmtReaisCentavos(cob.VALOR_CENTAVOS);
  const venc = cob.DH_VENCIMENTO || cob.dh_vencimento;
  const vencTxt = venc
    ? new Date(venc).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    : 'a combinar';
  const linhas = [
    `Olá${nome ? ', ' + String(nome).split(' ')[0] : ''}!`,
    '',
    `Segue a chave PIX para pagamento da fatura Atlas Pay #${id} — ${valor} (venc. ${vencTxt}).`,
    '',
  ];
  if (pix.titular) linhas.push(`Titular: ${pix.titular}`);
  if (pix.tipo) linhas.push(`Tipo: ${pix.tipo}`);
  linhas.push(`Chave PIX: ${pix.chave}`);
  if (pix.cidade) linhas.push(`Cidade: ${pix.cidade}`);
  linhas.push('', 'Após o pagamento, envie o comprovante. Obrigado.');
  return linhas.join('\n');
}

async function enviarParaCobranca({ tenantId, id, usuario, ip, tipo, req }) {
  const cob = await fin.obterCobranca(tenantId, id);
  if (!cob) throw new fin.ErroFinanceiro('Cobrança não encontrada.', 404, 'NAO_ENCONTRADA');
  if (String(cob.STATUS).toUpperCase() !== 'ABERTA') {
    throw new fin.ErroFinanceiro('Só envia WhatsApp para cobrança em aberto.', 409, 'STATUS');
  }

  const { destino, nome } = await resolverDestinoCobranca(cob);
  let texto;
  let tipoLog = tipo;

  if (tipo === 'PIX') {
    const pix = await lerConfigPix();
    if (!pix.chave) {
      throw new fin.ErroFinanceiro(
        'Configure a chave PIX em CONFIGURACAO (fin_pix_chave) do tenant default.',
        422,
        'FIN_PIX_NAO_CONFIG'
      );
    }
    texto = montarTextoPix(cob, nome, pix);
  } else {
    tipoLog = 'AVISO_ABERTA';
    texto = montarTextoAviso(cob, nome);
  }

  let ok = false;
  let detalhe = '';
  try {
    const r = await enviarUmaMensagemSwitchDigital(pool, req || null, {
      idConvocacao: null,
      numeroCelular: destino,
      corpoMensagem: texto,
      tenantId: getDefaultTenantId(),
      jaTemDdi: true,
      protocolo: `FIN-${tipoLog === 'PIX' ? 'PIX' : 'AVI'}-${cob.ID || cob.id}`,
    });
    ok = !!(r && r.ok === true);
    if (!ok && r && r.error) detalhe = String(r.error);
    if (!ok && !detalhe) detalhe = 'Switch não confirmou envio';
  } catch (e) {
    detalhe = e.message || String(e);
    ok = false;
  }

  await registrarLog({
    idCobranca: cob.ID || cob.id,
    tenantId: String(cob.TENANT_ID || tenantId),
    tipo: tipoLog,
    usuario,
    resultado: ok ? 'S' : 'N',
    detalhe: ok ? 'enviado' : detalhe,
    destinoMascara: mascaraDestino(destino),
    ip,
  });

  if (!ok) {
    throw new fin.ErroFinanceiro(
      detalhe || 'Falha ao enviar WhatsApp.',
      502,
      'FIN_WA_FALHA'
    );
  }

  return {
    ok: true,
    destinoMascara: mascaraDestino(destino),
    tipo: tipoLog,
    cobrancaId: cob.ID || cob.id,
  };
}

async function enviarPix(opts) {
  return enviarParaCobranca({ ...opts, tipo: 'PIX' });
}

async function enviarAvisoAberta(opts) {
  return enviarParaCobranca({ ...opts, tipo: 'AVISO_ABERTA' });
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

module.exports = {
  enviarPix,
  enviarAvisoAberta,
  statusPixConfig,
  lerConfigPix,
};
