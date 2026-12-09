'use strict';

const { pool } = require('../config/db');
const { ErroCrossdock, resolverCdNfesParaVinculo, SQL_SITUACAO_NOTA, lerPasta, notasAindaNoGalpao, mudarFase } = require('./wms-crossdock.service');
const { mascararCamposDemo } = require('../utils/demo-apresentacao');

const STATUS = ['RECEBIDA', 'EM_CONFERENCIA', 'CONFERIDA', 'EM_SEPARACAO', 'EXPEDIDA', 'PARCIAL'];
const MODOS = ['BLOCADO_SKU', 'POR_NF'];

/** Entrada de crossdock não importa nota sem dono e sem embarcador já informados. Saída não entra nesta trava. */
function bloqueioImportacaoEntrada(tpFluxo, cdDono, cdEmbarcador) {
  if (String(tpFluxo || 'ENTRADA').toUpperCase() === 'SAIDA') return null;
  const faltaDono = cdDono == null || !Number.isFinite(Number(cdDono));
  const faltaEmb = cdEmbarcador == null || !Number.isFinite(Number(cdEmbarcador));
  if (!faltaDono && !faltaEmb) return null;
  if (faltaDono && faltaEmb) {
    return 'Informe o embarcador e o dono do estoque antes de importar as notas desta entrada.';
  }
  if (faltaDono) return 'Informe o dono do estoque antes de importar as notas desta entrada.';
  return 'Informe o embarcador antes de importar as notas desta entrada.';
}

async function gravarEmbarcadorInformado(tenantId, cdLote, cdEmbarcador) {
  const cd = Number(cdEmbarcador);
  const lote = Number(cdLote);
  if (!tenantId || !Number.isFinite(lote) || !Number.isFinite(cd)) {
    throw new ErroCrossdock(400, 'Embarcador inválido.');
  }
  const e = await pool.query(
    `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
      WHERE "CDCADASTRO" = $1::numeric AND "TENANT_ID" = $2 AND COALESCE("FGEMBARCADOR", 'N') = 'S'`,
    [cd, tenantId]
  );
  if (!e.rows[0]) {
    throw new ErroCrossdock(400, 'Embarcador não encontrado com essa marca no Cadastro Geral.');
  }
  await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE"
        SET "CD_EMBARCADOR" = $3::numeric,
            "DH_MAINTENANCE" = CURRENT_TIMESTAMP
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
    [lote, tenantId, cd]
  );
}

function modoPodeTrocar(modoAtual, modoNovo, qtdNotas) {
  const atual = String(modoAtual || 'POR_NF').trim().toUpperCase();
  const novo = String(modoNovo || atual).trim().toUpperCase();
  if (!MODOS.includes(novo)) {
    return { ok: false, motivo: 'Modo inválido. Use Blocada por SKU ou Separada por NF.' };
  }
  if (atual === novo) return { ok: true, modo: novo };
  if (Number(qtdNotas) > 0) {
    return {
      ok: false,
      motivo: 'Esta carreta já tem notas. Uma carga fica Blocada por SKU ou Separada por NF, sem misturar.',
    };
  }
  return { ok: true, modo: novo };
}

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function texto(v, max) {
  const s = String(v == null ? '' : v).trim();
  return s ? s.slice(0, max) : null;
}

