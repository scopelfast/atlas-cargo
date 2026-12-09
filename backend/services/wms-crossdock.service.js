'use strict';

const { pool } = require('../config/db');
const { registrarAcao } = require('../models/usuariologacao.model');

const FASES = ['RECEBIMENTO', 'SEPARACAO', 'PRE_EMBARQUE', 'EMBARCADO', 'ENCERRADO'];
const FASES_SEM_DESVINCULO = new Set(['EMBARCADO', 'ENCERRADO']);

/** Situação da nota na carreta. O alias da linha do lote é n. */
const SQL_SITUACAO_NOTA = `
CASE
  WHEN n."ST_CROSS" = 'SAIU' THEN 'SAIU'
  WHEN EXISTS (
    SELECT 1
      FROM "WMS_CROSSDOCK_ROMANEIO_NFE" rn
      JOIN "WMS_CROSSDOCK_ROMANEIO" rom
        ON rom."CD_ROMANEIO" = rn."CD_ROMANEIO" AND rom."TENANT_ID" = rn."TENANT_ID"
      JOIN "WMS_CARGA_PROGRAMADA_ROMANEIO" j
        ON j."CD_ROMANEIO" = rom."CD_ROMANEIO" AND j."TENANT_ID" = rom."TENANT_ID"
     WHERE rn."CD_NFE" = n."CD_NFE"
       AND rn."TENANT_ID" = n."TENANT_ID"
       AND rom."CD_LOTE" = n."CD_LOTE"
  ) THEN 'NA_VAN'
  WHEN EXISTS (
    SELECT 1
      FROM "WMS_CROSSDOCK_ROMANEIO_NFE" rn
      JOIN "WMS_CROSSDOCK_ROMANEIO" rom
        ON rom."CD_ROMANEIO" = rn."CD_ROMANEIO" AND rom."TENANT_ID" = rn."TENANT_ID"
     WHERE rn."CD_NFE" = n."CD_NFE"
       AND rn."TENANT_ID" = n."TENANT_ID"
       AND rom."CD_LOTE" = n."CD_LOTE"
  ) THEN 'PRONTA'
  ELSE 'NA_CARRETA'
END`;

async function colunaExiste(client, tabela, coluna) {
  const r = await client.query(
    `SELECT 1
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [tabela, coluna]
  );
  return r.rows.length > 0;
}

async function lerPasta(client, tenantId, cdLote) {
  if (!(await colunaExiste(client, 'WMS_CROSSDOCK_LOTE', 'FG_PASTA'))) return 'A';
  const r = await client.query(
    `SELECT "FG_PASTA" FROM "WMS_CROSSDOCK_LOTE" WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
    [cdLote, tenantId]
  );
  return String((r.rows[0] && r.rows[0].FG_PASTA) || 'A').trim().toUpperCase();
}

async function notasAindaNoGalpao(client, tenantId, cdLote) {
  if (!(await colunaExiste(client, 'WMS_CROSSDOCK_LOTE_NFE', 'ST_CROSS'))) return null;
  const r = await client.query(
    `SELECT COUNT(*)::int AS q,
            COUNT(*) FILTER (WHERE COALESCE("ST_CROSS", '') <> 'SAIU')::int AS no_galpao
       FROM "WMS_CROSSDOCK_LOTE_NFE"
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "DH_DESVINCULO" IS NULL`,
    [cdLote, tenantId]
  );
  return { q: Number(r.rows[0].q) || 0, noGalpao: Number(r.rows[0].no_galpao) || 0 };
}

class ErroCrossdock extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ErroCrossdock';
    this.status = status;
  }
}

function digits(v) {
  return v != null ? String(v).replace(/\D/g, '') : '';
}

function sequenciaAceita(atual, nova) {
  if (atual === nova) return true;
  const i = FASES.indexOf(atual);
  const j = FASES.indexOf(nova);
  return i >= 0 && j === i + 1;
}

function interpretarFlagSequencia(v) {
  if (v === true || v === 'S' || v === 's' || v === 'true' || v === 1 || v === '1') return 'S';
  if (v === false || v === 'N' || v === 'n' || v === 'false' || v === 0 || v === '0') return 'N';
  return null;
}

function exigeSequencia(flag) {
  return String(flag || '').trim().toUpperCase() === 'S';
}

