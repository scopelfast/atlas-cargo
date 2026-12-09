'use strict';

/**
 * Massa genérica para apresentar o WMS nesta instalação (tenant default).
 * Não entra no robô de produção. Pode rodar de novo: não duplica o que já existe.
 * Não altera a carga nem a expedição que já estavam na tela.
 *
 * Uso: node scripts/apresentacao_wms_tela_local.js
 */

require('dotenv').config();
const { Pool } = require('pg');

const TID = 'default';
const SG = 'apresentacao';

const pool = new Pool({
  host: process.env.DB_HOST || process.env.DB_SERVER || 'localhost',
  port: parseInt(process.env.DB_PORT, 10) || 5432,
  database: process.env.DB_DATABASE || 'atlas_cargo_prd',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
});

function chave(sufixo) {
  return ('8'.repeat(42) + String(sufixo)).slice(-44);
}

async function colunas(db, tabela) {
  const r = await db.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1`,
    [tabela]
  );
  return new Set(r.rows.map((x) => x.column_name));
}

async function garantirDono(db, codigo, nome) {
  const ja = await db.query(
    `SELECT "CD_DONO" FROM "WMS_DONO_ESTOQUE"
      WHERE "TENANT_ID" = $1 AND LOWER(TRIM("CODIGO")) = LOWER($2)`,
    [TID, codigo]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CD_DONO);
  const r = await db.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("TENANT_ID", "CODIGO", "NOME", "FGACTIVE", "SG_USER")
     VALUES ($1, $2, $3, 'S', $4) RETURNING "CD_DONO"`,
    [TID, codigo, nome, SG]
  );
  return Number(r.rows[0].CD_DONO);
}

async function garantirProduto(db, cdDono, codigo, nome, extra) {
  const ja = await db.query(
    `SELECT "CD_PRODUTO" FROM "WMS_PRODUTO_DONO"
      WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND LOWER(TRIM("CODIGO")) = LOWER($3)`,
    [TID, cdDono, codigo]
  );
  if (ja.rows[0]) {
    await db.query(
      `UPDATE "WMS_PRODUTO_DONO"
          SET "NOME" = $2,
              "VALOR_REFERENCIA" = $3::numeric,
              "PESO_KG" = $4::numeric,
              "TIPO_ARMAZENAGEM" = $5,
              "CD_CATEGORIA" = $6::integer,
              "FG_CONTROLA_LOTE" = 'S',
              "FG_CONTROLA_VALIDADE" = 'S',
              "FGACTIVE" = 'S'
        WHERE "CD_PRODUTO" = $1::integer`,
      [ja.rows[0].CD_PRODUTO, nome, extra.valor, extra.peso, extra.tipo, extra.cdCategoria]
    );
    return Number(ja.rows[0].CD_PRODUTO);
  }
  const r = await db.query(
    `INSERT INTO "WMS_PRODUTO_DONO"
       ("TENANT_ID", "CD_DONO", "CD_CATEGORIA", "CODIGO", "NOME", "UNIDADE", "CODIGO_BARRAS",
        "PESO_KG", "TIPO_ARMAZENAGEM", "VALOR_REFERENCIA", "ORIGEM_CADASTRO",
        "FG_CONTROLA_LOTE", "FG_CONTROLA_VALIDADE", "FGACTIVE", "SG_USER")
     VALUES ($1, $2::integer, $3::integer, $4, $5, 'UN', $6,
             $7::numeric, $8, $9::numeric, 'MANUAL', 'S', 'S', 'S', $10)
     RETURNING "CD_PRODUTO"`,
    [TID, cdDono, extra.cdCategoria, codigo, nome, extra.barras, extra.peso, extra.tipo, extra.valor, SG]
  );
  return Number(r.rows[0].CD_PRODUTO);
}

