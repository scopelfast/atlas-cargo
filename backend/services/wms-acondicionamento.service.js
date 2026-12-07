'use strict';

/**
 * Pendências de acondicionamento e sugestão de posição.
 * Não grava saldo e não altera a NF. A etiqueta do palete nasce na confirmação.
 * A quantidade já acondicionada sai de WMS_MOVIMENTO_ENDERECO
 * (é lá que fica REF_CD_NFE). WMS_OCUPACAO_ENDERECO não tem essa coluna:
 * ela junta o mesmo produto/lote no endereço, sem saber de qual NF veio.
 * A identidade da linha é CD_NFE + nItem, gravada na chave idempotente.
 */

const { pool } = require('../config/db');

const TOL = 1e-6;

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function texto(v, max) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  return s.slice(0, max);
}

function inteiro(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function loteChave(lote) {
  const s = texto(lote, 60);
  return s || 'UNICO';
}

/** CD_NFE + nItem + endereço + lote. Repetir a mesma chave não soma de novo. */
function montarChaveAcondicionamento(cdNfe, nItem, cdEndereco, lote) {
  return (
    String(cdNfe) +
    '_' +
    String(nItem) +
    '_' +
    String(cdEndereco) +
    '_' +
    loteChave(lote)
  );
}

function mapPendente(row) {
  const lote = row.lote != null && String(row.lote).trim() !== '' ? String(row.lote).trim() : null;
  const qtdTotal = num(row.qtd_total);
  const qtdFeita = num(row.qtd_feita);
  const pendente = Number((qtdTotal - qtdFeita).toFixed(6));
  return {
    CD_NFE: Number(row.cd_nfe),
    CHAVE_NFE: String(row.chave_nfe || '').trim(),
    NUMERO_NF: row.numero_nf || '',
    SERIE: row.serie || '',
    CD_DONO: Number(row.cd_dono),
    nItem: String(row.nitem),
    cdProduto: Number(row.cd_produto),
    codigoProduto: row.codigo || '',
    descricao: row.descricao || row.codigo || '',
    lote,
    loteExibicao: lote || 'UNICO',
    validade: row.validade || '',
    qtdTotal,
    qtdAcondicionada: qtdFeita,
    qtdPendente: pendente,
    dtEntradaArmazem: row.dh_encerramento || null,
    conferente: row.conferente || '',
  };
}

async function listarPendentes(tenantId, filtros) {
  const f = filtros || {};
  const cdDono = inteiro(f.cdDono);
  const cdNfe = inteiro(f.cdNfe);
  const params = [tenantId];
  let donoSql = '';
  let nfeSql = '';
  if (cdDono != null) {
    params.push(cdDono);
    donoSql = ` AND e."CD_DONO" = $${params.length}::integer`;
  }
  if (cdNfe != null) {
    params.push(cdNfe);
    nfeSql = ` AND e."CD_NFE" = $${params.length}::integer`;
  }
  const sql = `
    WITH itens AS (
      SELECT
        e."CD_NFE" AS cd_nfe,
        e."CHAVE_NFE" AS chave_nfe,
        e."NUMERO_NF" AS numero_nf,
        e."SERIE" AS serie,
        e."CD_DONO" AS cd_dono,
        e."DH_ENCERRAMENTO" AS dh_encerramento,
        e."NM_CONFERENTE" AS conferente,
        elem->>'nItem' AS nitem,
        CASE
          WHEN (elem->>'cdProduto') ~ '^[0-9]+$' THEN (elem->>'cdProduto')::integer
          ELSE NULL
        END AS cd_produto,
        NULLIF(TRIM(elem->>'codigoProduto'), '') AS codigo,
        NULLIF(TRIM(elem->>'lote'), '') AS lote,
        NULLIF(TRIM(elem->>'validade'), '') AS validade,
        CASE
          WHEN COALESCE(elem->>'qtdConvertida', '') ~ '^[0-9]+(\\.[0-9]+)?$'
            THEN (elem->>'qtdConvertida')::numeric
          WHEN COALESCE(elem->>'qtdRecebida', '') ~ '^[0-9]+(\\.[0-9]+)?$'
            THEN (elem->>'qtdRecebida')::numeric
          ELSE 0
        END AS qtd_total,
        (
          SELECT NULLIF(TRIM(l->>'xProd'), '')
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(COALESCE(e."LINHAS_JSON", '[]'::jsonb)) = 'array'
                  THEN COALESCE(e."LINHAS_JSON", '[]'::jsonb)
                ELSE '[]'::jsonb
              END
            ) l
           WHERE l->>'nItem' = elem->>'nItem'
           LIMIT 1
        ) AS xprod
      FROM "WMS_NFE_ENTRADA" e
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(COALESCE(e."CONFERENCIA_JSON", '[]'::jsonb)) = 'array'
            THEN COALESCE(e."CONFERENCIA_JSON", '[]'::jsonb)
          ELSE '[]'::jsonb
        END
      ) elem
      WHERE e."TENANT_ID" = $1
        AND UPPER(TRIM(COALESCE(e."ST_RECEBIMENTO", ''))) = 'ENCERRADA'
        ${donoSql}
        ${nfeSql}
    ),
    aloc AS (
      SELECT
        m."REF_CD_NFE" AS cd_nfe,
        m."CD_PRODUTO" AS cd_produto,
        COALESCE(m."LOTE", '') AS lote,
        split_part(m."IDEMPOTENCY_KEY", '_', 2) AS nitem,
        SUM(
          CASE
            WHEN m."TP_MOVIMENTO" = 'ALOCACAO' THEN m."QTD"
            WHEN m."TP_MOVIMENTO" = 'RETIRADA' THEN -m."QTD"
            ELSE 0
          END
        ) AS qtd
      FROM "WMS_MOVIMENTO_ENDERECO" m
      WHERE m."TENANT_ID" = $1
        AND m."REF_CD_NFE" IS NOT NULL
        AND m."TP_MOVIMENTO" IN ('ALOCACAO', 'RETIRADA')
        AND split_part(m."IDEMPOTENCY_KEY", '_', 1) = m."REF_CD_NFE"::text
      GROUP BY m."REF_CD_NFE", m."CD_PRODUTO", COALESCE(m."LOTE", ''), split_part(m."IDEMPOTENCY_KEY", '_', 2)
    )
    SELECT
      i.cd_nfe, i.chave_nfe, i.numero_nf, i.serie, i.cd_dono,
      i.dh_encerramento, i.conferente, i.nitem, i.cd_produto,
      COALESCE(i.codigo, p."CODIGO") AS codigo,
      COALESCE(p."NOME", i.xprod, i.codigo, '') AS descricao,
      i.lote, i.validade, i.qtd_total,
      COALESCE(a.qtd, 0) AS qtd_feita
    FROM itens i
    JOIN "WMS_PRODUTO_DONO" p
      ON p."CD_PRODUTO" = i.cd_produto AND p."TENANT_ID" = $1 AND p."CD_DONO" = i.cd_dono
    LEFT JOIN aloc a
      ON a.cd_nfe = i.cd_nfe
     AND a.cd_produto = i.cd_produto
     AND a.lote = COALESCE(i.lote, '')
     AND a.nitem = i.nitem
    WHERE i.cd_produto IS NOT NULL
      AND i.nitem IS NOT NULL
      AND TRIM(i.nitem) <> ''
      AND i.qtd_total - COALESCE(a.qtd, 0) > ${TOL}
    ORDER BY i.dh_encerramento DESC NULLS LAST, i.cd_nfe, i.nitem
    LIMIT 2000
  `;
  const r = await pool.query(sql, params);
  return { ok: (r.rows || []).map(mapPendente) };
}

async function sugerirPosicao(tenantId, filtros) {
  const f = filtros || {};
  const cdDono = inteiro(f.cdDono);
  const cdProduto = inteiro(f.cdProduto);
  const qtd = num(f.qtd);
  const lote = texto(f.lote, 60);
  const setor = texto(f.setor, 40);
  const rua = texto(f.rua, 40);
  const modulo = texto(f.modulo, 40);
  const nivel = texto(f.nivel, 20);
  if (cdDono == null || cdProduto == null) {
    return { err: 'Informe dono e produto.', status: 400 };
  }
  if (!(qtd > 0)) return { err: 'Informe a quantidade.', status: 400 };
  const prod = await pool.query(
    `SELECT "CD_PRODUTO" FROM "WMS_PRODUTO_DONO"
      WHERE "TENANT_ID" = $1 AND "CD_PRODUTO" = $2::integer AND "CD_DONO" = $3::integer`,
    [tenantId, cdProduto, cdDono]
  );
  if (!prod.rows.length) {
    return { err: 'Produto não encontrado neste dono.', status: 404 };
  }
  const posicao = texto(f.posicao, 20);
  const tipo = texto(f.tipo, 20).toUpperCase();
  const ocupacao = texto(f.ocupacao, 20).toLowerCase() || 'para';
  const donoOcupacao = inteiro(f.donoOcupacao);
  const verOcupadas = ocupacao === 'ocupadas' || ocupacao === 'outro' || ocupacao === 'todas';
  const filtrado = !!(setor || rua || modulo || nivel || posicao || tipo || donoOcupacao != null || ocupacao !== 'para');
  const limite = filtrado ? 500 : 5;
  const params = [tenantId, cdProduto, cdDono, qtd, lote];
  let localSql = '';
  if (setor) {
    params.push(setor);
    localSql += ` AND LOWER(TRIM(COALESCE(e."SETOR", ''))) = LOWER($${params.length})`;
  }
  if (rua) {
    params.push(rua);
    localSql += ` AND LOWER(TRIM(COALESCE(e."RUA", ''))) = LOWER($${params.length})`;
  }
  if (modulo) {
    params.push(modulo);
    localSql += ` AND LOWER(TRIM(COALESCE(e."MODULO", ''))) = LOWER($${params.length})`;
  }
  if (nivel) {
    params.push(nivel);
    localSql += ` AND LOWER(TRIM(COALESCE(e."NIVEL", ''))) = LOWER($${params.length})`;
  }
  if (posicao) {
    params.push(posicao);
    localSql += ` AND LOWER(TRIM(COALESCE(e."POSICAO", ''))) = LOWER($${params.length})`;
  }
  if (tipo === 'ARMAZENAGEM' || tipo === 'PULMAO' || tipo === 'PICKING') {
    params.push(tipo);
    localSql += ` AND e."TP_ENDERECO" = $${params.length}`;
  }
  if (donoOcupacao != null) {
    params.push(donoOcupacao);
    localSql += ` AND EXISTS (
      SELECT 1 FROM "WMS_OCUPACAO_ENDERECO" od
       WHERE od."TENANT_ID" = $1
         AND od."CD_ENDERECO" = e."CD_ENDERECO"
         AND od."CD_DONO" = $${params.length}::integer
         AND od."QTD" > 0
    )`;
  }
  if (ocupacao === 'livres') {
    localSql += ` AND COALESCE(oc.qtd, 0) <= 0`;
  } else if (ocupacao === 'ocupadas') {
    localSql += ` AND COALESCE(oc.qtd, 0) > 0`;
  } else if (ocupacao === 'mesmo') {
    localSql += ` AND same.tem IS NOT NULL`;
  } else if (ocupacao === 'outro') {
    localSql += ` AND outro.tem IS NOT NULL`;
  }
  const ordem = filtrado
    ? `LOWER(COALESCE(e."MODULO", '')), LOWER(COALESCE(e."NIVEL", '')), LOWER(COALESCE(e."POSICAO", '')), e."CODIGO"`
    : `mesmo_produto DESC, LOWER(COALESCE(e."RUA", '')), LOWER(COALESCE(e."MODULO", '')), cap_livre DESC NULLS FIRST, e."CODIGO"`;
  const fromWhere = `
       FROM "WMS_ENDERECO" e
       JOIN "WMS_DEPOSITO" d
         ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
       LEFT JOIN (
         SELECT "CD_ENDERECO", SUM("QTD") AS qtd
           FROM "WMS_OCUPACAO_ENDERECO"
          WHERE "TENANT_ID" = $1
          GROUP BY "CD_ENDERECO"
       ) oc ON oc."CD_ENDERECO" = e."CD_ENDERECO"
       LEFT JOIN (
         SELECT "CD_ENDERECO", 1 AS tem
           FROM "WMS_OCUPACAO_ENDERECO"
          WHERE "TENANT_ID" = $1
            AND "CD_PRODUTO" = $2::integer
            AND "CD_DONO" = $3::integer
            AND "QTD" > 0
          GROUP BY "CD_ENDERECO"
       ) same ON same."CD_ENDERECO" = e."CD_ENDERECO"
       LEFT JOIN (
         SELECT "CD_ENDERECO", 1 AS tem
           FROM "WMS_OCUPACAO_ENDERECO"
          WHERE "TENANT_ID" = $1
            AND "CD_PRODUTO" <> $2::integer
            AND "QTD" > 0
          GROUP BY "CD_ENDERECO"
       ) outro ON outro."CD_ENDERECO" = e."CD_ENDERECO"
       LEFT JOIN (
         SELECT o."CD_ENDERECO",
                string_agg(DISTINCT (COALESCE(NULLIF(TRIM(dn."CODIGO"), ''), '') || ' — ' || COALESCE(NULLIF(TRIM(dn."NOME"), ''), '')), ', ' ORDER BY (COALESCE(NULLIF(TRIM(dn."CODIGO"), ''), '') || ' — ' || COALESCE(NULLIF(TRIM(dn."NOME"), ''), ''))) AS donos
           FROM "WMS_OCUPACAO_ENDERECO" o
           JOIN "WMS_DONO_ESTOQUE" dn
             ON dn."CD_DONO" = o."CD_DONO" AND dn."TENANT_ID" = o."TENANT_ID"
          WHERE o."TENANT_ID" = $1
            AND o."QTD" > 0
          GROUP BY o."CD_ENDERECO"
       ) dn ON dn."CD_ENDERECO" = e."CD_ENDERECO"
      WHERE e."TENANT_ID" = $1
        AND COALESCE($4::numeric, 0) >= 0
        AND COALESCE($5, '') = COALESCE($5, '')
        AND e."FGACTIVE" = 'S'
        AND d."FGACTIVE" = 'S'
        AND e."TP_ENDERECO" IN ('ARMAZENAGEM', 'PULMAO', 'PICKING')
        AND (
          ${verOcupadas ? 'TRUE' : `COALESCE(NULLIF(TRIM(e."SITUACAO"), ''), 'LIVRE') IN ('LIVRE', 'OCUPADO')`}
        )
        AND (
          ${verOcupadas ? 'TRUE' : `(
          e."QTD_CAPACIDADE" IS NULL
          OR e."QTD_CAPACIDADE" - COALESCE(oc.qtd, 0) + ${TOL} >= $4::numeric
        )`}
        )
        AND (
          ${ocupacao === 'para' ? `NOT EXISTS (
          SELECT 1 FROM "WMS_OCUPACAO_ENDERECO" o2
           WHERE o2."TENANT_ID" = $1
             AND o2."CD_ENDERECO" = e."CD_ENDERECO"
             AND COALESCE(e."FG_MONOPRODUTO", 'S') <> 'N'
             AND o2."CD_PRODUTO" <> $2::integer
             AND o2."QTD" > 0
        )` : 'TRUE'}
        )
        AND (
          ${ocupacao === 'para' || ocupacao === 'livres' || ocupacao === 'mesmo' ? `NOT EXISTS (
          SELECT 1 FROM "WMS_OCUPACAO_ENDERECO" o3
           WHERE o3."TENANT_ID" = $1
             AND o3."CD_ENDERECO" = e."CD_ENDERECO"
             AND e."FG_MONOLOTE" = 'S'
             AND o3."CD_PRODUTO" = $2::integer
             AND o3."QTD" > 0
             AND COALESCE(o3."LOTE", '') <> $5
        )` : 'TRUE'}
        )`;
  const locais = await pool.query(
    `SELECT DISTINCT COALESCE(e."SETOR", '') AS setor,
            COALESCE(e."RUA", '') AS rua,
            COALESCE(e."MODULO", '') AS modulo,
            COALESCE(e."NIVEL", '') AS nivel,
            COALESCE(e."POSICAO", '') AS posicao
       FROM "WMS_ENDERECO" e
       JOIN "WMS_DEPOSITO" d
         ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
      WHERE e."TENANT_ID" = $1
        AND e."FGACTIVE" = 'S'
        AND d."FGACTIVE" = 'S'
        AND e."TP_ENDERECO" IN ('ARMAZENAGEM', 'PULMAO', 'PICKING')
      ORDER BY 1, 2, 3, 4, 5`,
    [tenantId]
  );
  const conta = await pool.query(`SELECT COUNT(*)::int AS n ${fromWhere} ${localSql}`, params);
  const r = await pool.query(
    `SELECT e."CD_ENDERECO", e."CODIGO", e."SETOR", e."RUA", e."MODULO", e."NIVEL", e."POSICAO",
            e."TP_ENDERECO", e."SITUACAO", e."QTD_CAPACIDADE", e."CODIGO_BARRAS",
            COALESCE(oc.qtd, 0) AS qtd_ocupada,
            CASE
              WHEN e."QTD_CAPACIDADE" IS NULL THEN NULL
              ELSE e."QTD_CAPACIDADE" - COALESCE(oc.qtd, 0)
            END AS cap_livre,
            CASE WHEN same.tem IS NULL THEN 0 ELSE 1 END AS mesmo_produto,
            CASE WHEN outro.tem IS NULL THEN 0 ELSE 1 END AS outro_produto,
            COALESCE(dn.donos, '') AS donos
      ${fromWhere}
      ${localSql}
      ORDER BY ${ordem}
      LIMIT ${limite}`,
    params
  );
  const sugestoes = (r.rows || []).map(function (row) {
    return {
      CD_ENDERECO: Number(row.CD_ENDERECO),
      CODIGO: row.CODIGO,
      SETOR: row.SETOR || '',
      RUA: row.RUA || '',
      MODULO: row.MODULO || '',
      NIVEL: row.NIVEL || '',
      POSICAO: row.POSICAO || '',
      TP_ENDERECO: row.TP_ENDERECO || '',
      SITUACAO: row.SITUACAO || 'LIVRE',
      QTD_OCUPADA: num(row.qtd_ocupada),
      CAPACIDADE_LIVRE: row.cap_livre == null || row.cap_livre === '' ? null : num(row.cap_livre),
      MESMO_PRODUTO: Number(row.mesmo_produto) === 1,
      OUTRO_PRODUTO: Number(row.outro_produto) === 1,
      DONOS: row.donos || '',
      CODIGO_BARRAS: row.CODIGO_BARRAS || '',
    };
  });
  return {
    ok: {
      sugestoes,
      total: conta.rows[0] ? Number(conta.rows[0].n) : sugestoes.length,
      filtrado,
      locais: (locais.rows || []).map(function (row) {
        return {
          setor: row.setor || '',
          rua: row.rua || '',
          modulo: row.modulo || '',
          nivel: row.nivel || '',
          posicao: row.posicao || '',
        };
      }),
    },
  };
}

async function resolverEndereco(tenantId, codigoRaw) {
  const codigo = texto(codigoRaw, 40);
  if (!codigo) return { err: 'Informe a posição.', status: 400 };
  const r = await pool.query(
    `SELECT e."CD_ENDERECO", e."CODIGO", e."RUA", e."MODULO", e."NIVEL", e."POSICAO",
            e."SITUACAO", e."TP_ENDERECO", e."FGACTIVE", e."CODIGO_BARRAS"
       FROM "WMS_ENDERECO" e
      WHERE e."TENANT_ID" = $1
        AND e."FGACTIVE" = 'S'
        AND (
          LOWER(TRIM(e."CODIGO")) = LOWER($2)
          OR LOWER(TRIM(COALESCE(e."CODIGO_BARRAS", ''))) = LOWER($2)
        )
      LIMIT 5`,
    [tenantId, codigo]
  );
  if (!r.rows.length) return { err: 'Posição não encontrada.', status: 404 };
  if (r.rows.length > 1) return { err: 'Mais de uma posição com este código.', status: 409 };
  const row = r.rows[0];
  return {
    ok: {
      CD_ENDERECO: Number(row.CD_ENDERECO),
      CODIGO: row.CODIGO,
      RUA: row.RUA || '',
      MODULO: row.MODULO || '',
      NIVEL: row.NIVEL || '',
      POSICAO: row.POSICAO || '',
      SITUACAO: row.SITUACAO || 'LIVRE',
      TP_ENDERECO: row.TP_ENDERECO || '',
      CODIGO_BARRAS: row.CODIGO_BARRAS || '',
    },
  };
}

module.exports = {
  schemaMissing,
  montarChaveAcondicionamento,
  loteChave,
  listarPendentes,
  sugerirPosicao,
  resolverEndereco,
};