async function comTransacao(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

async function travarNfe(client, tenantId, cdNfe) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('wms-crossdock-nfe'), hashtext($1::text))`, [
    String(tenantId) + ':' + String(cdNfe),
  ]);
}

async function carregarLoteAberto(client, tenantId, cdLote) {
  const r = await client.query(
    `SELECT "CD_LOTE", "CODIGO", "FASE", "FG_EXIGIR_SEQUENCIA", "CD_CARGA"
       FROM "WMS_CROSSDOCK_LOTE"
      WHERE "CD_LOTE" = $1::integer
        AND "TENANT_ID" = $2
        AND "FGACTIVE" = 'S'
      FOR UPDATE`,
    [cdLote, tenantId]
  );
  return r.rows[0] || null;
}

async function ocupacaoEmOutroLoteAberto(client, tenantId, cdNfe, cdLote) {
  const r = await client.query(
    `SELECT l."CD_LOTE", l."CODIGO", l."FASE"
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_CROSSDOCK_LOTE" l
         ON l."CD_LOTE" = n."CD_LOTE"
        AND l."TENANT_ID" = n."TENANT_ID"
      WHERE n."TENANT_ID" = $1
        AND n."CD_NFE" = $2::integer
        AND n."CD_LOTE" <> $3::integer
        AND l."FGACTIVE" = 'S'
        AND l."FASE" <> 'ENCERRADO'
        AND n."DH_DESVINCULO" IS NULL
        AND COALESCE(n."FG_OCUPA", 'S') = 'S'
      LIMIT 1`,
    [tenantId, cdNfe, cdLote]
  );
  return r.rows[0] || null;
}

function erroNfOcupada(cdNfe, outra) {
  const codigo = outra && outra.CODIGO ? String(outra.CODIGO) : String(outra && outra.CD_LOTE);
  return new ErroCrossdock(
    409,
    `NF-e ${cdNfe} já está vinculada ao lote ativo ${codigo}, que não está encerrado.`
  );
}

/** Aceita CD_NFE (número) ou chave NF-e (44 dígitos, com ou sem prefixo NFe). */
async function resolverCdNfesParaVinculo(tenantId, rawList, executor) {
  const db = executor || pool;
  const chaves = [];
  const ids = [];
  const vistoChave = new Set();
  const vistoId = new Set();
  for (const item of rawList || []) {
    const s0 = String(item ?? '').trim();
    if (!s0) continue;
    const sans = s0.replace(/^NFe/i, '').replace(/\s/g, '');
    const d = digits(sans);
    if (d.length === 44) {
      if (!vistoChave.has(d)) {
        vistoChave.add(d);
        chaves.push(d);
      }
      continue;
    }
    const n = parseInt(sans, 10);
    if (Number.isFinite(n) && n > 0 && !vistoId.has(n)) {
      vistoId.add(n);
      ids.push(n);
    }
  }
  const cdSet = new Map();
  if (ids.length) {
    const r = await db.query(
      `SELECT "CD_NFE" FROM "WMS_NFE_ENTRADA" WHERE "TENANT_ID" = $1 AND "CD_NFE" = ANY($2::int[])`,
      [tenantId, ids]
    );
    for (const row of r.rows || []) cdSet.set(parseInt(row.CD_NFE, 10), true);
  }
  const foundChaves = new Set();
  if (chaves.length) {
    const r2 = await db.query(
      `SELECT "CD_NFE", trim("CHAVE_NFE"::text) AS ck
         FROM "WMS_NFE_ENTRADA"
        WHERE "TENANT_ID" = $1
          AND regexp_replace(trim("CHAVE_NFE"::text), '\\D', '', 'g') = ANY($2::text[])`,
      [tenantId, chaves]
    );
    for (const row of r2.rows || []) {
      const ck = digits(row.ck);
      if (ck) foundChaves.add(ck);
      cdSet.set(parseInt(row.CD_NFE, 10), true);
    }
  }
  const cdNfes = [...cdSet.keys()];
  const faltId = ids.filter((x) => !cdSet.has(x));
  const faltChave = chaves.filter((c) => !foundChaves.has(c));
  return { cdNfes, faltId, faltChave };
}

function validarListaNfes(resolvido, acao) {
  const { cdNfes, faltId, faltChave } = resolvido;
  if (faltId.length || faltChave.length) {
    const partes = [];
    if (faltId.length) partes.push(`CD_NFE não encontrado(s): ${faltId.join(', ')}`);
    if (faltChave.length) partes.push(`Chave não encontrada(s): ${faltChave.join(', ')}`);
    throw new ErroCrossdock(400, partes.join(' '));
  }
  if (!cdNfes.length) {
    const verbo = acao === 'desvincular' ? 'desvincular' : 'vincular';
    throw new ErroCrossdock(
      400,
      `Informe ao menos uma NF-e para ${verbo} (CD_NFE numérico ou chave de 44 dígitos, com ou sem prefixo NFe).`
    );
  }
  return cdNfes;
}

function dataCodigoCrossdock(agora) {
  const quando = agora instanceof Date ? agora : new Date();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(quando);
}

function formatarCodigoCrossdock(dia, sequencia) {
  const n = Number(sequencia);
  if (!Number.isInteger(n) || n < 1) return null;
  const codigo = `CDK-${dia}-${String(n).padStart(4, '0')}`;
  return codigo.length <= 40 ? codigo : null;
}

function escolherCodigoCrossdock(codigos, agora) {
  const dia = dataCodigoCrossdock(agora);
  const prefixo = `CDK-${dia}-`;
  let maior = 0;
  for (const item of codigos || []) {
    const cod = String(item || '').trim().toUpperCase();
    if (!cod.startsWith(prefixo)) continue;
    const suf = cod.slice(prefixo.length);
    if (!/^[0-9]+$/.test(suf)) continue;
    const n = Number(suf);
    if (Number.isSafeInteger(n) && n > maior) maior = n;
  }
  return formatarCodigoCrossdock(dia, maior + 1);
}

async function gerarCodigoLote(client, tenantId, agora) {
  const dia = dataCodigoCrossdock(agora);
  const prefixo = `CDK-${dia}-`;
  const like = `${prefixo.replace(/[\\%_]/g, '\\$&')}%`;
  const r = await client.query(
    `SELECT "CODIGO"
       FROM "WMS_CROSSDOCK_LOTE"
      WHERE "TENANT_ID" = $1
        AND UPPER("CODIGO") LIKE $2 ESCAPE '\\'`,
    [tenantId, like]
  );
  const codigo = escolherCodigoCrossdock((r.rows || []).map((row) => row.CODIGO), agora);
  if (!codigo) throw new ErroCrossdock(409, 'Não foi possível gerar o código do lote.');
  return codigo;
}

async function criarLote(tenantId, sg, body) {
  const codigoInformado = String(body?.codigo || '').trim().slice(0, 40);
  const automatico = !codigoInformado;
  const nome = String(body?.nome || '').trim().slice(0, 120) || null;
  const observacao = String(body?.observacao || '').trim().slice(0, 255) || null;
  const dhJanela = body?.dhJanelaExpedicao ? new Date(body.dhJanelaExpedicao) : null;
  if (dhJanela && Number.isNaN(dhJanela.getTime())) {
    throw new ErroCrossdock(400, 'Data/hora da previsão operacional inválida.');
  }
  const exigir = body?.exigirSequencia === true ? 'S' : null;
  const fluxo = String(body?.fluxo || 'ENTRADA').trim().toUpperCase() === 'SAIDA' ? 'SAIDA' : 'ENTRADA';
  const modo = String(body?.modoRecebimento || 'POR_NF').trim().toUpperCase() === 'BLOCADO_SKU' ? 'BLOCADO_SKU' : 'POR_NF';
  let tipoAcond = body?.tpAcondicionamento == null || body.tpAcondicionamento === ''
    ? null
    : String(body.tpAcondicionamento).trim().toUpperCase();
  if (tipoAcond === 'ESTIVADA') tipoAcond = 'BATIDA';
  if (tipoAcond && tipoAcond !== 'BATIDA' && tipoAcond !== 'PALETIZADA') {
    throw new ErroCrossdock(400, 'Informe se a carga veio batida/estivada ou paletizada.');
  }
  const temFluxo = await colunaExiste(pool, 'WMS_CROSSDOCK_LOTE', 'TP_FLUXO');
  let criado = null;
  const tentativas = automatico ? 30 : 1;
  for (let t = 0; t < tentativas; t += 1) {
    const codigo = automatico ? await gerarCodigoLote(pool, tenantId) : codigoInformado;
    try {
      const r = await pool.query(
        temFluxo
          ? `INSERT INTO "WMS_CROSSDOCK_LOTE"
               ("TENANT_ID", "CODIGO", "NOME", "FASE", "DH_JANELA_EXPEDICAO", "OBSERVACAO", "FGACTIVE", "SG_USER", "FG_EXIGIR_SEQUENCIA", "TP_FLUXO")
             VALUES ($1, $2::text, $3::text, 'RECEBIMENTO', $4::timestamptz, $5::text, 'S', $6::text, $7::char, $8::text)
             RETURNING "CD_LOTE", "CODIGO", "NOME", "FASE", "DH_JANELA_EXPEDICAO", "OBSERVACAO", "DH_CRIACAO",
                       "CD_CARGA", "FG_EXIGIR_SEQUENCIA", "TP_FLUXO"`
          : `INSERT INTO "WMS_CROSSDOCK_LOTE"
               ("TENANT_ID", "CODIGO", "NOME", "FASE", "DH_JANELA_EXPEDICAO", "OBSERVACAO", "FGACTIVE", "SG_USER", "FG_EXIGIR_SEQUENCIA")
             VALUES ($1, $2::text, $3::text, 'RECEBIMENTO', $4::timestamptz, $5::text, 'S', $6::text, $7::char)
             RETURNING "CD_LOTE", "CODIGO", "NOME", "FASE", "DH_JANELA_EXPEDICAO", "OBSERVACAO", "DH_CRIACAO",
                       "CD_CARGA", "FG_EXIGIR_SEQUENCIA"`,
        temFluxo
          ? [tenantId, codigo, nome, dhJanela, observacao, sg, exigir, fluxo]
          : [tenantId, codigo, nome, dhJanela, observacao, sg, exigir]
      );
      criado = r.rows[0];
      break;
    } catch (e) {
      if (e && e.code === '23505') {
        if (!automatico || t === tentativas - 1) {
          throw new ErroCrossdock(409, automatico
            ? 'Não foi possível gerar o código do lote.'
            : 'Já existe lote com este código.');
        }
        continue;
      }
      throw e;
    }
  }
  if (!criado) throw new ErroCrossdock(409, 'Não foi possível gerar o código do lote.');
  if (await colunaExiste(pool, 'WMS_CROSSDOCK_LOTE', 'MODO_RECEBIMENTO')) {
    await pool.query(
      `UPDATE "WMS_CROSSDOCK_LOTE" SET "MODO_RECEBIMENTO" = $3
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
      [criado.CD_LOTE, tenantId, modo]
    );
  }
  if (await colunaExiste(pool, 'WMS_CROSSDOCK_LOTE', 'TP_ACONDICIONAMENTO')) {
    await pool.query(
      `UPDATE "WMS_CROSSDOCK_LOTE" SET "TP_ACONDICIONAMENTO" = $3
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
      [criado.CD_LOTE, tenantId, tipoAcond]
    );
  }
  if (dhJanela && await colunaExiste(pool, 'WMS_CROSSDOCK_LOTE', 'DT_PREVISAO_SAIDA')) {
    await pool.query(
      `UPDATE "WMS_CROSSDOCK_LOTE" SET "DT_PREVISAO_SAIDA" = $3::timestamptz
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
      [criado.CD_LOTE, tenantId, dhJanela]
    );
  }
  return criado;
}