function dataOuNull(v) {
  if (v == null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { err: true };
  return d;
}

function num(v) {
  const n = Number(String(v == null ? '' : v).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

async function loteAberto(db, tenantId, cdLote) {
  const r = await db.query(
    `SELECT * FROM "WMS_CROSSDOCK_LOTE"
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "FGACTIVE" = 'S'`,
    [cdLote, tenantId]
  );
  if (!r.rows[0]) throw new ErroCrossdock(404, 'Carga não encontrada.');
  return r.rows[0];
}

async function obter(tenantId, cdLote) {
  const lote = await loteAberto(pool, tenantId, cdLote);
  let embarcadorNome = null;
  if (lote.CD_EMBARCADOR != null) {
    const e = await pool.query(
      `SELECT "RZSOCIAL" FROM "CADASTROGERAL"
        WHERE "CDCADASTRO" = $1::numeric AND "TENANT_ID" = $2`,
      [lote.CD_EMBARCADOR, tenantId]
    );
    embarcadorNome = e.rows[0] ? e.rows[0].RZSOCIAL : null;
  }
  const notas = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_CROSSDOCK_LOTE_NFE"
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "DH_DESVINCULO" IS NULL`,
    [cdLote, tenantId]
  );
  let equipe = [];
  try {
    equipe = await listarEquipe(tenantId, cdLote);
  } catch (err) {
    if (!schemaMissing(err)) throw err;
  }
  return Object.assign({}, lote, {
    EMBARCADOR_NOME: embarcadorNome,
    QTD_NOTAS: Number(notas.rows[0] && notas.rows[0].n) || 0,
    EQUIPE: equipe,
  });
}

async function salvarDados(tenantId, sg, cdLote, body) {
  const b = body || {};
  const lote = await loteAberto(pool, tenantId, cdLote);
  const status = String(b.statusCarga || lote.STATUS_CARGA || 'RECEBIDA').trim().toUpperCase();
  if (!STATUS.includes(status)) throw new ErroCrossdock(400, 'Status da carga inválido.');
  const qtdNotas = await pool.query(
    `SELECT COUNT(*)::int AS n FROM "WMS_CROSSDOCK_LOTE_NFE"
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "DH_DESVINCULO" IS NULL`,
    [cdLote, tenantId]
  );
  const troca = modoPodeTrocar(lote.MODO_RECEBIMENTO, b.modoRecebimento || lote.MODO_RECEBIMENTO, qtdNotas.rows[0].n);
  if (!troca.ok) throw new ErroCrossdock(400, troca.motivo);
  const modo = troca.modo;
  const prev = dataOuNull(b.dtPrevisaoSaida);
  const cheg = dataOuNull(b.dtChegada);
  const fluxoSaida = String(lote.TP_FLUXO || 'ENTRADA').toUpperCase() === 'SAIDA';
  const inicio = dataOuNull(fluxoSaida ? b.dhInicioCarregamento : b.dhInicioDescarga);
  const fim = dataOuNull(fluxoSaida ? b.dhFimCarregamento : b.dhFimDescarga);
  const nomeOp = fluxoSaida ? 'carregamento' : 'descarga';
  if (prev && prev.err) throw new ErroCrossdock(400, 'Previsão de saída inválida.');
  if (cheg && cheg.err) throw new ErroCrossdock(400, 'Data de chegada inválida.');
  if (inicio && inicio.err) throw new ErroCrossdock(400, 'Início do ' + nomeOp + ' inválido.');
  if (fim && fim.err) throw new ErroCrossdock(400, 'Fim do ' + nomeOp + ' inválido.');
  if (inicio && fim && fim < inicio) throw new ErroCrossdock(400, 'O fim do ' + nomeOp + ' fica depois do início.');
  const saida = dataOuNull(b.dhSaida);
  if (saida && saida.err) throw new ErroCrossdock(400, 'Data de saída inválida.');
  if (cheg && saida && saida < cheg) throw new ErroCrossdock(400, 'A saída fica depois da chegada.');
  let tipo = b.tpAcondicionamento == null || b.tpAcondicionamento === ''
    ? null
    : String(b.tpAcondicionamento).trim().toUpperCase();
  if (tipo === 'ESTIVADA') tipo = 'BATIDA';
  if (tipo && tipo !== 'BATIDA' && tipo !== 'PALETIZADA') {
    throw new ErroCrossdock(400, 'Informe se a carga veio batida/estivada ou paletizada.');
  }
  let cdEmb = b.cdEmbarcador === '' || b.cdEmbarcador == null ? null : Number(b.cdEmbarcador);
  if (cdEmb != null && !Number.isFinite(cdEmb)) throw new ErroCrossdock(400, 'Embarcador inválido.');
  if (cdEmb != null) {
    const e = await pool.query(
      `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
        WHERE "CDCADASTRO" = $1::numeric AND "TENANT_ID" = $2 AND COALESCE("FGEMBARCADOR", 'N') = 'S'`,
      [cdEmb, tenantId]
    );
    if (!e.rows[0]) throw new ErroCrossdock(400, 'Embarcador não encontrado com essa marca no Cadastro Geral.');
  }
  const r = await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE"
        SET "PLACA" = $3,
            "MOTORISTA" = $4,
            "DT_CHEGADA" = $5::timestamptz,
            "NR_NOTA_TRANSPORTE" = $6,
            "CD_EMBARCADOR" = $7::numeric,
            "DT_PREVISAO_SAIDA" = COALESCE($8::timestamptz, "DT_PREVISAO_SAIDA"),
            "DH_JANELA_EXPEDICAO" = COALESCE($8::timestamptz, "DH_JANELA_EXPEDICAO"),
            "STATUS_CARGA" = $9,
            "MODO_RECEBIMENTO" = $10,
            "NOME" = COALESCE($11, "NOME"),
            "DH_INICIO_DESCARGA" = CASE WHEN $17 = 'SAIDA' THEN "DH_INICIO_DESCARGA" ELSE $13::timestamptz END,
            "DH_FIM_DESCARGA" = CASE WHEN $17 = 'SAIDA' THEN "DH_FIM_DESCARGA" ELSE $14::timestamptz END,
            "TP_ACONDICIONAMENTO" = $15,
            "DH_INICIO_CARREGAMENTO" = CASE WHEN $17 = 'SAIDA' THEN $13::timestamptz ELSE "DH_INICIO_CARREGAMENTO" END,
            "DH_FIM_CARREGAMENTO" = CASE WHEN $17 = 'SAIDA' THEN $14::timestamptz ELSE "DH_FIM_CARREGAMENTO" END,
            "DH_SAIDA" = $16::timestamptz,
            "DH_MAINTENANCE" = CURRENT_TIMESTAMP,
            "SG_USER" = $12
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2
      RETURNING *`,
    [
      cdLote,
      tenantId,
      texto(b.placa, 10),
      texto(b.motorista, 120),
      cheg,
      texto(b.nrNotaTransporte, 44),
      cdEmb,
      prev,
      status,
      modo,
      texto(b.nome, 120),
      sg,
      inicio,
      fim,
      tipo,
      saida,
      fluxoSaida ? 'SAIDA' : 'ENTRADA',
    ]
  );
  return r.rows[0];
}

async function painel(tenantId, cdLote) {
  await loteAberto(pool, tenantId, cdLote);
  const r = await pool.query(
    `SELECT
        COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL)::int AS importadas,
        COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL AND n."FG_FISICA" = 'S')::int AS fisicas,
        COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL AND n."ST_CROSS" IN ('ENTROU', 'SAIU'))::int AS entraram,
        COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL AND n."ST_CROSS" = 'SAIU')::int AS sairam,
        COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL AND n."ST_CROSS" = 'ENTROU')::int AS faltam,
        COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL AND UPPER(TRIM(COALESCE(e."ST_RECEBIMENTO", ''))) = 'ENCERRADA')::int AS encerradas
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       LEFT JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2`,
    [cdLote, tenantId]
  );
  const t = r.rows[0] || {};
  const importadas = Number(t.importadas) || 0;
  const fisicas = Number(t.fisicas) || 0;
  let naCarreta = 0;
  let prontas = 0;
  let naVan = 0;
  try {
    const s = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE ${SQL_SITUACAO_NOTA} = 'NA_CARRETA')::int AS na_carreta,
              COUNT(*) FILTER (WHERE ${SQL_SITUACAO_NOTA} = 'PRONTA')::int AS prontas,
              COUNT(*) FILTER (WHERE ${SQL_SITUACAO_NOTA} = 'NA_VAN')::int AS na_van
         FROM "WMS_CROSSDOCK_LOTE_NFE" n
        WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2 AND n."DH_DESVINCULO" IS NULL`,
      [cdLote, tenantId]
    );
    naCarreta = Number(s.rows[0] && s.rows[0].na_carreta) || 0;
    prontas = Number(s.rows[0] && s.rows[0].prontas) || 0;
    naVan = Number(s.rows[0] && s.rows[0].na_van) || 0;
  } catch (e) {
    if (!schemaMissing(e)) throw e;
  }
  return {
    importadas,
    fisicas,
    faltantesFisicas: importadas - fisicas,
    entraram: Number(t.entraram) || 0,
    sairam: Number(t.sairam) || 0,
    faltam: Number(t.faltam) || 0,
    encerradas: Number(t.encerradas) || 0,
    naCarreta,
    prontas,
    naVan,
  };
}

async function listarNotas(tenantId, cdLote, query) {
  await loteAberto(pool, tenantId, cdLote);
  const page = Math.max(1, parseInt(query && query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query && query.pageSize, 10) || 50));
  const faltam = String(query && query.faltam || '') === '1';
  const where = [`n."CD_LOTE" = $1::integer`, `n."TENANT_ID" = $2`, `n."DH_DESVINCULO" IS NULL`];
  if (faltam) where.push(`n."ST_CROSS" = 'ENTROU'`);
  const params = [cdLote, tenantId, pageSize, (page - 1) * pageSize];
  const sqlNotas = (comCidade) =>
    `SELECT n."CD_NFE", n."ST_CROSS", n."FG_FISICA", n."DH_SAIDA", n."TP_ENTRADA",
            e."ST_RECEBIMENTO",
            trim(e."CHAVE_NFE"::text) AS "CHAVE_NFE", e."NUMERO_NF", e."SERIE",
            e."XNOME_DEST", e."CNPJ_DEST",
            ${comCidade
    ? `COALESCE(NULLIF(trim(e."XMUN_DEST"), ''), cid."NMCIDADE") AS "XMUN_DEST",
            COALESCE(NULLIF(trim(e."UF_DEST"), ''), cid.uf) AS "UF_DEST",`
    : `cid."NMCIDADE" AS "XMUN_DEST", cid.uf AS "UF_DEST",`}
            COALESCE((
              SELECT SUM(COALESCE(NULLIF(ln.elem->>'vProd', ''), '0')::numeric)
                FROM jsonb_array_elements(COALESCE(e."LINHAS_JSON", '[]'::jsonb)) ln(elem)
            ), 0) AS valor,
            rom."CD_ROMANEIO", rom."NOME_DEST",
            ${SQL_SITUACAO_NOTA} AS "SITUACAO"
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
       LEFT JOIN "WMS_CROSSDOCK_ROMANEIO_NFE" rn
         ON rn."CD_NFE" = n."CD_NFE" AND rn."TENANT_ID" = n."TENANT_ID"
       LEFT JOIN "WMS_CROSSDOCK_ROMANEIO" rom
         ON rom."CD_ROMANEIO" = rn."CD_ROMANEIO" AND rom."CD_LOTE" = n."CD_LOTE"
       LEFT JOIN LATERAL (
         SELECT c."NMCIDADE", trim(c."ESTADO") AS uf
           FROM "CADASTROGERAL" cg
           JOIN "CIDADE" c ON c."CDCIDADE" = cg."CDCIDADE"
          WHERE cg."TENANT_ID" = e."TENANT_ID"
            AND regexp_replace(coalesce(cg."CGCCPF", ''), '\\D', '', 'g')
              = regexp_replace(coalesce(e."CNPJ_DEST", ''), '\\D', '', 'g')
          ORDER BY cg."CDCADASTRO"
          LIMIT 1
       ) cid ON true
      WHERE ${where.join(' AND ')}
      ORDER BY e."NUMERO_NF", n."CD_NFE"
      LIMIT $3 OFFSET $4`;
  let r;
  try {
    r = await pool.query(sqlNotas(true), params);
  } catch (e) {
    if (!schemaMissing(e)) throw e;
    r = await pool.query(sqlNotas(false), params);
  }
  const tot = await painel(tenantId, cdLote);
  const notas = (r.rows || []).map((row) => mascararCamposDemo(tenantId, row, ['XNOME_DEST', 'NOME_DEST']));
  return { page, pageSize, total: faltam ? tot.faltam : tot.importadas, notas, totais: tot };
}

async function refletirConferenciaSaida(tenantId, cdLote) {
  await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE" l
        SET "STATUS_CARGA" = CASE
              WHEN tot.n > 0 AND tot.n = tot.fisicas THEN 'CONFERIDA'
              WHEN tot.fisicas > 0 THEN 'EM_CONFERENCIA'
              ELSE 'RECEBIDA'
            END,
            "DH_MAINTENANCE" = CURRENT_TIMESTAMP
       FROM (
         SELECT COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL)::int AS n,
                COUNT(*) FILTER (WHERE n."DH_DESVINCULO" IS NULL AND n."FG_FISICA" = 'S')::int AS fisicas
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
          WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2
       ) tot
      WHERE l."CD_LOTE" = $1::integer
        AND l."TENANT_ID" = $2
        AND l."TP_FLUXO" = 'SAIDA'
        AND l."STATUS_CARGA" IN ('RECEBIDA', 'EM_CONFERENCIA', 'CONFERIDA')`,
    [cdLote, tenantId]
  );
}

async function marcarFisica(tenantId, cdLote, cdNfe, ligada) {
  await loteAberto(pool, tenantId, cdLote);
  const r = await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
        SET "FG_FISICA" = $4,
            "ST_CROSS" = CASE
              WHEN "ST_CROSS" = 'SAIU' THEN 'SAIU'
              WHEN $4 = 'S' THEN 'ENTROU'
              ELSE 'PENDENTE'
            END
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "CD_NFE" = $3::integer
        AND "DH_DESVINCULO" IS NULL
      RETURNING "CD_NFE", "ST_CROSS", "FG_FISICA"`,
    [cdLote, tenantId, cdNfe, ligada ? 'S' : 'N']
  );
  if (!r.rows[0]) throw new ErroCrossdock(404, 'Nota não está nesta carga.');
  await refletirConferenciaSaida(tenantId, cdLote);
  return r.rows[0];
}

async function marcarTodasFisicas(tenantId, cdLote) {
  await loteAberto(pool, tenantId, cdLote);
  const r = await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
        SET "FG_FISICA" = 'S',
            "ST_CROSS" = CASE WHEN "ST_CROSS" = 'SAIU' THEN 'SAIU' ELSE 'ENTROU' END
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "DH_DESVINCULO" IS NULL
        AND "ST_CROSS" <> 'SAIU'`,
    [cdLote, tenantId]
  );
  await refletirConferenciaSaida(tenantId, cdLote);
  return { marcadas: r.rowCount || 0 };
}

