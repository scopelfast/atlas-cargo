'use strict';

const { resolverProdutoEstoque } = require('./wms-resolver-codigo-estoque.service');
const { listarPosicaoEstoque } = require('./wms-relatorio-posicao-estoque.service');

function schemaMissing(err) {
  return err && (err.code === '42P01' || err.code === '42703');
}

function texto(v) {
  return v == null ? '' : String(v).trim();
}

/**
 * Lê o código de barras cadastrado no produto do dono.
 * Não grava conferência, picking, reserva nem movimento.
 * @returns {Promise<Array<object>>}
 */
async function buscarProdutosPorCodigoBarras(db, tenantId, cdDono, codigo) {
  const r = await db.query(
    `SELECT p."CD_PRODUTO", p."CODIGO", p."NOME", p."UNIDADE", p."CODIGO_BARRAS",
            COALESCE(p."FG_CONTROLA_LOTE", 'N') AS "FG_CONTROLA_LOTE",
            COALESCE(p."FG_CONTROLA_VALIDADE", 'N') AS "FG_CONTROLA_VALIDADE"
       FROM "WMS_PRODUTO_DONO" p
      WHERE p."TENANT_ID" = $1
        AND p."CD_DONO" = $2::integer
        AND COALESCE(p."FGACTIVE", 'S') = 'S'
        AND LENGTH(TRIM(COALESCE(p."CODIGO_BARRAS", ''))) > 0
        AND LOWER(TRIM(p."CODIGO_BARRAS")) = LOWER(TRIM($3::text))`,
    [tenantId, cdDono, codigo]
  );
  return r.rows || [];
}

async function listarCodigosOperacionais(db, tenantId, cdDono, cdProduto) {
  try {
    const r = await db.query(
      `SELECT TRIM(o."CODIGO_OPERACIONAL") AS "CODIGO_OPERACIONAL",
              TRIM(o."CODIGO_ESTOQUE") AS "CODIGO_ESTOQUE"
         FROM "WMS_PRODUTO_OPERACIONAL" o
        WHERE o."TENANT_ID" = $1
          AND o."CD_DONO" = $2::integer
          AND o."CD_PRODUTO" = $3::integer
          AND COALESCE(o."FGACTIVE", 'S') = 'S'`,
      [tenantId, cdDono, cdProduto]
    );
    return r.rows || [];
  } catch (e) {
    if (schemaMissing(e)) return [];
    throw e;
  }
}

function juntarCodigos(partes) {
  const out = [];
  const visto = new Set();
  for (const p of partes) {
    const s = texto(p);
    if (!s) continue;
    const k = s.toLowerCase();
    if (visto.has(k)) continue;
    visto.add(k);
    out.push(s);
  }
  return out;
}

/**
 * Disponível do SKU na posição já calculada (saldo da tela menos reserva).
 * Não grava. Se a posição não puder ser lida, devolve null.
 */
async function qtdDisponivelSku(tenantId, cdDono, cdProduto) {
  try {
    const pos = await listarPosicaoEstoque(tenantId, cdDono);
    const linhas = ((pos && pos.linhas) || []).filter(
      (r) => parseInt(r.CD_PRODUTO, 10) === cdProduto
    );
    if (!linhas.length) return 0;
    const v = Number(linhas[0].QTD_DISPONIVEL_SKU);
    return Number.isFinite(v) ? v : 0;
  } catch (e) {
    if (schemaMissing(e) || e.code === 'SCHEMA') return null;
    throw e;
  }
}

function montarRespostaProduto(row, origem, extras) {
  const codigoEstoque = texto(row.CODIGO || row.codigoEstoque);
  const codigoBarras = texto(row.CODIGO_BARRAS || row.codigoBarras);
  const operacional = texto(row.codigoOperacional);
  const fator = Number(row.fatorConversao);
  return {
    cdProduto: parseInt(row.CD_PRODUTO != null ? row.CD_PRODUTO : row.cdProduto, 10),
    codigoEstoque,
    codigoOperacional: operacional || null,
    codigoBarras: codigoBarras || null,
    codigosRelacionados: juntarCodigos([
      codigoEstoque,
      operacional,
      codigoBarras,
      ...(extras || []),
    ]),
    nome: texto(row.NOME || row.nmProduto || row.NM_PRODUTO) || null,
    unidade: texto(row.UNIDADE || row.unidade) || null,
    fatorConversao: Number.isFinite(fator) && fator > 0 ? fator : null,
    origem,
  };
}

/**
 * Resolve o que o coletor digitou para o produto do dono, neste tenant.
 * Código de barras único tem preferência. Sem barra, usa o resolvedor que já existe
 * (código interno, operacional e de-para). Não grava nada.
 * @returns {Promise<{ status: number, body: object }>}
 */