function sqlListarLotes(comPasta, comDescarga) {
  const pastaCols = comPasta
    ? `, l."FG_PASTA",
           COUNT(n."CD_NFE") FILTER (WHERE n."DH_DESVINCULO" IS NULL AND COALESCE(n."ST_CROSS", '') <> 'SAIU')::integer AS "Q_NO_GALPAO",
           COUNT(n."CD_NFE") FILTER (WHERE n."DH_DESVINCULO" IS NULL AND COALESCE(n."TP_ENTRADA", '') = 'RETORNO')::integer AS "Q_DEV_SAIDA",
           COUNT(n."CD_NFE") FILTER (WHERE n."DH_DESVINCULO" IS NULL AND COALESCE(n."TP_ENTRADA", '') <> 'RETORNO' AND (${SQL_SITUACAO_NOTA}) IN ('NA_VAN', 'SAIU'))::integer AS "Q_SAIDA",
           COUNT(n."CD_NFE") FILTER (WHERE n."DH_DESVINCULO" IS NULL AND COALESCE(n."TP_ENTRADA", '') <> 'RETORNO' AND (${SQL_SITUACAO_NOTA}) NOT IN ('NA_VAN', 'SAIU'))::integer AS "Q_ENTRADA"`
    : '';
  const descargaCols = comDescarga
    ? `, l."DT_CHEGADA", l."DH_INICIO_DESCARGA", l."DH_FIM_DESCARGA", l."TP_ACONDICIONAMENTO", l."TP_FLUXO", l."DH_INICIO_CARREGAMENTO", l."DH_FIM_CARREGAMENTO", l."DH_SAIDA", l."STATUS_CARGA"`
    : '';
  return `
    SELECT l."CD_LOTE", l."CODIGO", l."NOME", l."FASE", l."DH_JANELA_EXPEDICAO", l."OBSERVACAO", l."DH_CRIACAO",
           l."CD_CARGA", l."FG_EXIGIR_SEQUENCIA"${pastaCols}${descargaCols},
           MAX(c."NM_DESCRICAO") AS "CARGA_DESCRICAO",
           MAX(c."ST_CARGA") AS "ST_CARGA",
           COUNT(n."CD_NFE") FILTER (WHERE n."DH_DESVINCULO" IS NULL)::integer AS "Q_NFES"
      FROM "WMS_CROSSDOCK_LOTE" l
      LEFT JOIN "WMS_CROSSDOCK_LOTE_NFE" n
        ON n."TENANT_ID" = l."TENANT_ID" AND n."CD_LOTE" = l."CD_LOTE"
      LEFT JOIN "WMS_CARGA_PROGRAMADA" c
        ON c."CD_CARGA" = l."CD_CARGA" AND c."TENANT_ID" = l."TENANT_ID"
     WHERE l."TENANT_ID" = $1 AND l."FGACTIVE" = 'S'`;
}