async function listagemSku(tenantId, cdLote) {
  const lote = await loteAberto(pool, tenantId, cdLote);
  if (String(lote.MODO_RECEBIMENTO || 'POR_NF') !== 'BLOCADO_SKU') {
    return { pulada: true, modo: lote.MODO_RECEBIMENTO || 'POR_NF', itens: [] };
  }
  const r = await pool.query(
    `SELECT COALESCE(NULLIF(TRIM(ln.elem->>'cProd'), ''), '(sem código)') AS "CPROD",
            MAX(ln.elem->>'xProd') AS "XPROD",
            MAX(ln.elem->>'uCom') AS "UCOM",
            SUM(COALESCE(NULLIF(ln.elem->>'qCom', ''), '0')::numeric) AS "QTD_TOTAL",
            COALESCE(MAX(c."QTD_CONFERIDA"), 0) AS "QTD_CONFERIDA"
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e."LINHAS_JSON", '[]'::jsonb)) ln(elem)
       LEFT JOIN "WMS_CROSSDOCK_CONF_SKU" c
         ON c."CD_LOTE" = n."CD_LOTE" AND c."CPROD" = COALESCE(NULLIF(TRIM(ln.elem->>'cProd'), ''), '(sem código)')
      WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2 AND n."DH_DESVINCULO" IS NULL
      GROUP BY 1
      ORDER BY 1`,
    [cdLote, tenantId]
  );
  const itens = r.rows.map((row) => {
    const total = num(row.QTD_TOTAL);
    const conf = num(row.QTD_CONFERIDA);
    return {
      cProd: row.CPROD,
      xProd: row.XPROD || '',
      unidade: row.UCOM || '',
      qtdTotal: total,
      qtdConferida: conf,
      diferenca: total - conf,
    };
  });
  const bate = itens.length > 0 && itens.every((i) => Math.abs(i.diferenca) < 1e-6);
  return {
    pulada: false,
    modo: 'BLOCADO_SKU',
    bate,
    itens: itens.map((item) => mascararCamposDemo(tenantId, item, ['xProd', 'cProd'])),
  };
}

async function gravarConferenciaSku(tenantId, cdLote, linhas) {
  const lote = await loteAberto(pool, tenantId, cdLote);
  if (String(lote.MODO_RECEBIMENTO || 'POR_NF') !== 'BLOCADO_SKU') {
    throw new ErroCrossdock(400, 'Esta carga veio separada por NF. A conferência geral por SKU não se aplica.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const linha of linhas || []) {
      const cprod = texto(linha.cProd, 60);
      if (!cprod) continue;
      await client.query(
        `INSERT INTO "WMS_CROSSDOCK_CONF_SKU" ("CD_LOTE", "TENANT_ID", "CPROD", "QTD_CONFERIDA")
         VALUES ($1::integer, $2, $3, $4::numeric)
         ON CONFLICT ("CD_LOTE", "CPROD") DO UPDATE SET "QTD_CONFERIDA" = EXCLUDED."QTD_CONFERIDA"`,
        [cdLote, tenantId, cprod, num(linha.qtdConferida)]
      );
    }
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE" SET "STATUS_CARGA" = 'EM_CONFERENCIA', "DH_MAINTENANCE" = CURRENT_TIMESTAMP
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "STATUS_CARGA" = 'RECEBIDA'`,
      [cdLote, tenantId]
    );
    await client.query('COMMIT');
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
  return listagemSku(tenantId, cdLote);
}

async function liberarSeparacao(tenantId, cdLote) {
  const lista = await listagemSku(tenantId, cdLote);
  if (!lista.pulada && !lista.bate) {
    throw new ErroCrossdock(400, 'A conferência geral não bate. A separação não foi liberada.');
  }
  const r = await pool.query(
    `UPDATE "WMS_CROSSDOCK_LOTE"
        SET "STATUS_CARGA" = 'EM_SEPARACAO', "DH_MAINTENANCE" = CURRENT_TIMESTAMP
      WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2
      RETURNING "CD_LOTE", "STATUS_CARGA", "MODO_RECEBIMENTO"`,
    [cdLote, tenantId]
  );
  return r.rows[0];
}

async function nomeDoDestino(tenantId, cnpj, nomeXml) {
  const doc = String(cnpj || '').replace(/\D/g, '');
  if (!doc) return { cd: null, nome: nomeXml || 'Sem destinatário' };
  const r = await pool.query(
    `SELECT "CDCADASTRO", "RZSOCIAL" FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1 AND regexp_replace(COALESCE("CGCCPF", ''), '\\D', '', 'g') = $2
      ORDER BY "CDCADASTRO" LIMIT 1`,
    [tenantId, doc]
  );
  if (!r.rows[0]) return { cd: null, nome: nomeXml || doc };
  return { cd: r.rows[0].CDCADASTRO, nome: r.rows[0].RZSOCIAL || nomeXml || doc };
}

async function gerarRomaneios(tenantId, sg, cdLote) {
  await loteAberto(pool, tenantId, cdLote);
  const notas = await pool.query(
    `SELECT e."CD_NFE", e."CNPJ_DEST", e."XNOME_DEST"
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_NFE_ENTRADA" e ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2 AND n."DH_DESVINCULO" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "WMS_CROSSDOCK_ROMANEIO_NFE" rn
           WHERE rn."TENANT_ID" = n."TENANT_ID" AND rn."CD_NFE" = n."CD_NFE"
        )`,
    [cdLote, tenantId]
  );
  const grupos = new Map();
  for (const nota of notas.rows) {
    const chave = String(nota.CNPJ_DEST || '').replace(/\D/g, '') || ('SEM|' + nota.CD_NFE);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(nota);
  }
  let criados = 0;
  for (const [, lista] of grupos) {
    const primeiro = lista[0];
    const dest = await nomeDoDestino(tenantId, primeiro.CNPJ_DEST, primeiro.XNOME_DEST);
    const rom = await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_ROMANEIO"
         ("TENANT_ID", "CD_LOTE", "CNPJ_DEST", "CD_CADASTRO", "NOME_DEST", "ORIGEM", "SG_USER")
       VALUES ($1, $2::integer, $3, $4::numeric, $5, 'AUTO', $6)
       RETURNING "CD_ROMANEIO"`,
      [tenantId, cdLote, texto(primeiro.CNPJ_DEST, 14), dest.cd, texto(dest.nome, 255), sg]
    );
    for (const nota of lista) {
      await pool.query(
        `INSERT INTO "WMS_CROSSDOCK_ROMANEIO_NFE" ("CD_ROMANEIO", "CD_NFE", "TENANT_ID")
         VALUES ($1::integer, $2::integer, $3)
         ON CONFLICT ("TENANT_ID", "CD_NFE") DO NOTHING`,
        [rom.rows[0].CD_ROMANEIO, nota.CD_NFE, tenantId]
      );
    }
    criados += 1;
  }
  return { criados };
}