async function resolverCodigoColetor(db, tenantId, cdDono, codigoRaw) {
  const codigo = texto(codigoRaw);
  const dono = parseInt(cdDono, 10);
  if (!texto(tenantId) || !Number.isFinite(dono)) {
    return { status: 400, body: { error: 'Dono do estoque é obrigatório.' } };
  }
  if (!codigo) {
    return { status: 400, body: { error: 'Informe o código lido.' } };
  }

  let barras = [];
  try {
    barras = await buscarProdutosPorCodigoBarras(db, tenantId, dono, codigo);
  } catch (e) {
    if (!schemaMissing(e)) throw e;
    barras = [];
  }

  if (barras.length > 1) {
    return {
      status: 409,
      body: {
        error: 'Há mais de um produto com este código de barras neste dono. Nada foi gravado.',
        ambiguo: true,
      },
    };
  }

  if (barras.length === 1) {
    const row = barras[0];
    const codigoEstoque = texto(row.CODIGO);
    if (!codigoEstoque || !Number.isFinite(parseInt(row.CD_PRODUTO, 10))) {
      return {
        status: 404,
        body: { error: 'Código não encontrado para este dono. Nada foi gravado.' },
      };
    }
    const cdProduto = parseInt(row.CD_PRODUTO, 10);
    const ops = await listarCodigosOperacionais(db, tenantId, dono, cdProduto);
    const extras = [];
    for (const op of ops) {
      extras.push(op.CODIGO_OPERACIONAL, op.CODIGO_ESTOQUE);
    }
    const body = montarRespostaProduto(row, 'CODIGO_BARRAS', extras);
    body.qtdDisponivel = await qtdDisponivelSku(tenantId, dono, cdProduto);
    return { status: 200, body };
  }

  const hit = await resolverProdutoEstoque(db, tenantId, dono, codigo, { codigoExterno: codigo });
  if (!hit || !texto(hit.codigoEstoque) || !Number.isFinite(hit.cdProduto)) {
    return {
      status: 404,
      body: { error: 'Código não encontrado para este dono. Nada foi gravado.' },
    };
  }
  const ops = await listarCodigosOperacionais(db, tenantId, dono, hit.cdProduto);
  const extras = [];
  for (const op of ops) {
    extras.push(op.CODIGO_OPERACIONAL, op.CODIGO_ESTOQUE);
  }
  const body = montarRespostaProduto(
    {
      CD_PRODUTO: hit.cdProduto,
      CODIGO: hit.codigoEstoque,
      codigoOperacional: hit.codigoOperacional,
      NOME: hit.nmProduto,
      UNIDADE: hit.unidade,
      fatorConversao: hit.fatorConversao,
    },
    hit.origem || 'ESTOQUE_DIRETO',
    extras
  );
  body.qtdDisponivel = await qtdDisponivelSku(tenantId, dono, hit.cdProduto);
  return { status: 200, body };
}

function numQtd(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function nomeDono(db, tenantId, cdDono) {
  try {
    const r = await db.query(
      `SELECT "CODIGO", "NOME" FROM "WMS_DONO_ESTOQUE"
        WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer`,
      [tenantId, cdDono]
    );
    const row = r.rows[0] || {};
    return { donoCodigo: texto(row.CODIGO) || null, donoNome: texto(row.NOME) || null };
  } catch (e) {
    if (schemaMissing(e)) return { donoCodigo: null, donoNome: null };
    throw e;
  }
}

/**
 * Onde o SKU está endereçado. Só leitura.
 * A quantidade da posição não entra no saldo oficial.
 */
async function ondeEstaProduto(db, tenantId, cdDono, cdProduto) {
  const dono = await nomeDono(db, tenantId, cdDono);
  const vazio = {
    donoCodigo: dono.donoCodigo,
    donoNome: dono.donoNome,
    qtdEnderecada: 0,
    posicoes: [],
    cortado: false,
    enderecoIndisponivel: false,
  };
  try {
    const r = await db.query(
      `SELECT d."CODIGO" AS "DEP_CODIGO", d."NOME" AS "DEP_NOME",
              e."CODIGO" AS "CODIGO", e."SETOR", e."RUA", e."MODULO", e."NIVEL", e."POSICAO",
              e."LADO", e."SITUACAO",
              o."LOTE", o."VALIDADE", o."QTD"
         FROM "WMS_OCUPACAO_ENDERECO" o
         JOIN "WMS_ENDERECO" e
           ON e."CD_ENDERECO" = o."CD_ENDERECO" AND e."TENANT_ID" = o."TENANT_ID"
         JOIN "WMS_DEPOSITO" d
           ON d."CD_DEPOSITO" = e."CD_DEPOSITO" AND d."TENANT_ID" = e."TENANT_ID"
        WHERE o."TENANT_ID" = $1
          AND o."CD_DONO" = $2::integer
          AND o."CD_PRODUTO" = $3::integer
          AND o."QTD" > 0
        ORDER BY d."CODIGO", e."SETOR", e."RUA", e."MODULO", e."POSICAO", e."NIVEL"
        LIMIT 81`,
      [tenantId, cdDono, cdProduto]
    );
    const cortado = (r.rows || []).length > 80;
    const rows = (r.rows || []).slice(0, 80);
    const posicoes = rows.map(function (row) {
      return {
        depositoCodigo: texto(row.DEP_CODIGO) || null,
        depositoNome: texto(row.DEP_NOME) || null,
        codigo: texto(row.CODIGO) || null,
        setor: texto(row.SETOR) || null,
        rua: texto(row.RUA) || null,
        modulo: texto(row.MODULO) || null,
        nivel: texto(row.NIVEL) || null,
        posicao: texto(row.POSICAO) || null,
        lado: texto(row.LADO) || null,
        situacao: texto(row.SITUACAO) || null,
        lote: texto(row.LOTE) || null,
        validade: row.VALIDADE ? String(row.VALIDADE).slice(0, 10) : null,
        qtd: numQtd(row.QTD),
      };
    });
    const qtdEnderecada = posicoes.reduce(function (s, p) { return s + p.qtd; }, 0);
    return {
      donoCodigo: dono.donoCodigo,
      donoNome: dono.donoNome,
      qtdEnderecada: qtdEnderecada,
      posicoes: posicoes,
      cortado: cortado,
      enderecoIndisponivel: false,
    };
  } catch (e) {
    if (schemaMissing(e)) {
      vazio.enderecoIndisponivel = true;
      vazio.qtdEnderecada = null;
      return vazio;
    }
    throw e;
  }
}

module.exports = {
  resolverCodigoColetor,
  buscarProdutosPorCodigoBarras,
  qtdDisponivelSku,
  ondeEstaProduto,
};