function filtroPastaSql(pasta) {
  if (pasta === 'E') return ` AND x."Q_NFES" > 0 AND x."Q_NO_GALPAO" = 0`;
  if (pasta === 'F') return ` AND x."FG_PASTA" = 'F' AND NOT (x."Q_NFES" > 0 AND x."Q_NO_GALPAO" = 0)`;
  if (pasta === 'A') return ` AND COALESCE(x."FG_PASTA", 'A') <> 'F' AND NOT (x."Q_NFES" > 0 AND x."Q_NO_GALPAO" = 0)`;
  return '';
}

async function listarLotesQuery(tenantId, filtro, comPasta, comDescarga) {
  const fase = String(filtro?.fase || '').trim().toUpperCase();
  const codigo = String(filtro?.codigo || '').trim();
  const pasta = String(filtro?.pasta || '').trim().toUpperCase();
  const status = String(filtro?.status || '').trim().toUpperCase();
  const statusOk = ['RECEBIDA', 'EM_CONFERENCIA', 'CONFERIDA', 'EM_SEPARACAO', 'EXPEDIDA', 'PARCIAL'].includes(status);
  const nome = String(filtro?.nome || '').trim().slice(0, 120);
  const nf = String(filtro?.nf || '').trim().slice(0, 44);
  const placa = String(filtro?.placa || '').trim().slice(0, 10);
  const fluxo = String(filtro?.fluxo || '').trim().toUpperCase();
  const fluxoOk = fluxo === 'ENTRADA' || fluxo === 'SAIDA';
  const modo = String(filtro?.modo || '').trim().toUpperCase();
  const modoOk = modo === 'POR_NF' || modo === 'BLOCADO_SKU';
  const embarcador = parseInt(filtro?.embarcador, 10);
  const chegadaDe = /^\d{4}-\d{2}-\d{2}$/.test(String(filtro?.chegadaDe || '')) ? String(filtro.chegadaDe) : '';
  const chegadaAte = /^\d{4}-\d{2}-\d{2}$/.test(String(filtro?.chegadaAte || '')) ? String(filtro.chegadaAte) : '';
  let inner = sqlListarLotes(comPasta, comDescarga);
  const p = [tenantId];
  let i = 2;
  if (fase) {
    inner += ` AND l."FASE" = $${i}`;
    p.push(fase);
    i++;
  }
  if (codigo) {
    inner += ` AND l."CODIGO" ILIKE $${i}`;
    p.push(`%${codigo}%`);
    i++;
  }
  if (nome) {
    inner += ` AND COALESCE(l."NOME", '') ILIKE $${i}`;
    p.push(`%${nome}%`);
    i++;
  }
  if (nf) {
    inner += ` AND EXISTS (
      SELECT 1 FROM "WMS_CROSSDOCK_LOTE_NFE" nf
      JOIN "WMS_NFE_ENTRADA" e
        ON e."CD_NFE" = nf."CD_NFE" AND e."TENANT_ID" = nf."TENANT_ID"
      WHERE nf."CD_LOTE" = l."CD_LOTE" AND nf."TENANT_ID" = l."TENANT_ID" AND nf."DH_DESVINCULO" IS NULL
        AND (COALESCE(e."NUMERO_NF", '') ILIKE $${i} OR COALESCE(e."CHAVE_NFE"::text, '') ILIKE $${i})
    )`;
    p.push(`%${nf}%`);
    i++;
  }
  if (comDescarga) {
    if (statusOk) {
      inner += ` AND COALESCE(l."STATUS_CARGA", 'RECEBIDA') = $${i}`;
      p.push(status);
      i++;
    }
    if (placa) {
      inner += ` AND COALESCE(l."PLACA", '') ILIKE $${i}`;
      p.push(`%${placa}%`);
      i++;
    }
    if (fluxoOk) {
      inner += ` AND COALESCE(l."TP_FLUXO", 'ENTRADA') = $${i}`;
      p.push(fluxo);
      i++;
    }
    if (modoOk) {
      inner += ` AND COALESCE(l."MODO_RECEBIMENTO", 'POR_NF') = $${i}`;
      p.push(modo);
      i++;
    }
    if (Number.isFinite(embarcador)) {
      inner += ` AND l."CD_EMBARCADOR" = $${i}::numeric`;
      p.push(embarcador);
      i++;
    }
    if (chegadaDe) {
      inner += ` AND (l."DT_CHEGADA" AT TIME ZONE 'America/Sao_Paulo')::date >= $${i}::date`;
      p.push(chegadaDe);
      i++;
    }
    if (chegadaAte) {
      inner += ` AND (l."DT_CHEGADA" AT TIME ZONE 'America/Sao_Paulo')::date <= $${i}::date`;
      p.push(chegadaAte);
      i++;
    }
  }
  inner += ` GROUP BY l."CD_LOTE"`;
  let sql = `SELECT * FROM (${inner}) x WHERE 1=1`;
  if (comPasta) sql += filtroPastaSql(pasta);
  sql += ` ORDER BY x."DH_CRIACAO" DESC LIMIT 500`;
  const r = await pool.query(sql, p);
  return r.rows;
}