async function criarRomaneioManual(tenantId, sg, cdLote, body) {
  await loteAberto(pool, tenantId, cdLote);
  const b = body || {};
  const prev = dataOuNull(b.dtPrevisaoSaida);
  if (prev && prev.err) throw new ErroCrossdock(400, 'Previsão de saída inválida.');
  const r = await pool.query(
    `INSERT INTO "WMS_CROSSDOCK_ROMANEIO"
       ("TENANT_ID", "CD_LOTE", "CNPJ_DEST", "NOME_DEST", "DT_PREVISAO_SAIDA", "ORIGEM", "SG_USER")
     VALUES ($1, $2::integer, $3, $4, $5::timestamptz, 'MANUAL', $6)
     RETURNING *`,
    [tenantId, cdLote, texto(b.cnpjDest, 14), texto(b.nomeDest, 255) || 'Romaneio manual', prev, sg]
  );
  return r.rows[0];
}

async function vincularNotasRomaneio(tenantId, cdRomaneio, cdNfes) {
  const rom = await pool.query(
    `SELECT * FROM "WMS_CROSSDOCK_ROMANEIO" WHERE "CD_ROMANEIO" = $1::integer AND "TENANT_ID" = $2`,
    [cdRomaneio, tenantId]
  );
  if (!rom.rows[0]) throw new ErroCrossdock(404, 'Romaneio não encontrado.');
  let ligados = 0;
  for (const id of cdNfes || []) {
    const cd = parseInt(id, 10);
    if (!Number.isFinite(cd)) continue;
    const naCarga = await pool.query(
      `SELECT 1 FROM "WMS_CROSSDOCK_LOTE_NFE"
        WHERE "CD_LOTE" = $1::integer AND "CD_NFE" = $2::integer AND "TENANT_ID" = $3
          AND "DH_DESVINCULO" IS NULL`,
      [rom.rows[0].CD_LOTE, cd, tenantId]
    );
    if (!naCarga.rows[0]) continue;
    const ins = await pool.query(
      `INSERT INTO "WMS_CROSSDOCK_ROMANEIO_NFE" ("CD_ROMANEIO", "CD_NFE", "TENANT_ID")
       VALUES ($1::integer, $2::integer, $3)
       ON CONFLICT ("TENANT_ID", "CD_NFE") DO NOTHING`,
      [cdRomaneio, cd, tenantId]
    );
    ligados += ins.rowCount || 0;
  }
  return { ligados };
}

async function listarRomaneios(tenantId, cdLote) {
  await loteAberto(pool, tenantId, cdLote);
  const r = await pool.query(
    `SELECT r."CD_ROMANEIO", r."NOME_DEST", r."CNPJ_DEST", r."ORIGEM", r."DT_PREVISAO_SAIDA",
            COUNT(n."CD_NFE")::int AS notas
       FROM "WMS_CROSSDOCK_ROMANEIO" r
       LEFT JOIN "WMS_CROSSDOCK_ROMANEIO_NFE" n
         ON n."CD_ROMANEIO" = r."CD_ROMANEIO" AND n."TENANT_ID" = r."TENANT_ID"
      WHERE r."CD_LOTE" = $1::integer AND r."TENANT_ID" = $2
      GROUP BY r."CD_ROMANEIO"
      ORDER BY r."CD_ROMANEIO"`,
    [cdLote, tenantId]
  );
  return (r.rows || []).map((row) => mascararCamposDemo(tenantId, row, ['NOME_DEST']));
}

async function detalheRomaneio(tenantId, cdRomaneio) {
  const rom = await pool.query(
    `SELECT r.*, l."CODIGO" AS codigo_carga, l."PLACA", l."MOTORISTA", l."DT_PREVISAO_SAIDA" AS previsao_carga,
            cg."RZSOCIAL" AS embarcador
       FROM "WMS_CROSSDOCK_ROMANEIO" r
       JOIN "WMS_CROSSDOCK_LOTE" l ON l."CD_LOTE" = r."CD_LOTE" AND l."TENANT_ID" = r."TENANT_ID"
       LEFT JOIN "CADASTROGERAL" cg
         ON cg."CDCADASTRO" = l."CD_EMBARCADOR" AND cg."TENANT_ID" = l."TENANT_ID"
      WHERE r."CD_ROMANEIO" = $1::integer AND r."TENANT_ID" = $2`,
    [cdRomaneio, tenantId]
  );
  if (!rom.rows[0]) throw new ErroCrossdock(404, 'Romaneio não encontrado.');
  const notas = await pool.query(
    `SELECT e."CD_NFE", e."NUMERO_NF", e."SERIE", trim(e."CHAVE_NFE"::text) AS "CHAVE_NFE",
            COALESCE((
              SELECT SUM(COALESCE(NULLIF(ln.elem->>'qCom', ''), '0')::numeric)
                FROM jsonb_array_elements(COALESCE(e."LINHAS_JSON", '[]'::jsonb)) ln(elem)
            ), 0) AS qtd,
            COALESCE((
              SELECT SUM(COALESCE(NULLIF(ln.elem->>'vProd', ''), '0')::numeric)
                FROM jsonb_array_elements(COALESCE(e."LINHAS_JSON", '[]'::jsonb)) ln(elem)
            ), 0) AS valor
       FROM "WMS_CROSSDOCK_ROMANEIO_NFE" n
       JOIN "WMS_NFE_ENTRADA" e ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_ROMANEIO" = $1::integer AND n."TENANT_ID" = $2
      ORDER BY e."NUMERO_NF"`,
    [cdRomaneio, tenantId]
  );
  const itens = await pool.query(
    `SELECT COALESCE(NULLIF(TRIM(ln.elem->>'cProd'), ''), '(sem código)') AS "CPROD",
            MAX(ln.elem->>'xProd') AS "XPROD",
            MAX(ln.elem->>'uCom') AS "UCOM",
            SUM(COALESCE(NULLIF(ln.elem->>'qCom', ''), '0')::numeric) AS "QTD"
       FROM "WMS_CROSSDOCK_ROMANEIO_NFE" n
       JOIN "WMS_NFE_ENTRADA" e ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
       CROSS JOIN LATERAL jsonb_array_elements(COALESCE(e."LINHAS_JSON", '[]'::jsonb)) ln(elem)
      WHERE n."CD_ROMANEIO" = $1::integer AND n."TENANT_ID" = $2
      GROUP BY 1
      ORDER BY 1`,
    [cdRomaneio, tenantId]
  );
  const qtd = notas.rows.reduce((s, n) => s + num(n.qtd), 0);
  const valor = notas.rows.reduce((s, n) => s + num(n.valor), 0);
  return {
    romaneio: mascararCamposDemo(tenantId, rom.rows[0], ['NOME_DEST', 'embarcador']),
    notas: notas.rows,
    itens: (itens.rows || []).map((row) => mascararCamposDemo(tenantId, row, ['XPROD', 'CPROD'])),
    totais: { qtd, valor, notas: notas.rows.length },
  };
}