async function main() {
  const dbNome = await pool.query('SELECT current_database() AS d');
  if (String(dbNome.rows[0].d) !== 'atlas_cargo_prd') {
    throw new Error('Banco inesperado: ' + dbNome.rows[0].d);
  }

  const db = await pool.connect();
  const out = {};
  try {
    await db.query('BEGIN');

    const dono1 = await garantirDono(db, 'CLI01', 'Cliente 01');
    const dono2 = await garantirDono(db, 'CLI02', 'Cliente 02');
    out.donos = { CLI01: dono1, CLI02: dono2 };

    await db.query(
      `UPDATE "WMS_DONO_ESTOQUE"
          SET "PCT_COBRANCA_ESTOQUE" = 2.5,
              "PCT_COBRANCA_EXPEDICAO" = 1.5,
              "FGACTIVE" = 'S'
        WHERE "CD_DONO" = $1::integer AND "TENANT_ID" = $2`,
      [dono1, TID]
    );

    let grupo = await db.query(
      `SELECT "CD_GRUPO" FROM "WMS_GRUPO_PRODUTO"
        WHERE "TENANT_ID" = $1 AND LOWER(TRIM("CODIGO")) = 'grp01'`,
      [TID]
    );
    if (!grupo.rows[0]) {
      grupo = await db.query(
        `INSERT INTO "WMS_GRUPO_PRODUTO" ("TENANT_ID", "CODIGO", "NOME", "ORDEM", "SG_USER")
         VALUES ($1, 'GRP01', 'Grupo 01', 1, $2) RETURNING "CD_GRUPO"`,
        [TID, SG]
      );
    }
    const cdGrupo = Number(grupo.rows[0].CD_GRUPO);

    let cat = await db.query(
      `SELECT "CD_CATEGORIA" FROM "WMS_CATEGORIA_PRODUTO"
        WHERE "TENANT_ID" = $1 AND "CD_GRUPO" = $2::integer AND LOWER(TRIM("CODIGO")) = 'cat01'`,
      [TID, cdGrupo]
    );
    if (!cat.rows[0]) {
      cat = await db.query(
        `INSERT INTO "WMS_CATEGORIA_PRODUTO" ("TENANT_ID", "CD_GRUPO", "CODIGO", "NOME", "ORDEM", "SG_USER")
         VALUES ($1, $2::integer, 'CAT01', 'Categoria 01', 1, $3) RETURNING "CD_CATEGORIA"`,
        [TID, cdGrupo, SG]
      );
    }
    const cdCategoria = Number(cat.rows[0].CD_CATEGORIA);
    out.grupo = cdGrupo;
    out.categoria = cdCategoria;

    const extra = {
      valor: 12.5,
      peso: 1.5,
      tipo: 'SECO',
      cdCategoria,
      barras: '7890000000001',
    };
    const prod1 = await garantirProduto(db, dono1, 'SKU 001', 'Produto Teste 001', extra);
    const prod2 = await garantirProduto(db, dono1, 'SKU 002', 'Produto Teste 002', {
      ...extra,
      barras: '7890000000002',
      valor: 8,
    });
    const prodDest = await garantirProduto(db, dono2, 'SKU 001', 'Produto Teste 001', {
      ...extra,
      barras: '7890000000001',
    });
    out.produtos = { sku001: prod1, sku002: prod2, sku001Destino: prodDest };

    let arm = await db.query(
      `SELECT "CD_ARMAZEM" FROM "WMS_ARMAZEM"
        WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND LOWER(TRIM("CODIGO")) = 'arm01'`,
      [TID, dono1]
    );
    if (!arm.rows[0]) {
      arm = await db.query(
        `INSERT INTO "WMS_ARMAZEM" ("TENANT_ID", "CD_DONO", "CODIGO", "NOME", "SG_USER")
         VALUES ($1, $2::integer, 'ARM01', 'Armazém 01', $3) RETURNING "CD_ARMAZEM"`,
        [TID, dono1, SG]
      );
    }
    const cdArm = Number(arm.rows[0].CD_ARMAZEM);
    let area = await db.query(
      `SELECT "CD_AREA" FROM "WMS_AREA"
        WHERE "TENANT_ID" = $1 AND "CD_ARMAZEM" = $2::integer AND LOWER(TRIM("CODIGO")) = 'a01'`,
      [TID, cdArm]
    );
    if (!area.rows[0]) {
      area = await db.query(
        `INSERT INTO "WMS_AREA" ("TENANT_ID", "CD_ARMAZEM", "CODIGO", "NOME", "SG_USER")
         VALUES ($1, $2::integer, 'A01', 'Área 01', $3) RETURNING "CD_AREA"`,
        [TID, cdArm, SG]
      );
    }
    let doca = await db.query(
      `SELECT "CD_DOCA" FROM "WMS_DOCA"
        WHERE "TENANT_ID" = $1 AND "CD_ARMAZEM" = $2::integer AND LOWER(TRIM("CODIGO")) = 'd01'`,
      [TID, cdArm]
    );
    if (!doca.rows[0]) {
      doca = await db.query(
        `INSERT INTO "WMS_DOCA" ("TENANT_ID", "CD_ARMAZEM", "CODIGO", "NOME", "SG_USER")
         VALUES ($1, $2::integer, 'D01', 'Doca 01', $3) RETURNING "CD_DOCA"`,
        [TID, cdArm, SG]
      );
    }
    out.armazem = cdArm;
    out.area = Number(area.rows[0].CD_AREA);
    out.doca = Number(doca.rows[0].CD_DOCA);

    const depara = await db.query(
      `SELECT 1 FROM "WMS_DEPARA_PRODUTO"
        WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND LOWER(TRIM("CODIGO_EXTERNO")) = 'forn-001'`,
      [TID, dono1]
    );
    if (!depara.rows[0]) {
      await db.query(
        `INSERT INTO "WMS_DEPARA_PRODUTO"
           ("TENANT_ID", "CD_DONO", "CODIGO_EXTERNO", "CODIGO_INTERNO", "FATOR_CONVERSAO", "OBSERVACAO", "SG_USER")
         VALUES ($1, $2::integer, 'FORN-001', 'SKU 001', 1, 'Apresentação', $3)`,
        [TID, dono1, SG]
      );
    }

    const ol = await db.query(
      `SELECT 1 FROM "WMS_PRODUTO_OPERACIONAL"
        WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND LOWER(TRIM("CODIGO_OPERACIONAL")) = 'ol-001'`,
      [TID, dono1]
    );
    if (!ol.rows[0]) {
      await db.query(
        `INSERT INTO "WMS_PRODUTO_OPERACIONAL"
           ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "CODIGO_OPERACIONAL", "CODIGO_ESTOQUE", "UNIDADE", "FATOR_CONVERSAO", "SG_USER")
         VALUES ($1, $2::integer, $3::integer, 'OL-001', 'SKU 001', 'CX', 1, $4)`,
        [TID, dono1, prod1, SG]
      );
    }

    const colsCad = await colunas(db, 'CADASTROGERAL');
    let cad = await db.query(
      `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
        WHERE "TENANT_ID" = $1 AND regexp_replace(COALESCE("CGCCPF", ''), '\\D', '', 'g') = '00000000000911'`,
      [TID]
    );
    if (!cad.rows[0]) {
      cad = await db.query(
        `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
          WHERE "TENANT_ID" = $1 AND "RZSOCIAL" = 'Cliente 01' AND "FGACTIVE" = 'A'
          ORDER BY "CDCADASTRO" LIMIT 1`,
        [TID]
      );
    }
    let cdCad;
    if (cad.rows[0]) cdCad = Number(cad.rows[0].CDCADASTRO);
    else {
      const max = await db.query(`SELECT COALESCE(MAX("CDCADASTRO"), 0)::numeric + 1 AS m FROM "CADASTROGERAL"`);
      cdCad = Number(max.rows[0].m);
      const campos = ['CDCADASTRO', 'CGCCPF', 'RZSOCIAL', 'NMFANTASIA', 'FGFISICAJURIDICA', 'NRCELULAR', 'FGACTIVE', 'FGTIPOCADASTRO', 'FGCLIENTE', 'FGEMBARCADOR', 'FGTRANSPORTADOR', 'FGMOTORISTA', 'ENDERECO', 'NRENDERECO', 'BAIRRO', 'TENANT_ID', 'DHMAINTENANCE', 'SGUSER', 'SERVERORIG'];
      const vals = [cdCad, '00000000000911', 'Cliente 01', 'Embarcador 01', 'J', '00000000000', 'A', 'E', 'S', 'S', 'N', 'N', 'Rua Teste', '123', 'Cidade Teste', TID, new Date(), SG, 'apresentacao'];
      if (colsCad.has('LATITUDE')) {
        campos.push('LATITUDE', 'LONGITUDE');
        vals.push(-23.0, -47.0);
      }
      const ph = vals.map((_, i) => '$' + (i + 1)).join(', ');
      await db.query(
        `INSERT INTO "CADASTROGERAL" (${campos.map((c) => '"' + c + '"').join(', ')}) VALUES (${ph})`,
        vals
      );
    }
    out.cadastroGeral = cdCad;

    const colsEnd = await colunas(db, 'CADASTRO_ENDERECO_ENTREGA');
    let endEnt = await db.query(
      `SELECT "CD_ENDERECO_ENTREGA" FROM "CADASTRO_ENDERECO_ENTREGA"
        WHERE "TENANT_ID" = $1 AND "CHAVE_IMPORT" = 'apres-dest-01'`,
      [TID]
    );
    let cdEndEnt;
    if (endEnt.rows[0]) cdEndEnt = Number(endEnt.rows[0].CD_ENDERECO_ENTREGA);
    else {
      const campos = ['TENANT_ID', 'CD_CLIENTE', 'CHAVE_IMPORT', 'DS_PONTO_ENTREGA', 'UF_ENTREGA', 'NM_MUNICIPIO', 'LOGRADOURO', 'NUMERO', 'FGACTIVE', 'SGUSER'];
      const vals = [TID, cdCad, 'apres-dest-01', 'Destinatário 01', 'PR', 'Cidade Teste', 'Rua Teste', '123', 'A', SG];
      if (colsEnd.has('LATITUDE')) {
        campos.push('LATITUDE', 'LONGITUDE');
        vals.push(-23.05, -47.05);
      }
      const ph = vals.map((_, i) => '$' + (i + 1)).join(', ');
      const ins = await db.query(
        `INSERT INTO "CADASTRO_ENDERECO_ENTREGA" (${campos.map((c) => '"' + c + '"').join(', ')})
         VALUES (${ph}) RETURNING "CD_ENDERECO_ENTREGA"`,
        vals
      );
      cdEndEnt = Number(ins.rows[0].CD_ENDERECO_ENTREGA);
    }
    await db.query(
      `UPDATE "CADASTRO_ENDERECO_ENTREGA"
          SET "NR_ROTA" = COALESCE("NR_ROTA", 1),
              "CEP" = COALESCE(NULLIF(trim("CEP"), ''), '80010000')
        WHERE "TENANT_ID" = $1 AND "CD_ENDERECO_ENTREGA" = $2::integer`,
      [TID, cdEndEnt]
    );
    out.enderecoEntrega = cdEndEnt;

    const confEnc = JSON.stringify([
      { cdProduto: String(prod1), cProd: 'SKU 001', qtdConvertida: '10', lote: 'L001', validade: '2027-01-20', vUnCom: '12.50' },
    ]);
    const linhasEnc = JSON.stringify([
      { cProd: 'SKU 001', xProd: 'Produto Teste 001', uCom: 'UN', qCom: '10', vUnCom: '12.50', vProd: '125.00' },
    ]);
    const chEnc = chave('02');
    let nfEnc = await db.query(
      `SELECT "CD_NFE" FROM "WMS_NFE_ENTRADA" WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE"::text) = $2`,
      [TID, chEnc]
    );
    if (!nfEnc.rows[0]) {
      nfEnc = await db.query(
        `INSERT INTO "WMS_NFE_ENTRADA"
           ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO",
            "CNPJ_EMITENTE", "XNOME_EMIT", "CNPJ_DEST", "XNOME_DEST", "Q_ITENS", "LINHAS_JSON",
            "CONFERENCIA_JSON", "ST_RECEBIMENTO", "DH_ENCERRAMENTO", "SG_USER")
         VALUES ($1, $2::integer, $3, '000102', '1', CURRENT_TIMESTAMP,
                 '00000000000911', 'Cliente 01', '00000000000911', 'Destinatário 01', 1, $4::jsonb,
                 $5::jsonb, 'ENCERRADA', CURRENT_TIMESTAMP, $6)
         RETURNING "CD_NFE"`,
        [TID, dono1, chEnc, linhasEnc, confEnc, SG]
      );
    }
    out.nfEncerrada = Number(nfEnc.rows[0].CD_NFE);

    const confAberta = JSON.stringify([
      { cdProduto: String(prod1), cProd: 'SKU 001', qtdConvertida: '4', lote: 'L001', validade: '2027-01-20' },
    ]);
    const chAb = chave('01');
    let nfAb = await db.query(
      `SELECT "CD_NFE" FROM "WMS_NFE_ENTRADA" WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE"::text) = $2`,
      [TID, chAb]
    );
    if (!nfAb.rows[0]) {
      nfAb = await db.query(
        `INSERT INTO "WMS_NFE_ENTRADA"
           ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO",
            "CNPJ_EMITENTE", "XNOME_EMIT", "CNPJ_DEST", "XNOME_DEST", "Q_ITENS", "LINHAS_JSON",
            "CONFERENCIA_JSON", "ST_RECEBIMENTO", "SG_USER")
         VALUES ($1, $2::integer, $3, '000101', '1', CURRENT_TIMESTAMP,
                 '00000000000911', 'Cliente 01', '00000000000911', 'Destinatário 01', 1, $4::jsonb,
                 $5::jsonb, 'ABERTA', $6)
         RETURNING "CD_NFE"`,
        [TID, dono1, chAb, linhasEnc, confAberta, SG]
      );
    }
    out.nfEmOperacao = Number(nfAb.rows[0].CD_NFE);

    const endGalpao = await db.query(
      `SELECT "CD_ENDERECO" FROM "WMS_ENDERECO"
        WHERE "TENANT_ID" = $1
        ORDER BY "CD_ENDERECO" ASC
        LIMIT 1`,
      [TID]
    );
    if (endGalpao.rows[0]) {
      const cdEnd = Number(endGalpao.rows[0].CD_ENDERECO);
      const oc = await db.query(
        `SELECT 1 FROM "WMS_OCUPACAO_ENDERECO"
          WHERE "TENANT_ID" = $1 AND "CD_ENDERECO" = $2::integer AND "CD_PRODUTO" = $3::integer
            AND COALESCE("LOTE", '') = 'L001'`,
        [TID, cdEnd, prod1]
      );
      if (!oc.rows[0]) {
        await db.query(
          `INSERT INTO "WMS_OCUPACAO_ENDERECO"
             ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "CD_ENDERECO", "LOTE", "VALIDADE", "QTD", "SG_USER")
           VALUES ($1, $2::integer, $3::integer, $4::integer, 'L001', '2027-01-20', 4, $5)`,
          [TID, dono1, prod1, cdEnd, SG]
        );
      }
      out.enderecoGalpao = cdEnd;
    }

    const jaMov = await db.query(
      `SELECT 1 FROM "WMS_MOVIMENTO_ESTOQUE"
        WHERE "TENANT_ID" = $1 AND "IDEMPOTENCY_KEY" = 'APRES|BAIXA|SKU001'`,
      [TID]
    );
    if (!jaMov.rows[0]) {
      const motivo = await db.query(
        `SELECT "CD_MOTIVO_BAIXA" FROM "WMS_MOTIVO_BAIXA" WHERE "CODIGO" = 'PERDA' AND "FGACTIVE" = 'S' LIMIT 1`
      );
      if (!motivo.rows[0]) throw new Error('Motivo de baixa PERDA não existe.');
      const bx = await db.query(
        `INSERT INTO "WMS_BAIXA_ESTOQUE"
           ("TENANT_ID", "CD_DONO", "CD_MOTIVO_BAIXA", "NR_DOCUMENTO", "ST_BAIXA", "SG_USER", "OBSERVACAO", "ORIGEM")
         VALUES ($1, $2::integer, $3::integer, 'APRES-001', 'CONFIRMADO', $4, 'Apresentação — perda de 1 un.', 'APRESENTACAO')
         RETURNING "CD_BAIXA"`,
        [TID, dono1, motivo.rows[0].CD_MOTIVO_BAIXA, SG]
      );
      const cdBaixa = bx.rows[0].CD_BAIXA;
      const movB = await db.query(
        `INSERT INTO "WMS_MOVIMENTO_ESTOQUE"
           ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO", "IDEMPOTENCY_KEY", "SG_USER", "REF_CD_BAIXA")
         VALUES ($1, $2::integer, $3::integer, -1, 'BAIXA_PERDA', 'APRES|BAIXA|SKU001', $4, $5::bigint)
         RETURNING "CD_MOVIMENTO"`,
        [TID, dono1, prod1, SG, cdBaixa]
      );
      await db.query(
        `INSERT INTO "WMS_BAIXA_ESTOQUE_LINHA"
           ("CD_BAIXA", "CD_PRODUTO", "LOTE", "VALIDADE", "QTD_BAIXA",
            "QTD_SALDO_SKU_ANTES", "QTD_SALDO_EST_ANTES", "CODIGO_PRODUTO", "NM_PRODUTO", "REF_CD_MOVIMENTO")
         VALUES ($1::bigint, $2::integer, 'L001', '2027-01-20', 1, 10, 10, 'SKU 001', 'Produto Teste 001', $3::bigint)`,
        [cdBaixa, prod1, movB.rows[0].CD_MOVIMENTO]
      );
      out.baixa = Number(cdBaixa);

      const movS = await db.query(
        `INSERT INTO "WMS_MOVIMENTO_ESTOQUE"
           ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO", "IDEMPOTENCY_KEY", "SG_USER")
         VALUES ($1, $2::integer, $3::integer, -1, 'TRANSFERENCIA_SAIDA', 'APRES|TRANSF|OUT', $4)
         RETURNING "CD_MOVIMENTO"`,
        [TID, dono1, prod1, SG]
      );
      const movE = await db.query(
        `INSERT INTO "WMS_MOVIMENTO_ESTOQUE"
           ("TENANT_ID", "CD_DONO", "CD_PRODUTO", "QTD", "TP_MOVIMENTO", "IDEMPOTENCY_KEY", "SG_USER")
         VALUES ($1, $2::integer, $3::integer, 1, 'TRANSFERENCIA_ENTRADA', 'APRES|TRANSF|IN', $4)
         RETURNING "CD_MOVIMENTO"`,
        [TID, dono2, prodDest, SG]
      );
      const tr = await db.query(
        `INSERT INTO "WMS_TRANSFERENCIA_DONO" (
           "TENANT_ID", "CD_DONO_ORIGEM", "CD_DONO_DESTINO",
           "CD_PRODUTO_ORIGEM", "CD_PRODUTO_DESTINO", "CODIGO_PRODUTO",
           "NM_PRODUTO_SNAPSHOT", "LOTE", "VALIDADE", "QTD", "MOTIVO",
           "REF_CD_MOVIMENTO_SAIDA", "REF_CD_MOVIMENTO_ENTRADA", "SG_USER"
         ) VALUES ($1, $2::integer, $3::integer, $4::integer, $5::integer, 'SKU 001',
                   'Produto Teste 001', 'L001', '2027-01-20', 1, 'Apresentação',
                   $6::bigint, $7::bigint, $8)
         RETURNING "CD_TRANSFERENCIA"`,
        [TID, dono1, dono2, prod1, prodDest, movS.rows[0].CD_MOVIMENTO, movE.rows[0].CD_MOVIMENTO, SG]
      );
      out.transferencia = tr.rows[0].CD_TRANSFERENCIA != null ? Number(tr.rows[0].CD_TRANSFERENCIA) : null;
    }

    let inv = await db.query(
      `SELECT "CD_INVENTARIO" FROM "WMS_INVENTARIO"
        WHERE "TENANT_ID" = $1 AND "OBSERVACAO" = 'Apresentação' AND "ST_INVENTARIO" = 'EM_CONTAGEM'`,
      [TID]
    );
    if (!inv.rows[0]) {
      inv = await db.query(
        `INSERT INTO "WMS_INVENTARIO" (
           "TENANT_ID", "CD_DONO", "TP_INVENTARIO", "ST_INVENTARIO", "DH_CORTE",
           "POLITICA_NAO_CONTADO", "OBSERVACAO", "SG_USER"
         ) VALUES ($1, $2::integer, 'GERAL', 'EM_CONTAGEM', CURRENT_TIMESTAMP, 'MANTER', 'Apresentação', $3)
         RETURNING "CD_INVENTARIO"`,
        [TID, dono1, SG]
      );
      await db.query(
        `INSERT INTO "WMS_INVENTARIO_LINHA" (
           "CD_INVENTARIO", "CD_PRODUTO", "CODIGO_PRODUTO", "LOTE", "VALIDADE",
           "QTD_SISTEMA_SNAPSHOT", "ORIGEM", "OBSERVACAO"
         ) VALUES ($1::integer, $2::integer, 'SKU 001', 'L001', '2027-01-20', 8, 'MANUAL', 'Contagem de apresentação')`,
        [inv.rows[0].CD_INVENTARIO, prod1]
      );
    }
    out.inventario = Number(inv.rows[0].CD_INVENTARIO);

    let lote = await db.query(
      `SELECT "CD_LOTE" FROM "WMS_CROSSDOCK_LOTE" WHERE "TENANT_ID" = $1 AND "CODIGO" = 'APRES-01'`,
      [TID]
    );
    if (!lote.rows[0]) {
      lote = await db.query(
        `INSERT INTO "WMS_CROSSDOCK_LOTE"
           ("TENANT_ID", "CODIGO", "NOME", "FASE", "FGACTIVE", "SG_USER",
            "CD_EMBARCADOR", "MODO_RECEBIMENTO", "STATUS_CARGA")
         VALUES ($1, 'APRES-01', 'Carga Cliente 01', 'RECEBIMENTO', 'S', $2, $3::numeric, 'POR_NF', 'RECEBIDA')
         RETURNING "CD_LOTE"`,
        [TID, SG, cdCad]
      );
    }
    const cdLote = Number(lote.rows[0].CD_LOTE);
    await db.query(
      `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE" ("CD_LOTE", "CD_NFE", "TENANT_ID", "SG_USER", "ST_CROSS", "FG_FISICA")
       VALUES ($1::integer, $2::integer, $3, $4, 'PENDENTE', 'N')
       ON CONFLICT ("CD_LOTE", "CD_NFE") DO NOTHING`,
      [cdLote, out.nfEmOperacao, TID, SG]
    );
    out.crossdock = cdLote;

    const linhasSaida = JSON.stringify([
      { cProd: 'SKU 001', xProd: 'Produto Teste 001', uCom: 'UN', qCom: '2', vProd: '25.00', xPed: '1' },
    ]);
    async function garantirSaida(numero, sufixo, linhas) {
      const ch = chave(sufixo);
      const ja = await db.query(
        `SELECT "CD_NFE_SAIDA" FROM "WMS_NFE_SAIDA" WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE"::text) = $2`,
        [TID, ch]
      );
      if (ja.rows[0]) return Number(ja.rows[0].CD_NFE_SAIDA);
      const r = await db.query(
        `INSERT INTO "WMS_NFE_SAIDA"
           ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO",
            "CNPJ_EMITENTE", "XNOME_EMIT", "CNPJ_DEST", "XNOME_DEST", "XNOME_ENTREGA",
            "UF_DEST", "XMUN_DEST", "XLGR_DEST", "NRO_DEST", "Q_ITENS", "LINHAS_JSON", "SG_USER")
         VALUES ($1, $2::integer, $3, $4, '1', CURRENT_TIMESTAMP,
                 '00000000000911', 'Cliente 01', '00000000000911', 'Destinatário 01', 'Destinatário 01',
                 'PR', 'Cidade Teste', 'Rua Teste', '123', 1, $5::jsonb, $6)
         RETURNING "CD_NFE_SAIDA"`,
        [TID, dono1, ch, numero, linhas, SG]
      );
      return Number(r.rows[0].CD_NFE_SAIDA);
    }
    const nfMontagem = await garantirSaida('000201', '11', linhasSaida);
    const nfExpedida = await garantirSaida(
      '000202',
      '12',
      JSON.stringify([{ cProd: 'SKU 001', xProd: 'Produto Teste 001', uCom: 'UN', qCom: '1', vProd: '12.50', vUnCom: '12.50' }])
    );
    out.nfSaidaMontagem = nfMontagem;
    out.nfSaidaExpedida = nfExpedida;
    const cnpjCliente = await db.query(
      `SELECT regexp_replace(COALESCE("CGCCPF", ''), '\\D', '', 'g') AS doc
         FROM "CADASTROGERAL" WHERE "CDCADASTRO" = $1::numeric`,
      [cdCad]
    );
    const docCliente = String((cnpjCliente.rows[0] && cnpjCliente.rows[0].doc) || '').padStart(14, '0').slice(-14);
    if (docCliente.length === 14) {
      await db.query(
        `UPDATE "WMS_NFE_SAIDA"
            SET "CD_ENDERECO_ENTREGA" = $2::integer,
                "CNPJ_DEST" = $3,
                "CNPJ_ENTREGA" = $3,
                "CEP_DEST" = COALESCE(NULLIF(trim("CEP_DEST"), ''), '80010000')
          WHERE "TENANT_ID" = $1
            AND "CD_NFE_SAIDA" IN ($4::integer, $5::integer)`,
        [TID, cdEndEnt, docCliente, nfMontagem, nfExpedida]
      );
    }

    async function garantirCarga(obs, descricao, st) {
      const ja = await db.query(
        `SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" WHERE "TENANT_ID" = $1 AND "OBS" = $2`,
        [TID, obs]
      );
      if (ja.rows[0]) return Number(ja.rows[0].CD_CARGA);
      const r = await db.query(
        `INSERT INTO "WMS_CARGA_PROGRAMADA"
           ("TENANT_ID", "CD_DONO", "NM_DESCRICAO", "ST_CARGA", "SG_USER", "OBS")
         VALUES ($1, $2::integer, $3, $4, $5, $6) RETURNING "CD_CARGA"`,
        [TID, dono1, descricao, st, SG, obs]
      );
      return Number(r.rows[0].CD_CARGA);
    }
    const cdMont = await garantirCarga('APRES-MONTAGEM', 'Carga montagem 01', 'RASCUNHO');
    const cdExp = await garantirCarga('APRES-EXPEDIDA', 'Carga expedida 01', 'EXPEDIDA');
    await db.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA_NFE" ("CD_CARGA", "CD_NFE_SAIDA", "ORDEM", "SG_USER")
       VALUES ($1::integer, $2::integer, 1, $3)
       ON CONFLICT ("CD_CARGA", "CD_NFE_SAIDA") DO NOTHING`,
      [cdMont, nfMontagem, SG]
    );
    await db.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA_NFE" ("CD_CARGA", "CD_NFE_SAIDA", "ORDEM", "SG_USER")
       VALUES ($1::integer, $2::integer, 1, $3)
       ON CONFLICT ("CD_CARGA", "CD_NFE_SAIDA") DO NOTHING`,
      [cdExp, nfExpedida, SG]
    );
    await db.query(
      `INSERT INTO "WMS_EXPEDICAO_CARGA"
         ("CD_CARGA", "TENANT_ID", "ST_EXPEDICAO", "DH_INICIO", "DH_SAIDA", "OBS", "SG_USER")
       VALUES ($1::integer, $2, 'EXPEDIDA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Apresentação', $3)
       ON CONFLICT ("CD_CARGA") DO NOTHING`,
      [cdExp, TID, SG]
    );
    out.cargaMontagem = cdMont;
    out.cargaExpedida = cdExp;

    let rota = await db.query(
      `SELECT "CD_ROTA_OPER" FROM "WMS_CARGA_ROTA_OPERACIONAL"
        WHERE "TENANT_ID" = $1 AND "CD_CARGA" = $2::integer AND "ST_ROTA" = 'CALCULADA'
        ORDER BY "CD_ROTA_OPER" DESC LIMIT 1`,
      [TID, cdMont]
    );
    let cdRota;
    if (rota.rows[0]) cdRota = Number(rota.rows[0].CD_ROTA_OPER);
    else {
      const colsRota = await colunas(db, 'WMS_CARGA_ROTA_OPERACIONAL');
      const campos = ['TENANT_ID', 'CD_CARGA', 'VERSAO', 'ST_ROTA', 'ORIGEM_LAT', 'ORIGEM_LON', 'ORIGEM_LABEL', 'RETORNA_ORIGEM', 'DISTANCIA_M', 'DURACAO_S', 'SG_USER'];
      const vals = [TID, cdMont, 1, 'CALCULADA', -23.0, -47.0, 'Embarcador 01', 'S', 12000, 900, SG];
      if (colsRota.has('CD_CADASTRO_EMBARQUE')) {
        campos.push('CD_CADASTRO_EMBARQUE');
        vals.push(cdCad);
      }
      const ph = vals.map((_, i) => '$' + (i + 1)).join(', ');
      const ins = await db.query(
        `INSERT INTO "WMS_CARGA_ROTA_OPERACIONAL" (${campos.map((c) => '"' + c + '"').join(', ')})
         VALUES (${ph}) RETURNING "CD_ROTA_OPER"`,
        vals
      );
      cdRota = Number(ins.rows[0].CD_ROTA_OPER);
      await db.query(
        `INSERT INTO "WMS_CARGA_ROTA_PARADA"
           ("TENANT_ID", "CD_ROTA_OPER", "ORDEM", "CD_NFE_SAIDA", "CHAVE_NFE", "NM_ENTREGA",
            "UF", "NM_MUNICIPIO", "LOGRADOURO", "NUMERO", "LATITUDE", "LONGITUDE", "CD_END_ENTREGA", "MATCH_STATUS")
         VALUES ($1, $2::bigint, 1, $3::integer, $4, 'Destinatário 01',
                 'PR', 'Cidade Teste', 'Rua Teste', '123', -23.05, -47.05, $5::integer, 'OK')`,
        [TID, cdRota, nfMontagem, chave('11'), cdEndEnt]
      );
    }
    out.rota = cdRota;

    const sit = await db.query(
      `SELECT "CDSITUACAOVIAGEM", "FGSITVIAGEM" FROM "SITUACAOVIAGEM"
        WHERE ("TENANT_ID" = $1 OR "TENANT_ID" = 'default')
          AND COALESCE("FGSITVIAGEM", '') = 'P'
          AND "DSSITUACAOVIAGEM" ILIKE '%programad%'
          AND "DSSITUACAOVIAGEM" NOT ILIKE '%bloque%'
        ORDER BY CASE WHEN "TENANT_ID" = $1 THEN 0 ELSE 1 END
        LIMIT 1`,
      [TID]
    );
    const tipo = await db.query(
      `SELECT "CDTIPOVIAGEM" FROM "TIPOVIAGEM"
        WHERE ("TENANT_ID" = $1 OR "TENANT_ID" = 'default')
        ORDER BY CASE WHEN "TENANT_ID" = $1 THEN 0 ELSE 1 END, "CDTIPOVIAGEM"
        LIMIT 1`,
      [TID]
    );
    if (sit.rows[0] && tipo.rows[0]) {
      const jaV = await db.query(
        `SELECT "IDVIAGEM" FROM "VIAGEMMESTRE"
          WHERE "TENANT_ID" = $1 AND "WMS_CD_CARGA" = $2::integer
            AND COALESCE("FGSITVIAGEM"::text, '') <> 'C'
          LIMIT 1`,
        [TID, cdMont]
      );
      if (jaV.rows[0]) out.viagem = Number(jaV.rows[0].IDVIAGEM);
      else {
        const nid = await db.query(`SELECT COALESCE(MAX("IDVIAGEM"), 0) + 1 AS n FROM "VIAGEMMESTRE"`);
        const idv = Number(nid.rows[0].n);
        await db.query(
          `INSERT INTO "VIAGEMMESTRE" (
             "IDVIAGEM", "FGSITVIAGEM", "CDSITUACAOVIAGEM", "CDTIPOVIAGEM",
             "DTPREVINICIO", "DTPREVFINAL", "DISTANCIAKM", "OBSERV", "FGRASTREADO", "MOEDA",
             "SGUSERINCLUSAO", "DHINCLUSAO", "FGACTIVE", "DHMAINTENANCE", "SGUSER", "SERVERORIG", "TENANT_ID",
             "WMS_CD_CARGA", "WMS_CD_ROTA_OPER"
           ) VALUES (
             $1, $2, $3, $4,
             CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '2 days', 12, $5, 'N', 'BRL',
             $6, CURRENT_TIMESTAMP, 'A', CURRENT_TIMESTAMP, $6, 'AppDVcargas', $7,
             $8::integer, $9::bigint
           )`,
          [
            idv,
            String(sit.rows[0].FGSITVIAGEM || 'P').slice(0, 1),
            sit.rows[0].CDSITUACAOVIAGEM,
            tipo.rows[0].CDTIPOVIAGEM,
            'Carga montagem 01 — rascunho da apresentação',
            'admin',
            TID,
            cdMont,
            cdRota,
          ]
        );
        await db.query(
          `UPDATE "WMS_CARGA_ROTA_OPERACIONAL" SET "IDVIAGEM" = $1::bigint WHERE "CD_ROTA_OPER" = $2::bigint`,
          [idv, cdRota]
        );
        out.viagem = idv;
      }
    }

    let opl = await db.query(
      `SELECT "CD_OPL_ARQUIVO" FROM "WMS_OPL_ARQUIVO"
        WHERE "TENANT_ID" = $1 AND "NM_ARQUIVO" = 'Espelho 01'`,
      [TID]
    );
    if (!opl.rows[0]) {
      opl = await db.query(
        `INSERT INTO "WMS_OPL_ARQUIVO"
           ("TENANT_ID", "CD_DONO", "NM_ARQUIVO", "HASH_CONTEUDO", "LINHA1_RAW", "IDENT_TIPO1",
            "CNPJ_CPF_CLI", "CLI_NOME", "SG_USER", "Q_PEDIDOS", "Q_ITENS")
         VALUES ($1, $2::integer, 'Espelho 01', 'apres-espelho-01', 'APRES', '1',
                 '00000000000911', 'Cliente 01', $3, 1, 1)
         RETURNING "CD_OPL_ARQUIVO"`,
        [TID, dono1, SG]
      );
      const ped = await db.query(
        `INSERT INTO "WMS_OPL_PEDIDO"
           ("CD_OPL_ARQUIVO", "SEQ_PEDIDO", "LINHA2_RAW", "RAZ_SOC_DEST", "ENDE_ENTREGA",
            "CIDADE_ENTREGA", "UF_ENTREGA", "NUM_PEDIDO", "CNPJ_DEST", "DADOS_JSON")
         VALUES ($1::integer, 1, 'APRES', 'Destinatário 01', 'Rua Teste, 123',
                 'Cidade Teste', 'PR', '1', '00000000000911', '{}'::jsonb)
         RETURNING "CD_OPL_PEDIDO"`,
        [opl.rows[0].CD_OPL_ARQUIVO]
      );
      await db.query(
        `INSERT INTO "WMS_OPL_ITEM"
           ("CD_OPL_PEDIDO", "SEQ_ITEM", "LINHA3_RAW", "DESCRICAO", "COD_PRODUTO_OL", "QT_PEDIDA", "DADOS_JSON")
         VALUES ($1::integer, 1, 'APRES', 'Produto Teste 001', 'OL-001', 2, '{}'::jsonb)`,
        [ped.rows[0].CD_OPL_PEDIDO]
      );
    }
    out.espelho = Number(opl.rows[0].CD_OPL_ARQUIVO);

    const perm = await db.query(
      `INSERT INTO "USUARIOATIVIDADE" ("SGUSUARIO", "CDTIPOATIVIDADE", "TENANT_ID")
       SELECT u."SGUSUARIO", t."CDTIPOATIVIDADE", $1
         FROM "USUARIO" u
         CROSS JOIN "TIPOATIVIDADE" t
        WHERE u."FGACTIVE" = 'S'
          AND (u."SGUSUARIO" = 'admin' OR lower(COALESCE(u."ENDEMAIL", '')) = 'admin@atlascargo.com')
          AND t."FGACTIVE" = 'S'
          AND TRIM(COALESCE(t."DSPROGRAMA", '')) LIKE 'estoque%'
          AND NOT EXISTS (
            SELECT 1 FROM "USUARIOATIVIDADE" ua
             WHERE ua."SGUSUARIO" = u."SGUSUARIO"
               AND ua."CDTIPOATIVIDADE" = t."CDTIPOATIVIDADE"
          )`,
      [TID]
    );
    out.permissoesNovas = perm.rowCount;

    await db.query('COMMIT');
  } catch (e) {
    try { await db.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    db.release();
  }

  try {
    const valor = require('../services/wms-estoque-valor.service');
    const hoje = new Date().toISOString().slice(0, 10);
    await valor.gravarSnapshotDiario(TID, out.donos.CLI01, hoje);
    out.snapshot = hoje;
  } catch (e) {
    out.snapshotErro = e.message;
  }

  const resumo = require('../services/wms-dashboard-resumo.service');
  out.painel = await resumo.obterResumoDashboard(TID);
  console.log(JSON.stringify(out, null, 2));
  await pool.end();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