async function listarLotes(tenantId, filtro) {
  try {
    return await listarLotesQuery(tenantId, filtro, true, true);
  } catch (e) {
    if (e && e.code === '42703') {
      return listarLotesQuery(tenantId, filtro, false, false);
    }
    throw e;
  }
}

async function listarNfesLote(tenantId, cdLote) {
  if (!Number.isFinite(cdLote)) throw new ErroCrossdock(400, 'Lote inválido.');
  const lote = await pool.query(
    `SELECT "CD_LOTE" FROM "WMS_CROSSDOCK_LOTE" WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "FGACTIVE" = 'S'`,
    [cdLote, tenantId]
  );
  if (!lote.rows.length) throw new ErroCrossdock(404, 'Lote não encontrado.');
  const sqlBase = `
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE"
        AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_LOTE" = $1::integer
        AND n."TENANT_ID" = $2
        AND n."DH_DESVINCULO" IS NULL
      ORDER BY n."DH_VINCULO", n."CD_NFE"`;
  try {
    const r = await pool.query(
      `SELECT n."CD_NFE", n."FG_FISICA", trim(e."CHAVE_NFE"::text) AS "CHAVE_NFE", e."NUMERO_NF", e."ST_RECEBIMENTO", n."DH_VINCULO",
              ${SQL_SITUACAO_NOTA} AS "SITUACAO"
       ${sqlBase}`,
      [cdLote, tenantId]
    );
    return r.rows;
  } catch (e) {
    if (!(e && (e.code === '42P01' || e.code === '42703'))) throw e;
    const r = await pool.query(
      `SELECT n."CD_NFE", trim(e."CHAVE_NFE"::text) AS "CHAVE_NFE", e."NUMERO_NF", e."ST_RECEBIMENTO", n."DH_VINCULO",
              'NA_CARRETA' AS "SITUACAO"
       ${sqlBase}`,
      [cdLote, tenantId]
    );
    return r.rows;
  }
}