async function separar(tenantId, cdRomaneio, body) {
  const det = await detalheRomaneio(tenantId, cdRomaneio);
  const lote = await loteAberto(pool, tenantId, det.romaneio.CD_LOTE);
  if (String(lote.MODO_RECEBIMENTO || 'POR_NF') !== 'BLOCADO_SKU') {
    throw new ErroCrossdock(400, 'Carga separada por NF não reparte quantidade. Identifique a nota e deixe no pulmão.');
  }
  if (String(lote.STATUS_CARGA) !== 'EM_SEPARACAO' && String(lote.STATUS_CARGA) !== 'PARCIAL') {
    throw new ErroCrossdock(400, 'Libere a separação depois que a conferência geral bater.');
  }
  const cprod = texto(body && body.cProd, 60);
  const qtd = num(body && body.qtd);
  if (!cprod || qtd < 0) throw new ErroCrossdock(400, 'Informe o produto e a quantidade.');
  const geral = await listagemSku(tenantId, lote.CD_LOTE);
  const item = (geral.itens || []).find((i) => i.cProd === cprod);
  if (!item) throw new ErroCrossdock(400, 'Este produto não está na carga.');
  const ja = await pool.query(
    `SELECT COALESCE(SUM(s."QTD"), 0)::numeric AS q
       FROM "WMS_CROSSDOCK_SEPARACAO" s
       JOIN "WMS_CROSSDOCK_ROMANEIO" r ON r."CD_ROMANEIO" = s."CD_ROMANEIO"
      WHERE r."CD_LOTE" = $1::integer AND r."TENANT_ID" = $2 AND s."CPROD" = $3
        AND s."CD_ROMANEIO" <> $4::integer`,
    [lote.CD_LOTE, tenantId, cprod, cdRomaneio]
  );
  const usado = num(ja.rows[0] && ja.rows[0].q);
  if (usado + qtd - item.qtdTotal > 1e-6) {
    throw new ErroCrossdock(400, 'A quantidade passa o total deste produto na carga.');
  }
  await pool.query(
    `INSERT INTO "WMS_CROSSDOCK_SEPARACAO" ("CD_ROMANEIO", "TENANT_ID", "CPROD", "QTD")
     VALUES ($1::integer, $2, $3, $4::numeric)
     ON CONFLICT ("CD_ROMANEIO", "CPROD") DO UPDATE SET "QTD" = EXCLUDED."QTD"`,
    [cdRomaneio, tenantId, cprod, qtd]
  );
  return { cProd: cprod, qtd, restante: item.qtdTotal - usado - qtd };
}

async function buscarEmbarcadores(tenantId, q) {
  const termo = '%' + String(q || '').trim() + '%';
  const r = await pool.query(
    `SELECT "CDCADASTRO", "RZSOCIAL", "CGCCPF"
       FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1 AND COALESCE("FGEMBARCADOR", 'N') = 'S' AND COALESCE("FGACTIVE", 'A') = 'A'
        AND ($2 = '%%' OR "RZSOCIAL" ILIKE $2 OR "CGCCPF" ILIKE $2)
      ORDER BY "RZSOCIAL"
      LIMIT 200`,
    [tenantId, termo]
  );
  return r.rows;
}

async function listarOperadores(tenantId) {
  const r = await pool.query(
    `SELECT "CDCADASTRO", "RZSOCIAL"
       FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1 AND COALESCE("FGOPERADOR", 'N') = 'S' AND COALESCE("FGACTIVE", 'A') = 'A'
      ORDER BY "RZSOCIAL"
      LIMIT 200`,
    [tenantId]
  );
  return r.rows;
}

function minutosNaCarreta(inclusao, inicio, fim) {
  if (!fim) return null;
  const fimMs = new Date(fim).getTime();
  if (!Number.isFinite(fimMs)) return null;
  const incMs = inclusao ? new Date(inclusao).getTime() : NaN;
  const iniMs = inicio ? new Date(inicio).getTime() : NaN;
  let comeco = Number.isFinite(iniMs) ? iniMs : null;
  if (Number.isFinite(incMs) && (comeco == null || incMs > comeco)) comeco = incMs;
  if (comeco == null || fimMs < comeco) return 0;
  return Math.round((fimMs - comeco) / 60000);
}

function tempoDaPessoa(row) {
  const saida = String(row.TP_FLUXO || '').toUpperCase() === 'SAIDA';
  return minutosNaCarreta(
    row.DH_INCLUSAO,
    saida ? row.DH_INICIO_CARREGAMENTO : row.DH_INICIO_DESCARGA,
    saida ? row.DH_FIM_CARREGAMENTO : row.DH_FIM_DESCARGA
  );
}

async function listarEquipe(tenantId, cdLote) {
  const r = await pool.query(
    `SELECT e."CDCADASTRO", c."RZSOCIAL", e."DH_INCLUSAO", l."TP_FLUXO",
            l."DH_INICIO_DESCARGA", l."DH_FIM_DESCARGA",
            l."DH_INICIO_CARREGAMENTO", l."DH_FIM_CARREGAMENTO"
       FROM "WMS_CROSSDOCK_LOTE_EQUIPE" e
       JOIN "CADASTROGERAL" c
         ON c."CDCADASTRO" = e."CDCADASTRO" AND c."TENANT_ID" = e."TENANT_ID"
       JOIN "WMS_CROSSDOCK_LOTE" l
         ON l."CD_LOTE" = e."CD_LOTE" AND l."TENANT_ID" = e."TENANT_ID"
      WHERE e."CD_LOTE" = $1::integer AND e."TENANT_ID" = $2
      ORDER BY c."RZSOCIAL"`,
    [cdLote, tenantId]
  );
  return r.rows.map((row) => ({
    CDCADASTRO: row.CDCADASTRO,
    RZSOCIAL: row.RZSOCIAL,
    DH_INCLUSAO: row.DH_INCLUSAO,
    MINUTOS: tempoDaPessoa(row),
  }));
}