async function gravarVinculo(client, tenantId, sg, cdLote, cdNfe) {
  const ja = await client.query(
    `SELECT e."NUMERO_NF"
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_LOTE" = $1::integer
        AND n."TENANT_ID" = $2
        AND n."CD_NFE" = $3::integer
        AND n."DH_DESVINCULO" IS NULL`,
    [cdLote, tenantId, cdNfe]
  );
  if (ja.rows[0]) {
    const numero = ja.rows[0].NUMERO_NF || String(cdNfe);
    throw new ErroCrossdock(409, `A NF ${numero} já está nesta carga.`);
  }
  try {
    const rIns = await client.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE" ("CD_LOTE", "CD_NFE", "TENANT_ID", "SG_USER", "FG_OCUPA")
       VALUES ($1::integer, $2::integer, $3, $4::text, 'S')
       ON CONFLICT ("CD_LOTE", "CD_NFE") DO UPDATE
         SET "FG_OCUPA" = 'S',
             "DH_DESVINCULO" = NULL,
             "SG_USER_DESVINCULO" = NULL,
             "DH_VINCULO" = CURRENT_TIMESTAMP,
             "SG_USER" = EXCLUDED."SG_USER"
       WHERE "WMS_CROSSDOCK_LOTE_NFE"."DH_DESVINCULO" IS NOT NULL`,
      [cdLote, cdNfe, tenantId, sg]
    );
    return rIns.rowCount || 0;
  } catch (e) {
    if (e && e.code === '23505' && String(e.constraint || '').indexOf('nfe_lote_aberto') >= 0) {
      const outra = await ocupacaoEmOutroLoteAberto(client, tenantId, cdNfe, cdLote);
      throw erroNfOcupada(cdNfe, outra || { CODIGO: 'outro' });
    }
    throw e;
  }
}

async function vincularNfes(tenantId, sg, cdLote, rawList) {
  if (!Number.isFinite(cdLote)) throw new ErroCrossdock(400, 'Lote inválido.');
  const cdNfes = validarListaNfes(await resolverCdNfesParaVinculo(tenantId, rawList), 'vincular');
  const ordenados = [...cdNfes].sort((a, b) => a - b);
  let inseridos = 0;
  await comTransacao(async (client) => {
    const lote = await carregarLoteAberto(client, tenantId, cdLote);
    if (!lote) throw new ErroCrossdock(404, 'Lote não encontrado.');
    if (String(lote.FASE || '').toUpperCase() === 'ENCERRADO') {
      throw new ErroCrossdock(409, 'Lote encerrado não permite novos vínculos.');
    }
    const pasta = await lerPasta(client, tenantId, cdLote);
    const anda = await notasAindaNoGalpao(client, tenantId, cdLote);
    if (pasta === 'F') {
      throw new ErroCrossdock(409, 'Esta carreta está fechada. Não entra mais nota. As que já estão nela seguem.');
    }
    if (anda && anda.q > 0 && anda.noGalpao === 0) {
      throw new ErroCrossdock(409, 'Esta carreta encerrou: a última nota saiu. Não entra mais nota.');
    }
    for (const cdNfe of ordenados) {
      await travarNfe(client, tenantId, cdNfe);
      const outra = await ocupacaoEmOutroLoteAberto(client, tenantId, cdNfe, cdLote);
      if (outra) throw erroNfOcupada(cdNfe, outra);
      inseridos += await gravarVinculo(client, tenantId, sg, cdLote, cdNfe);
    }
  });
  return { cdLote, vinculados: inseridos, solicitados: cdNfes.length };
}

async function auditarDesvinculo(tenantId, sg, info, ctx) {
  try {
    const tem = await pool.query(`SELECT to_regclass('public."USUARIOLOGACAO"') AS nome`);
    if (!tem.rows[0] || !tem.rows[0].nome) return;
    await registrarAcao({
      sgUsuario: sg,
      tenantId,
      tipoAcao: 'Alteração',
      modulo: 'estoque-recebimento',
      descricao: 'Desvínculo de NF-e do lote de crossdock, sem apagar a NF',
      detalhes: info,
      idRegistro: String(info.cdLote).slice(0, 50),
      tabela: 'WMS_CROSSDOCK_LOTE_NFE',
      ip: ctx && ctx.ip ? String(ctx.ip).slice(0, 50) : null,
      userAgent: ctx && ctx.userAgent ? String(ctx.userAgent).slice(0, 500) : null,
    });
  } catch (_) {}
}

async function desvincularNfes(tenantId, sg, cdLote, rawList, ctx) {
  if (!Number.isFinite(cdLote)) throw new ErroCrossdock(400, 'Lote inválido.');
  const cdNfes = validarListaNfes(await resolverCdNfesParaVinculo(tenantId, rawList), 'desvincular');
  const ordenados = [...cdNfes].sort((a, b) => a - b);
  await comTransacao(async (client) => {
    const lote = await carregarLoteAberto(client, tenantId, cdLote);
    if (!lote) throw new ErroCrossdock(404, 'Lote não encontrado.');
    const fase = String(lote.FASE || '').toUpperCase();
    if (FASES_SEM_DESVINCULO.has(fase)) {
      throw new ErroCrossdock(409, 'Não é possível desvincular NF de lote embarcado ou encerrado.');
    }
    for (const cdNfe of ordenados) await travarNfe(client, tenantId, cdNfe);
    const atuais = await client.query(
      `SELECT "CD_NFE"
         FROM "WMS_CROSSDOCK_LOTE_NFE"
        WHERE "CD_LOTE" = $1::integer
          AND "TENANT_ID" = $2
          AND "CD_NFE" = ANY($3::int[])
          AND "DH_DESVINCULO" IS NULL
        FOR UPDATE`,
      [cdLote, tenantId, ordenados]
    );
    const presentes = new Set((atuais.rows || []).map((row) => parseInt(row.CD_NFE, 10)));
    const faltam = ordenados.filter((cd) => !presentes.has(cd));
    if (faltam.length) {
      throw new ErroCrossdock(400, `NF-e não vinculada(s) a este lote: ${faltam.join(', ')}`);
    }
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
          SET "DH_DESVINCULO" = CURRENT_TIMESTAMP,
              "SG_USER_DESVINCULO" = $4::text,
              "FG_OCUPA" = 'N'
        WHERE "CD_LOTE" = $1::integer
          AND "TENANT_ID" = $2
          AND "CD_NFE" = ANY($3::int[])
          AND "DH_DESVINCULO" IS NULL`,
      [cdLote, tenantId, ordenados, sg]
    );
  });
  await auditarDesvinculo(
    tenantId,
    sg,
    { cdLote, cdNfes: ordenados, desvinculados: ordenados.length },
    ctx
  );
  return { cdLote, desvinculados: ordenados.length, solicitados: ordenados.length };
}

async function liberarOcupacaoDoLote(client, tenantId, cdLote) {
  await client.query(
    `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
        SET "FG_OCUPA" = 'N'
      WHERE "CD_LOTE" = $1::integer
        AND "TENANT_ID" = $2
        AND "DH_DESVINCULO" IS NULL
        AND COALESCE("FG_OCUPA", 'S') = 'S'`,
    [cdLote, tenantId]
  );
}

async function reocuparLote(client, tenantId, cdLote) {
  const links = await client.query(
    `SELECT "CD_NFE"
       FROM "WMS_CROSSDOCK_LOTE_NFE"
      WHERE "CD_LOTE" = $1::integer
        AND "TENANT_ID" = $2
        AND "DH_DESVINCULO" IS NULL
      ORDER BY "CD_NFE"
      FOR UPDATE`,
    [cdLote, tenantId]
  );
  const ids = (links.rows || []).map((row) => parseInt(row.CD_NFE, 10)).filter((n) => Number.isFinite(n));
  for (const cdNfe of ids) {
    await travarNfe(client, tenantId, cdNfe);
    const outra = await ocupacaoEmOutroLoteAberto(client, tenantId, cdNfe, cdLote);
    if (outra) throw erroNfOcupada(cdNfe, outra);
  }
  if (!ids.length) return;
  try {
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
          SET "FG_OCUPA" = 'S'
        WHERE "CD_LOTE" = $1::integer
          AND "TENANT_ID" = $2
          AND "DH_DESVINCULO" IS NULL`,
      [cdLote, tenantId]
    );
  } catch (e) {
    if (e && e.code === '23505') {
      throw new ErroCrossdock(409, 'Não foi possível mudar a fase: uma NF deste lote já está em outro lote ativo.');
    }
    throw e;
  }
}

async function mudarFase(tenantId, sg, cdLote, body) {
  if (!Number.isFinite(cdLote)) throw new ErroCrossdock(400, 'Lote inválido.');
  const fase = String(body?.fase || '').trim().toUpperCase();
  if (!FASES.includes(fase)) throw new ErroCrossdock(400, 'Fase inválida.');
  const informouFlag = body != null && Object.prototype.hasOwnProperty.call(body, 'exigirSequencia');
  const flagNova = informouFlag ? interpretarFlagSequencia(body.exigirSequencia) : null;
  if (informouFlag && !flagNova) throw new ErroCrossdock(400, 'Valor inválido para exigir sequência.');

  const lote = await comTransacao(async (client) => {
    const atual = await carregarLoteAberto(client, tenantId, cdLote);
    if (!atual) throw new ErroCrossdock(404, 'Lote não encontrado.');
    const flagEfetiva = informouFlag ? flagNova : atual.FG_EXIGIR_SEQUENCIA;
    if (exigeSequencia(flagEfetiva) && !sequenciaAceita(String(atual.FASE || '').toUpperCase(), fase)) {
      throw new ErroCrossdock(
        409,
        'A fase precisa seguir a sequência RECEBIMENTO → SEPARACAO → PRE_EMBARQUE → EMBARCADO → ENCERRADO.'
      );
    }
    const faseAtual = String(atual.FASE || '').toUpperCase();
    if (faseAtual === 'ENCERRADO' && fase !== 'ENCERRADO') {
      await reocuparLote(client, tenantId, cdLote);
    }
    const r = await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE"
          SET "FASE" = $3::text,
              "FG_EXIGIR_SEQUENCIA" = CASE WHEN $5::char IS NULL THEN "FG_EXIGIR_SEQUENCIA" ELSE $5::char END,
              "DH_MAINTENANCE" = CURRENT_TIMESTAMP,
              "SG_USER" = $4::text
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "FGACTIVE" = 'S'
      RETURNING "CD_LOTE", "CODIGO", "FASE", "DH_MAINTENANCE", "FG_EXIGIR_SEQUENCIA", "CD_CARGA"`,
      [cdLote, tenantId, fase, sg, informouFlag ? flagNova : null]
    );
    if (fase === 'ENCERRADO') await liberarOcupacaoDoLote(client, tenantId, cdLote);
    return r.rows[0];
  });
  return lote;
}