async function incluirEquipe(tenantId, cdLote, cdCadastro) {
  await loteAberto(pool, tenantId, cdLote);
  const cd = Number(cdCadastro);
  if (!Number.isFinite(cd)) throw new ErroCrossdock(400, 'Operador inválido.');
  const op = await pool.query(
    `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
      WHERE "CDCADASTRO" = $1::numeric AND "TENANT_ID" = $2
        AND COALESCE("FGOPERADOR", 'N') = 'S' AND COALESCE("FGACTIVE", 'A') = 'A'`,
    [cd, tenantId]
  );
  if (!op.rows[0]) throw new ErroCrossdock(400, 'Operador não encontrado. A marca Operador fica no Cadastro Geral.');
  await pool.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE_EQUIPE" ("CD_LOTE", "CDCADASTRO", "TENANT_ID")
     VALUES ($1::integer, $2::numeric, $3)
     ON CONFLICT ("CD_LOTE", "CDCADASTRO") DO NOTHING`,
    [cdLote, cd, tenantId]
  );
  return { equipe: await listarEquipe(tenantId, cdLote) };
}

async function retirarEquipe(tenantId, cdLote, cdCadastro) {
  await loteAberto(pool, tenantId, cdLote);
  await pool.query(
    `DELETE FROM "WMS_CROSSDOCK_LOTE_EQUIPE"
      WHERE "CD_LOTE" = $1::integer AND "CDCADASTRO" = $2::numeric AND "TENANT_ID" = $3`,
    [cdLote, cdCadastro, tenantId]
  );
  return { equipe: await listarEquipe(tenantId, cdLote) };
}

async function marcarEmbarcador(tenantId, cdCadastro, marcar) {
  const r = await pool.query(
    `UPDATE "CADASTROGERAL" SET "FGEMBARCADOR" = $3
      WHERE "CDCADASTRO" = $1::numeric AND "TENANT_ID" = $2
      RETURNING "CDCADASTRO", "RZSOCIAL", "FGEMBARCADOR"`,
    [cdCadastro, tenantId, marcar ? 'S' : 'N']
  );
  if (!r.rows[0]) throw new ErroCrossdock(404, 'Cadastro não encontrado.');
  return r.rows[0];
}

async function vincularRomaneiosSaida(tenantId, cdCarga, ids) {
  const carga = await pool.query(
    `SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" WHERE "CD_CARGA" = $1::integer AND "TENANT_ID" = $2`,
    [cdCarga, tenantId]
  );
  if (!carga.rows[0]) throw new ErroCrossdock(404, 'Carga programada não encontrada.');
  let ligados = 0;
  for (const id of ids || []) {
    const cd = parseInt(id, 10);
    if (!Number.isFinite(cd)) continue;
    const rom = await pool.query(
      `SELECT "CD_ROMANEIO" FROM "WMS_CROSSDOCK_ROMANEIO" WHERE "CD_ROMANEIO" = $1::integer AND "TENANT_ID" = $2`,
      [cd, tenantId]
    );
    if (!rom.rows[0]) continue;
    const ins = await pool.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA_ROMANEIO" ("CD_CARGA", "CD_ROMANEIO", "TENANT_ID")
       VALUES ($1::integer, $2::integer, $3)
       ON CONFLICT ("CD_CARGA", "CD_ROMANEIO") DO NOTHING`,
      [cdCarga, cd, tenantId]
    );
    ligados += ins.rowCount || 0;
  }
  return { ligados };
}

async function listarRomaneiosSaida(tenantId, cdCarga) {
  try {
    const r = await pool.query(
      `SELECT r."CD_ROMANEIO", r."NOME_DEST", r."CNPJ_DEST", l."CODIGO" AS codigo_carga, cg."RZSOCIAL" AS embarcador
         FROM "WMS_CARGA_PROGRAMADA_ROMANEIO" j
         JOIN "WMS_CROSSDOCK_ROMANEIO" r ON r."CD_ROMANEIO" = j."CD_ROMANEIO" AND r."TENANT_ID" = j."TENANT_ID"
         JOIN "WMS_CROSSDOCK_LOTE" l ON l."CD_LOTE" = r."CD_LOTE" AND l."TENANT_ID" = r."TENANT_ID"
         LEFT JOIN "CADASTROGERAL" cg ON cg."CDCADASTRO" = l."CD_EMBARCADOR" AND cg."TENANT_ID" = l."TENANT_ID"
        WHERE j."CD_CARGA" = $1::integer AND j."TENANT_ID" = $2
        ORDER BY r."CD_ROMANEIO"`,
      [cdCarga, tenantId]
    );
    return (r.rows || []).map((row) => mascararCamposDemo(tenantId, row, ['NOME_DEST', 'embarcador']));
  } catch (e) {
    if (schemaMissing(e)) return [];
    throw e;
  }
}

async function marcarSaidaPorCargaProgramada(tenantId, cdCarga) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE_NFE" n
          SET "ST_CROSS" = 'SAIU', "DH_SAIDA" = CURRENT_TIMESTAMP
         FROM "WMS_CROSSDOCK_ROMANEIO_NFE" rn
         JOIN "WMS_CROSSDOCK_ROMANEIO" r ON r."CD_ROMANEIO" = rn."CD_ROMANEIO"
         JOIN "WMS_CARGA_PROGRAMADA_ROMANEIO" j ON j."CD_ROMANEIO" = r."CD_ROMANEIO" AND j."TENANT_ID" = r."TENANT_ID"
        WHERE j."CD_CARGA" = $1::integer AND j."TENANT_ID" = $2
          AND n."CD_NFE" = rn."CD_NFE" AND n."CD_LOTE" = r."CD_LOTE" AND n."TENANT_ID" = r."TENANT_ID"
          AND n."DH_DESVINCULO" IS NULL AND n."ST_CROSS" <> 'SAIU'`,
      [cdCarga, tenantId]
    );
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE" l
          SET "STATUS_CARGA" = sub.status, "DH_MAINTENANCE" = CURRENT_TIMESTAMP
         FROM (
           SELECT n."CD_LOTE",
                  CASE
                    WHEN COUNT(*) FILTER (WHERE n."ST_CROSS" <> 'SAIU') = 0 THEN 'EXPEDIDA'
                    WHEN COUNT(*) FILTER (WHERE n."ST_CROSS" = 'SAIU') > 0 THEN 'PARCIAL'
                    ELSE l2."STATUS_CARGA"
                  END AS status
             FROM "WMS_CROSSDOCK_LOTE_NFE" n
             JOIN "WMS_CROSSDOCK_LOTE" l2 ON l2."CD_LOTE" = n."CD_LOTE"
            WHERE n."DH_DESVINCULO" IS NULL AND n."TENANT_ID" = $2
              AND n."CD_LOTE" IN (
                SELECT r."CD_LOTE" FROM "WMS_CARGA_PROGRAMADA_ROMANEIO" j
                  JOIN "WMS_CROSSDOCK_ROMANEIO" r ON r."CD_ROMANEIO" = j."CD_ROMANEIO"
                 WHERE j."CD_CARGA" = $1::integer AND j."TENANT_ID" = $2
              )
            GROUP BY n."CD_LOTE", l2."STATUS_CARGA"
         ) sub
        WHERE l."CD_LOTE" = sub."CD_LOTE" AND l."TENANT_ID" = $2`,
      [cdCarga, tenantId]
    );
    await client.query('COMMIT');
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    if (schemaMissing(e)) return;
    throw e;
  } finally {
    client.release();
  }
}

async function desfazerSaidaPorCargaProgramada(tenantId, cdCarga) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE_NFE" n
          SET "ST_CROSS" = CASE WHEN n."FG_FISICA" = 'S' THEN 'ENTROU' ELSE 'PENDENTE' END,
              "DH_SAIDA" = NULL
         FROM "WMS_CROSSDOCK_ROMANEIO_NFE" rn
         JOIN "WMS_CROSSDOCK_ROMANEIO" r ON r."CD_ROMANEIO" = rn."CD_ROMANEIO"
         JOIN "WMS_CARGA_PROGRAMADA_ROMANEIO" j
           ON j."CD_ROMANEIO" = r."CD_ROMANEIO" AND j."TENANT_ID" = r."TENANT_ID"
        WHERE j."CD_CARGA" = $1::integer AND j."TENANT_ID" = $2
          AND n."CD_NFE" = rn."CD_NFE" AND n."CD_LOTE" = r."CD_LOTE" AND n."TENANT_ID" = r."TENANT_ID"
          AND n."DH_DESVINCULO" IS NULL AND n."ST_CROSS" = 'SAIU'`,
      [cdCarga, tenantId]
    );
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE" l
          SET "STATUS_CARGA" = sub.status, "DH_MAINTENANCE" = CURRENT_TIMESTAMP
         FROM (
           SELECT n."CD_LOTE",
                  CASE
                    WHEN COUNT(*) FILTER (WHERE n."ST_CROSS" = 'SAIU') = 0 THEN
                      CASE WHEN l2."STATUS_CARGA" IN ('EXPEDIDA', 'PARCIAL') THEN 'EM_SEPARACAO' ELSE l2."STATUS_CARGA" END
                    WHEN COUNT(*) FILTER (WHERE n."ST_CROSS" <> 'SAIU') = 0 THEN 'EXPEDIDA'
                    ELSE 'PARCIAL'
                  END AS status
             FROM "WMS_CROSSDOCK_LOTE_NFE" n
             JOIN "WMS_CROSSDOCK_LOTE" l2 ON l2."CD_LOTE" = n."CD_LOTE"
            WHERE n."DH_DESVINCULO" IS NULL AND n."TENANT_ID" = $2
              AND n."CD_LOTE" IN (
                SELECT r."CD_LOTE" FROM "WMS_CARGA_PROGRAMADA_ROMANEIO" j
                  JOIN "WMS_CROSSDOCK_ROMANEIO" r ON r."CD_ROMANEIO" = j."CD_ROMANEIO"
                 WHERE j."CD_CARGA" = $1::integer AND j."TENANT_ID" = $2
              )
            GROUP BY n."CD_LOTE", l2."STATUS_CARGA"
         ) sub
        WHERE l."CD_LOTE" = sub."CD_LOTE" AND l."TENANT_ID" = $2`,
      [cdCarga, tenantId]
    );
    await client.query('COMMIT');
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    if (schemaMissing(e)) return;
    throw e;
  } finally {
    client.release();
  }
}

function exigirNotasRetorno(resolvido) {
  const faltId = resolvido.faltId || [];
  const faltChave = resolvido.faltChave || [];
  if (faltId.length || faltChave.length) {
    const partes = [];
    if (faltId.length) partes.push('CD_NFE não encontrado(s): ' + faltId.join(', '));
    if (faltChave.length) partes.push('Chave não encontrada(s): ' + faltChave.join(', '));
    throw new ErroCrossdock(400, partes.join(' '));
  }
  const cdNfes = resolvido.cdNfes || [];
  if (!cdNfes.length) {
    throw new ErroCrossdock(400, 'Informe ao menos uma NF-e que voltou da rua (código interno ou chave de 44 dígitos).');
  }
  return cdNfes;
}

async function darEntradaRetorno(tenantId, sg, cdLoteDestino, rawList) {
  if (!Number.isFinite(cdLoteDestino)) throw new ErroCrossdock(400, 'Lote inválido.');
  const cdNfes = exigirNotasRetorno(await resolverCdNfesParaVinculo(tenantId, rawList)).sort((a, b) => a - b);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lote = await client.query(
      `SELECT "CD_LOTE", "CODIGO", "FASE"
         FROM "WMS_CROSSDOCK_LOTE"
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2 AND "FGACTIVE" = 'S'
        FOR UPDATE`,
      [cdLoteDestino, tenantId]
    );
    if (!lote.rows[0]) throw new ErroCrossdock(404, 'Lote não encontrado.');
    const fase = String(lote.rows[0].FASE || '').toUpperCase();
    if (fase === 'ENCERRADO' || fase === 'EMBARCADO') {
      throw new ErroCrossdock(409, 'Esta carreta não recebe volta da rua. Abra um lote ainda em recebimento.');
    }
    const pasta = await lerPasta(client, tenantId, cdLoteDestino);
    const anda = await notasAindaNoGalpao(client, tenantId, cdLoteDestino);
    if (pasta === 'F' || (anda && anda.q > 0 && anda.noGalpao === 0)) {
      throw new ErroCrossdock(409, 'Esta carreta está fechada. A volta da rua entra numa carreta aberta.');
    }
    const entradas = [];
    for (const cdNfe of cdNfes) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('wms-crossdock-nfe'), hashtext($1::text))`, [
        String(tenantId) + ':' + String(cdNfe),
      ]);
      const ocupacao = await client.query(
        `SELECT n."CD_LOTE", n."ST_CROSS", n."DH_SAIDA", l."CODIGO"
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
           JOIN "WMS_CROSSDOCK_LOTE" l
             ON l."CD_LOTE" = n."CD_LOTE" AND l."TENANT_ID" = n."TENANT_ID"
          WHERE n."TENANT_ID" = $1
            AND n."CD_NFE" = $2::integer
            AND n."DH_DESVINCULO" IS NULL
            AND COALESCE(n."FG_OCUPA", 'S') = 'S'
            AND l."FGACTIVE" = 'S'
          FOR UPDATE OF n`,
        [tenantId, cdNfe]
      );
      if (!ocupacao.rows.length) {
        throw new ErroCrossdock(409, 'NF-e ' + cdNfe + ' não está numa carga que saiu.');
      }
      if (ocupacao.rows.length > 1) {
        throw new ErroCrossdock(409, 'NF-e ' + cdNfe + ' está ocupando mais de uma carga. A entrada de retorno não segue.');
      }
      const atual = ocupacao.rows[0];
      if (String(atual.ST_CROSS || '').toUpperCase() !== 'SAIU') {
        throw new ErroCrossdock(409, 'NF-e ' + cdNfe + ' ainda não saiu para a rua.');
      }
      if (parseInt(atual.CD_LOTE, 10) === cdLoteDestino) {
        throw new ErroCrossdock(
          409,
          'NF-e ' + cdNfe + ' saiu nesta mesma carreta. A volta entra em outra carga. A saída não é reaberta.'
        );
      }
      const soltou = await client.query(
        `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
            SET "FG_OCUPA" = 'N'
          WHERE "CD_LOTE" = $1::integer
            AND "TENANT_ID" = $2
            AND "CD_NFE" = $3::integer
            AND "ST_CROSS" = 'SAIU'
            AND "DH_DESVINCULO" IS NULL
            AND "DH_SAIDA" IS NOT NULL`,
        [atual.CD_LOTE, tenantId, cdNfe]
      );
      if (!soltou.rowCount) {
        throw new ErroCrossdock(409, 'NF-e ' + cdNfe + ' não tem saída registrada para receber entrada de novo.');
      }
      await client.query(
        `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE"
           ("CD_LOTE", "CD_NFE", "TENANT_ID", "SG_USER", "FG_OCUPA", "ST_CROSS", "FG_FISICA", "TP_ENTRADA")
         VALUES ($1::integer, $2::integer, $3, $4::text, 'S', 'ENTROU', 'S', 'RETORNO')`,
        [cdLoteDestino, cdNfe, tenantId, sg]
      );
      entradas.push({
        CD_NFE: cdNfe,
        loteSaida: atual.CODIGO,
        dhSaidaPreservada: true,
      });
    }
    await client.query('COMMIT');
    return { cdLote: cdLoteDestino, codigo: lote.rows[0].CODIGO, entradas: entradas.length, notas: entradas };
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    if (e instanceof ErroCrossdock) throw e;
    if (e && e.code === '42703') {
      throw new ErroCrossdock(
        503,
        'Falta a coluna de retorno. Execute backend/scripts/adicionar_wms_crossdock_retorno_postgres.sql.'
      );
    }
    throw e;
  } finally {
    client.release();
  }
}

function linhasConferencia(json) {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object') return [];
  if (typeof json !== 'string' || !json.trim()) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

/** Uma saída por linha da conferência. A mesma chave não grava de novo. Não reabre o encerramento da entrada. */
async function lancarSaidaEstoque(client, tenantId, sg, cdLote) {
  const notas = await client.query(
    `SELECT n."CD_NFE", e."CD_DONO", e."CONFERENCIA_JSON",
            COALESCE(n."DH_SAIDA", l."DH_SAIDA", CURRENT_TIMESTAMP) AS dh_saida
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_CROSSDOCK_LOTE" l
         ON l."CD_LOTE" = n."CD_LOTE" AND l."TENANT_ID" = n."TENANT_ID"
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2
        AND n."DH_DESVINCULO" IS NULL
        AND n."ST_CROSS" = 'SAIU'
        AND UPPER(TRIM(COALESCE(e."ST_RECEBIMENTO", ''))) = 'ENCERRADA'
        AND e."CD_DONO" IS NOT NULL`,
    [cdLote, tenantId]
  );
  const usuario = sg != null ? String(sg).slice(0, 64) : null;
  let inseridos = 0;
  for (const nota of notas.rows) {
    const linhas = linhasConferencia(nota.CONFERENCIA_JSON);
    for (let i = 0; i < linhas.length; i += 1) {
      const elem = linhas[i] || {};
      const cdProd = parseInt(String(elem.cdProduto || ''), 10);
      const qtd = Number(String(elem.qtdConvertida == null ? '' : elem.qtdConvertida).trim() || '0');
      if (!Number.isFinite(cdProd) || !(qtd > 0)) continue;
      const nItem = String(elem.nItem || i + 1).replace(/[^\w.-]/g, '').slice(0, 20) || String(i + 1);
      const key = `CDK_SAIDA|L${cdLote}|N${nota.CD_NFE}|O${i + 1}|I${nItem}|P${cdProd}`.slice(0, 128);
      const ins = await client.query(
        `INSERT INTO "WMS_MOVIMENTO_ESTOQUE"
          ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO", "IDEMPOTENCY_KEY", "SG_USER", "DH_REGISTRO")
         VALUES ($1, $2::integer, $3::integer, $4::numeric, 'CROSSDOCK_SAIDA', $5, $6, $7)
         ON CONFLICT ("TENANT_ID", "IDEMPOTENCY_KEY") DO NOTHING`,
        [tenantId, nota.CD_DONO, cdProd, Number((-Math.abs(qtd)).toFixed(6)), key, usuario, nota.dh_saida]
      );
      inseridos += ins.rowCount || 0;
    }
  }
  return inseridos;
}

async function baixarSaida(tenantId, sg, cdLote) {
  const lote = await loteAberto(pool, tenantId, cdLote);
  if (String(lote.TP_FLUXO || 'ENTRADA').toUpperCase() !== 'SAIDA') {
    throw new ErroCrossdock(400, 'Baixar a saída vale para a carga de saída. O saldo já entrou na entrada.');
  }
  const notas = await pool.query(
    `SELECT n."CD_NFE", n."FG_FISICA", n."ST_CROSS", e."NUMERO_NF"
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
      WHERE n."CD_LOTE" = $1::integer AND n."TENANT_ID" = $2 AND n."DH_DESVINCULO" IS NULL
      ORDER BY e."NUMERO_NF", n."CD_NFE"`,
    [cdLote, tenantId]
  );
  if (!notas.rows.length) throw new ErroCrossdock(400, 'Esta saída não tem nota para baixar.');
  const semConferencia = notas.rows.filter(
    (nota) => String(nota.FG_FISICA || 'N').trim().toUpperCase() !== 'S' && String(nota.ST_CROSS || '').toUpperCase() !== 'SAIU'
  );
  if (semConferencia.length) {
    const nums = semConferencia.map((nota) => nota.NUMERO_NF || nota.CD_NFE).join(', ');
    throw new ErroCrossdock(400, 'Confira as notas no carregamento antes de baixar: ' + nums + '.');
  }
  const client = await pool.connect();
  let baixadas = 0;
  let saidasEstoque = 0;
  try {
    await client.query('BEGIN');
    const upd = await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE_NFE"
          SET "ST_CROSS" = 'SAIU', "DH_SAIDA" = COALESCE("DH_SAIDA", CURRENT_TIMESTAMP)
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2
          AND "DH_DESVINCULO" IS NULL
          AND COALESCE("ST_CROSS", '') <> 'SAIU'`,
      [cdLote, tenantId]
    );
    baixadas = upd.rowCount || 0;
    await client.query(
      `UPDATE "WMS_CROSSDOCK_LOTE"
          SET "STATUS_CARGA" = 'EXPEDIDA', "DH_MAINTENANCE" = CURRENT_TIMESTAMP, "SG_USER" = $3
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
      [cdLote, tenantId, sg]
    );
    saidasEstoque = await lancarSaidaEstoque(client, tenantId, sg, cdLote);
    await client.query('COMMIT');
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
  if (String(lote.FASE || '').toUpperCase() !== 'ENCERRADO') {
    try {
      await mudarFase(tenantId, sg, cdLote, { fase: 'ENCERRADO' });
    } catch (eFase) {
      if (!(eFase && eFase.status === 409)) throw eFase;
    }
  }
  return {
    baixadas,
    notas: notas.rows.length,
    jaBaixadas: notas.rows.length - baixadas,
    saidasEstoque,
  };
}

async function sincronizarSaidaEstoqueCrossdock(tenantId, sg) {
  const lotes = await pool.query(
    `SELECT "CD_LOTE"
       FROM "WMS_CROSSDOCK_LOTE"
      WHERE "TENANT_ID" = $1 AND "FGACTIVE" = 'S' AND "TP_FLUXO" = 'SAIDA'`,
    [tenantId]
  );
  let inseridos = 0;
  for (const lote of lotes.rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      inseridos += await lancarSaidaEstoque(client, tenantId, sg, lote.CD_LOTE);
      await client.query('COMMIT');
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
      throw e;
    } finally {
      client.release();
    }
  }
  return inseridos;
}