function parseCdCarga(body) {
  if (!body || body.cdCarga == null || body.cdCarga === '') return null;
  const n = parseInt(body.cdCarga, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new ErroCrossdock(400, 'Código da carga inválido.');
  }
  return n;
}

async function associarCarga(tenantId, sg, cdLote, body) {
  if (!Number.isFinite(cdLote)) throw new ErroCrossdock(400, 'Lote inválido.');
  const cdCarga = parseCdCarga(body);
  return comTransacao(async (client) => {
    const lote = await carregarLoteAberto(client, tenantId, cdLote);
    if (!lote) throw new ErroCrossdock(404, 'Lote não encontrado.');
    let carga = null;
    if (cdCarga != null) {
      const rCarga = await client.query(
        `SELECT "CD_CARGA", "NM_DESCRICAO", "ST_CARGA"
           FROM "WMS_CARGA_PROGRAMADA"
          WHERE "CD_CARGA" = $1::integer
            AND "TENANT_ID" = $2`,
        [cdCarga, tenantId]
      );
      if (!rCarga.rows.length) {
        throw new ErroCrossdock(404, 'Carga programada não encontrada neste tenant.');
      }
      carga = rCarga.rows[0];
    }
    const r = await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE"
          SET "CD_CARGA" = $3::integer,
              "DH_MAINTENANCE" = CURRENT_TIMESTAMP,
              "SG_USER" = $4::text
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "FGACTIVE" = 'S'
      RETURNING "CD_LOTE", "CODIGO", "FASE", "CD_CARGA"`,
      [cdLote, tenantId, cdCarga, sg]
    );
    return { lote: r.rows[0], carga };
  });
}

async function definirPasta(tenantId, sg, cdLote, fechar) {
  if (!Number.isFinite(cdLote)) throw new ErroCrossdock(400, 'Lote inválido.');
  const flag = fechar ? 'F' : 'A';
  const r = await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE"
        SET "FG_PASTA" = $3::char,
            "DH_MAINTENANCE" = CURRENT_TIMESTAMP,
            "SG_USER" = $4::text
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "FGACTIVE" = 'S'
      RETURNING "CD_LOTE", "CODIGO", "FG_PASTA"`,
    [cdLote, tenantId, flag, sg]
  );
  if (!r.rows[0]) throw new ErroCrossdock(404, 'Lote não encontrado.');
  return r.rows[0];
}

module.exports = {
  FASES,
  SQL_SITUACAO_NOTA,
  ErroCrossdock,
  lerPasta,
  notasAindaNoGalpao,
  sequenciaAceita,
  interpretarFlagSequencia,
  resolverCdNfesParaVinculo,
  dataCodigoCrossdock,
  formatarCodigoCrossdock,
  escolherCodigoCrossdock,
  criarLote,
  listarLotes,
  listarNfesLote,
  vincularNfes,
  desvincularNfes,
  mudarFase,
  associarCarga,
  definirPasta,
};