async function etiquetaDaNf(tenantId, cdNfe) {
  const r = await pool.query(
    `SELECT l."CD_LOTE", l."CODIGO", l."PLACA", e."NUMERO_NF", e."SERIE", e."XNOME_DEST",
            rom."CD_ROMANEIO", rom."NOME_DEST",
            (SELECT COUNT(*)::int FROM "WMS_CROSSDOCK_LOTE_NFE" x
              WHERE x."CD_LOTE" = l."CD_LOTE" AND x."DH_DESVINCULO" IS NULL) AS qtd_notas
       FROM "WMS_CROSSDOCK_LOTE_NFE" n
       JOIN "WMS_CROSSDOCK_LOTE" l ON l."CD_LOTE" = n."CD_LOTE" AND l."TENANT_ID" = n."TENANT_ID" AND l."FGACTIVE" = 'S'
       JOIN "WMS_NFE_ENTRADA" e ON e."CD_NFE" = n."CD_NFE" AND e."TENANT_ID" = n."TENANT_ID"
       LEFT JOIN "WMS_CROSSDOCK_ROMANEIO_NFE" rn ON rn."CD_NFE" = n."CD_NFE" AND rn."TENANT_ID" = n."TENANT_ID"
       LEFT JOIN "WMS_CROSSDOCK_ROMANEIO" rom ON rom."CD_ROMANEIO" = rn."CD_ROMANEIO" AND rom."CD_LOTE" = l."CD_LOTE"
      WHERE n."CD_NFE" = $1::integer AND n."TENANT_ID" = $2 AND n."DH_DESVINCULO" IS NULL
        AND l."FASE" <> 'ENCERRADO'
      ORDER BY CASE WHEN COALESCE(n."FG_OCUPA", 'S') = 'S' THEN 0 ELSE 1 END, n."DH_VINCULO" DESC
      LIMIT 1`,
    [cdNfe, tenantId]
  );
  if (!r.rows[0]) return null;
  return r.rows[0];
}

module.exports = {
  MODOS,
  bloqueioImportacaoEntrada,
  gravarEmbarcadorInformado,
  modoPodeTrocar,
  schemaMissing,
  obter,
  salvarDados,
  painel,
  listarNotas,
  marcarFisica,
  marcarTodasFisicas,
  listagemSku,
  gravarConferenciaSku,
  liberarSeparacao,
  gerarRomaneios,
  criarRomaneioManual,
  vincularNotasRomaneio,
  listarRomaneios,
  detalheRomaneio,
  separar,
  sincronizarSaidaEstoqueCrossdock,
  buscarEmbarcadores,
  listarOperadores,
  minutosNaCarreta,
  incluirEquipe,
  retirarEquipe,
  marcarEmbarcador,
  vincularRomaneiosSaida,
  listarRomaneiosSaida,
  marcarSaidaPorCargaProgramada,
  desfazerSaidaPorCargaProgramada,
  darEntradaRetorno,
  baixarSaida,
  etiquetaDaNf,
};
