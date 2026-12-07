'use strict';

/**
 * Ambiente de demonstração (tenant demo).
 * Não altera linha nenhuma do tenant default.
 * Idempotente: pode rodar de novo.
 *
 * Uso: node scripts/seed_ambiente_demo.js
 */
require('dotenv').config();
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const TID = 'demo';
const SENHA = 'demo';

const pool = new Pool({
  host: process.env.DB_HOST || process.env.DB_SERVER,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
});

function chave(sufixo) {
  return ('7'.repeat(42) + String(sufixo)).slice(-44);
}

async function contagemReal(db) {
  const r = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM "CADASTROGERAL" WHERE "TENANT_ID" = 'default') AS cadastros,
       (SELECT COUNT(*)::int FROM "CADASTROGERAL" WHERE "TENANT_ID" = 'default' AND COALESCE("FGEMBARCADOR", 'N') = 'S') AS embarcadores,
       (SELECT COUNT(*)::int FROM "WMS_NFE_ENTRADA" WHERE "TENANT_ID" = 'default') AS entradas,
       (SELECT COUNT(*)::int FROM "WMS_NFE_SAIDA" WHERE "TENANT_ID" = 'default') AS saidas,
       (SELECT COUNT(*)::int FROM "WMS_CARGA_PROGRAMADA" WHERE "TENANT_ID" = 'default') AS cargas,
       (SELECT COUNT(*)::int FROM "USUARIO" WHERE COALESCE("TENANT_ID", 'default') = 'default') AS usuarios`
  );
  return r.rows[0];
}

async function garantirCadastro(db, spec) {
  const ja = await db.query(
    `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1 AND "CGCCPF" = $2`,
    [TID, spec.doc]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CDCADASTRO);
  const max = await db.query(`SELECT COALESCE(MAX("CDCADASTRO"), 0)::numeric AS m FROM "CADASTROGERAL"`);
  const id = Number(max.rows[0].m) + 1;
  await db.query(
    `INSERT INTO "CADASTROGERAL" (
       "CDCADASTRO", "CGCCPF", "RZSOCIAL", "NMFANTASIA", "FGFISICAJURIDICA",
       "NRCELULAR", "FGACTIVE", "FGTIPOCADASTRO",
       "FGCLIENTE", "FGEMBARCADOR", "FGTRANSPORTADOR", "FGMOTORISTA", "FGRASTREADO",
       "ENDERECO", "NRENDERECO", "BAIRRO", "TENANT_ID", "DHMAINTENANCE", "SGUSER", "SERVERORIG"
     ) VALUES (
       $1, $2, $3, $4, 'J',
       '00000000000', 'A', $5,
       $6, $7, $8, 'N', 'N',
       'Rua Teste', '123', 'Cidade Teste', $9, CURRENT_TIMESTAMP, 'demo', 'demo'
     )`,
    [id, spec.doc, spec.razao, spec.fantasia, spec.tipo, spec.cliente, spec.embarcador, spec.transportador, TID]
  );
  return id;
}

async function garantirDono(db, codigo, nome) {
  const ja = await db.query(
    `SELECT "CD_DONO" FROM "WMS_DONO_ESTOQUE" WHERE "TENANT_ID" = $1 AND LOWER(TRIM("CODIGO")) = LOWER($2)`,
    [TID, codigo]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CD_DONO);
  const r = await db.query(
    `INSERT INTO "WMS_DONO_ESTOQUE" ("TENANT_ID", "CODIGO", "NOME", "FGACTIVE", "SG_USER")
     VALUES ($1, $2, $3, 'S', 'demo')
     RETURNING "CD_DONO"`,
    [TID, codigo, nome]
  );
  return Number(r.rows[0].CD_DONO);
}

async function garantirProduto(db, cdDono, codigo, nome) {
  const ja = await db.query(
    `SELECT "CD_PRODUTO" FROM "WMS_PRODUTO_DONO"
      WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND LOWER(TRIM("CODIGO")) = LOWER($3)`,
    [TID, cdDono, codigo]
  );
  if (ja.rows[0]) return;
  await db.query(
    `INSERT INTO "WMS_PRODUTO_DONO"
       ("TENANT_ID", "CD_DONO", "CODIGO", "NOME", "UNIDADE", "ORIGEM_CADASTRO", "FGACTIVE", "SG_USER")
     VALUES ($1, $2::integer, $3, $4, 'UN', 'MANUAL', 'S', 'demo')`,
    [TID, cdDono, codigo, nome]
  );
}

async function garantirEndereco(db, cdCliente, chaveImport, ponto) {
  const ja = await db.query(
    `SELECT "CD_ENDERECO_ENTREGA" FROM "CADASTRO_ENDERECO_ENTREGA"
      WHERE "TENANT_ID" = $1 AND "CHAVE_IMPORT" = $2`,
    [TID, chaveImport]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CD_ENDERECO_ENTREGA);
  const r = await db.query(
    `INSERT INTO "CADASTRO_ENDERECO_ENTREGA"
       ("TENANT_ID", "CD_CLIENTE", "CHAVE_IMPORT", "DS_PONTO_ENTREGA", "UF_ENTREGA", "NM_MUNICIPIO",
        "LOGRADOURO", "NUMERO", "FGACTIVE", "SGUSER")
     VALUES ($1, $2::integer, $3, $4, 'PR', 'Cidade Teste', 'Rua Teste', '123', 'A', 'demo')
     RETURNING "CD_ENDERECO_ENTREGA"`,
    [TID, cdCliente, chaveImport, ponto]
  );
  return Number(r.rows[0].CD_ENDERECO_ENTREGA);
}

async function garantirEntrada(db, spec) {
  const ja = await db.query(
    `SELECT "CD_NFE" FROM "WMS_NFE_ENTRADA" WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE"::text) = $2`,
    [TID, spec.chave]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CD_NFE);
  const r = await db.query(
    `INSERT INTO "WMS_NFE_ENTRADA"
       ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO",
        "CNPJ_EMITENTE", "XNOME_EMIT", "CNPJ_DEST", "XNOME_DEST", "Q_ITENS", "LINHAS_JSON",
        "ST_RECEBIMENTO", "SG_USER")
     VALUES ($1, $2::integer, $3, $4, '1', CURRENT_TIMESTAMP,
             $5, $6, $7, $8, $9::integer, $10::jsonb,
             'ABERTA', 'demo')
     RETURNING "CD_NFE"`,
    [TID, spec.cdDono, spec.chave, spec.numero, spec.cnpjEmit, spec.emit, spec.cnpjDest, spec.dest, spec.qtd, JSON.stringify(spec.linhas)]
  );
  return Number(r.rows[0].CD_NFE);
}

async function garantirSaida(db, spec) {
  const ja = await db.query(
    `SELECT "CD_NFE_SAIDA" FROM "WMS_NFE_SAIDA" WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE"::text) = $2`,
    [TID, spec.chave]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CD_NFE_SAIDA);
  const r = await db.query(
    `INSERT INTO "WMS_NFE_SAIDA"
       ("TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO",
        "CNPJ_EMITENTE", "XNOME_EMIT", "CNPJ_DEST", "XNOME_DEST", "UF_DEST", "XMUN_DEST",
        "Q_ITENS", "LINHAS_JSON", "SG_USER")
     VALUES ($1, $2::integer, $3, $4, '1', CURRENT_TIMESTAMP,
             $5, $6, $7, $8, 'PR', 'Cidade Teste',
             0, '[]'::jsonb, 'demo')
     RETURNING "CD_NFE_SAIDA"`,
    [TID, spec.cdDono, spec.chave, spec.numero, spec.cnpjEmit, spec.emit, spec.cnpjDest, spec.dest]
  );
  return Number(r.rows[0].CD_NFE_SAIDA);
}

async function garantirLote(db, spec) {
  const ja = await db.query(
    `SELECT "CD_LOTE" FROM "WMS_CROSSDOCK_LOTE" WHERE "TENANT_ID" = $1 AND "CODIGO" = $2`,
    [TID, spec.codigo]
  );
  if (ja.rows[0]) {
    await db.query(
      `UPDATE "WMS_CROSSDOCK_LOTE"
          SET "NOME" = $3, "MODO_RECEBIMENTO" = $4, "CD_EMBARCADOR" = $5::numeric,
              "STATUS_CARGA" = $6, "FGACTIVE" = 'S',
              "PLACA" = $7, "MOTORISTA" = $8
        WHERE "CD_LOTE" = $1::integer AND "TENANT_ID" = $2`,
      [ja.rows[0].CD_LOTE, TID, spec.nome, spec.modo, spec.embarcador, spec.status, spec.placa, spec.motorista]
    );
    return Number(ja.rows[0].CD_LOTE);
  }
  const r = await db.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE"
       ("TENANT_ID", "CODIGO", "NOME", "FASE", "FGACTIVE", "SG_USER",
        "CD_EMBARCADOR", "MODO_RECEBIMENTO", "STATUS_CARGA", "PLACA", "MOTORISTA")
     VALUES ($1, $2, $3, 'RECEBIMENTO', 'S', 'demo', $4::numeric, $5, $6, $7, $8)
     RETURNING "CD_LOTE"`,
    [TID, spec.codigo, spec.nome, spec.embarcador, spec.modo, spec.status, spec.placa, spec.motorista]
  );
  return Number(r.rows[0].CD_LOTE);
}

async function ligarNota(db, cdLote, cdNfe) {
  await db.query(
    `INSERT INTO "WMS_CROSSDOCK_LOTE_NFE" ("CD_LOTE", "CD_NFE", "TENANT_ID", "SG_USER", "ST_CROSS", "FG_FISICA")
     VALUES ($1::integer, $2::integer, $3, 'demo', 'PENDENTE', 'N')
     ON CONFLICT ("CD_LOTE", "CD_NFE") DO NOTHING`,
    [cdLote, cdNfe, TID]
  );
}

async function garantirRomaneio(db, cdLote, nomeDest) {
  const ja = await db.query(
    `SELECT "CD_ROMANEIO" FROM "WMS_CROSSDOCK_ROMANEIO"
      WHERE "TENANT_ID" = $1 AND "CD_LOTE" = $2::integer AND "NOME_DEST" = $3
      ORDER BY "CD_ROMANEIO" LIMIT 1`,
    [TID, cdLote, nomeDest]
  );
  if (ja.rows[0]) return Number(ja.rows[0].CD_ROMANEIO);
  const r = await db.query(
    `INSERT INTO "WMS_CROSSDOCK_ROMANEIO"
       ("TENANT_ID", "CD_LOTE", "NOME_DEST", "ORIGEM", "SG_USER")
     VALUES ($1, $2::integer, $3, 'AUTO', 'demo')
     RETURNING "CD_ROMANEIO"`,
    [TID, cdLote, nomeDest]
  );
  return Number(r.rows[0].CD_ROMANEIO);
}

async function ligarRomaneioNota(db, cdRomaneio, cdNfe) {
  await db.query(
    `INSERT INTO "WMS_CROSSDOCK_ROMANEIO_NFE" ("CD_ROMANEIO", "CD_NFE", "TENANT_ID")
     VALUES ($1::integer, $2::integer, $3)
     ON CONFLICT ("TENANT_ID", "CD_NFE") DO NOTHING`,
    [cdRomaneio, cdNfe, TID]
  );
}

async function main() {
  const antes = await contagemReal(pool);
  const outro = await pool.query(
    `SELECT COALESCE("TENANT_ID", 'default') AS tid FROM "USUARIO" WHERE "SGUSUARIO" = 'demo'`
  );
  if (outro.rows[0] && String(outro.rows[0].tid) !== TID) {
    throw new Error('Já existe usuário demo fora do tenant de demonstração. Nada foi alterado.');
  }

  const hash = await bcrypt.hash(SENHA, 10);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');

    await db.query(
      `INSERT INTO "SAAS_CLIENTE_CONTRATANTE" ("TENANT_ID", "NM_CLIENTE", "CD_PLANO", "FGACTIVE")
       VALUES ($1, 'Demonstração', 1, 'S')
       ON CONFLICT ("TENANT_ID") DO UPDATE
         SET "NM_CLIENTE" = 'Demonstração', "FGACTIVE" = 'S'
       WHERE "SAAS_CLIENTE_CONTRATANTE"."TENANT_ID" = $1`,
      [TID]
    );
    await db.query(
      `INSERT INTO "SAAS_TENANT_MODULO" ("TENANT_ID", "CODIGO_MODULO", "FG_HABILITADO")
       SELECT $1, m."CODIGO_MODULO", m."FG_HABILITADO"
         FROM "SAAS_TENANT_MODULO" m
        WHERE m."TENANT_ID" = 'default'
       ON CONFLICT ("TENANT_ID", "CODIGO_MODULO") DO NOTHING`,
      [TID]
    );

    const cliente01 = await garantirCadastro(db, {
      doc: '00000000000101',
      razao: 'Cliente 01',
      fantasia: 'Embarcador 01',
      tipo: 'E',
      cliente: 'S',
      embarcador: 'S',
      transportador: 'N',
    });
    const cliente02 = await garantirCadastro(db, {
      doc: '00000000000102',
      razao: 'Cliente 02',
      fantasia: null,
      tipo: 'E',
      cliente: 'S',
      embarcador: 'N',
      transportador: 'N',
    });
    await garantirCadastro(db, {
      doc: '00000000000103',
      razao: 'Transportadora 01',
      fantasia: null,
      tipo: 'T',
      cliente: 'N',
      embarcador: 'N',
      transportador: 'S',
    });

    const dono01 = await garantirDono(db, 'CLI01', 'Cliente 01');
    const dono02 = await garantirDono(db, 'CLI02', 'Cliente 02');
    await garantirProduto(db, dono01, 'SKU 001', 'Produto Teste 001');
    await garantirProduto(db, dono01, 'SKU 002', 'Produto Teste 002');
    await garantirProduto(db, dono02, 'SKU 001', 'Produto Teste 001');
    await garantirProduto(db, dono02, 'SKU 002', 'Produto Teste 002');

    await garantirEndereco(db, cliente01, 'demo-dest-01', 'Destinatário 01');
    await garantirEndereco(db, cliente01, 'demo-dest-02', 'Destinatário 02');

    const linha1 = [{ cProd: 'SKU 001', xProd: 'Produto Teste 001', uCom: 'UN', qCom: '1' }];
    const nf1 = await garantirEntrada(db, {
      cdDono: dono01, chave: chave('01'), numero: '000001',
      cnpjEmit: '00000000000101', emit: 'Cliente 01',
      cnpjDest: '00000000000101', dest: 'Destinatário 01',
      qtd: 1, linhas: linha1,
    });
    const nf2 = await garantirEntrada(db, {
      cdDono: dono01, chave: chave('02'), numero: '000002',
      cnpjEmit: '00000000000101', emit: 'Cliente 01',
      cnpjDest: '00000000000101', dest: 'Destinatário 01',
      qtd: 1, linhas: linha1,
    });
    const nf3 = await garantirEntrada(db, {
      cdDono: dono01, chave: chave('03'), numero: '000003',
      cnpjEmit: '00000000000101', emit: 'Cliente 01',
      cnpjDest: '00000000000101', dest: 'Destinatário 02',
      qtd: 2,
      linhas: [
        { cProd: 'SKU 001', xProd: 'Produto Teste 001', uCom: 'UN', qCom: '100' },
        { cProd: 'SKU 002', xProd: 'Produto Teste 002', uCom: 'UN', qCom: '50' },
      ],
    });

    await garantirSaida(db, {
      cdDono: dono01, chave: chave('11'), numero: '000011',
      cnpjEmit: '00000000000101', emit: 'Cliente 01',
      cnpjDest: '00000000000101', dest: 'Destinatário 01',
    });
    await garantirSaida(db, {
      cdDono: dono02, chave: chave('12'), numero: '000012',
      cnpjEmit: '00000000000102', emit: 'Cliente 02',
      cnpjDest: '00000000000102', dest: 'Destinatário 02',
    });

    const lote1 = await garantirLote(db, {
      codigo: 'DEMO-01', nome: 'Carga DEMO 01', modo: 'POR_NF',
      embarcador: cliente01, status: 'RECEBIDA',
      placa: 'TST0A01', motorista: 'Motorista teste',
    });
    const lote2 = await garantirLote(db, {
      codigo: 'DEMO-02', nome: 'Carga DEMO 02', modo: 'BLOCADO_SKU',
      embarcador: cliente01, status: 'CONFERIDA',
      placa: 'TST0A02', motorista: 'Motorista teste',
    });
    await ligarNota(db, lote1, nf1);
    await ligarNota(db, lote1, nf2);
    await ligarNota(db, lote2, nf3);
    await db.query(
      `INSERT INTO "WMS_CROSSDOCK_CONF_SKU" ("CD_LOTE", "TENANT_ID", "CPROD", "QTD_CONFERIDA")
       VALUES ($1::integer, $2, 'SKU 001', 100), ($1::integer, $2, 'SKU 002', 50)
       ON CONFLICT ("CD_LOTE", "CPROD") DO UPDATE SET "QTD_CONFERIDA" = EXCLUDED."QTD_CONFERIDA"`,
      [lote2, TID]
    );

    const rom = await garantirRomaneio(db, lote1, 'Destinatário 01');
    await ligarRomaneioNota(db, rom, nf1);
    await ligarRomaneioNota(db, rom, nf2);

    const cargaJa = await db.query(
      `SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA"
        WHERE "TENANT_ID" = $1 AND "NM_DESCRICAO" = 'Carga DEMO 01' AND COALESCE("OBS", '') = 'DEMO-PROGRAMADA'`,
      [TID]
    );
    let cdCarga;
    if (cargaJa.rows[0]) cdCarga = Number(cargaJa.rows[0].CD_CARGA);
    else {
      const ins = await db.query(
        `INSERT INTO "WMS_CARGA_PROGRAMADA"
           ("TENANT_ID", "CD_DONO", "NM_DESCRICAO", "ST_CARGA", "SG_USER", "OBS")
         VALUES ($1, $2::integer, 'Carga DEMO 01', 'RASCUNHO', 'demo', 'DEMO-PROGRAMADA')
         RETURNING "CD_CARGA"`,
        [TID, dono01]
      );
      cdCarga = Number(ins.rows[0].CD_CARGA);
    }
    await db.query(
      `INSERT INTO "WMS_CARGA_PROGRAMADA_ROMANEIO" ("CD_CARGA", "CD_ROMANEIO", "TENANT_ID")
       VALUES ($1::integer, $2::integer, $3)
       ON CONFLICT ("CD_CARGA", "CD_ROMANEIO") DO NOTHING`,
      [cdCarga, rom, TID]
    );
    const expedida = await db.query(
      `SELECT 1 FROM "WMS_EXPEDICAO_CARGA" WHERE "CD_CARGA" = $1::integer AND "TENANT_ID" = $2 AND "ST_EXPEDICAO" = 'EXPEDIDA'`,
      [cdCarga, TID]
    );
    if (expedida.rows[0]) throw new Error('A carga de demonstração já estava com saída confirmada.');

    await db.query(
      `INSERT INTO "USUARIO" ("SGUSUARIO", "CDCADASTRO", "NMUSUARIO", "ENDEMAIL", "SENHA", "FGACTIVE", "TENANT_ID")
       VALUES ('demo', $1::numeric, 'Demonstração', 'demo@local', $2, 'S', $3)
       ON CONFLICT ("SGUSUARIO") DO UPDATE
         SET "SENHA" = EXCLUDED."SENHA",
             "NMUSUARIO" = 'Demonstração',
             "ENDEMAIL" = 'demo@local',
             "FGACTIVE" = 'S',
             "TENANT_ID" = $3,
             "CDCADASTRO" = EXCLUDED."CDCADASTRO"
       WHERE "USUARIO"."TENANT_ID" = $3`,
      [cliente01, hash, TID]
    );
    await db.query(
      `INSERT INTO "USUARIOATIVIDADE" ("SGUSUARIO", "CDTIPOATIVIDADE", "TENANT_ID")
       SELECT 'demo', ua."CDTIPOATIVIDADE", $1
         FROM "USUARIOATIVIDADE" ua
         JOIN "TIPOATIVIDADE" t ON t."CDTIPOATIVIDADE" = ua."CDTIPOATIVIDADE"
        WHERE ua."SGUSUARIO" = 'admin'
          AND (
            t."DSPROGRAMA" ILIKE 'estoque-%'
            OR t."DSPROGRAMA" ILIKE 'wms-%'
            OR TRIM(t."DSPROGRAMA") = 'gerenciar-cadastro-geral'
          )
       ON CONFLICT ("SGUSUARIO", "CDTIPOATIVIDADE") DO NOTHING`,
      [TID]
    );

    await db.query('COMMIT');
  } catch (e) {
    try { await db.query('ROLLBACK'); } catch (e2) { /* ignore */ }
    throw e;
  } finally {
    db.release();
  }

  const depois = await contagemReal(pool);
  const iguais = JSON.stringify(antes) === JSON.stringify(depois);
  if (!iguais) {
    throw new Error('A contagem do tenant default mudou. Revise antes de usar a demonstração.');
  }
  const demo = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM "CADASTROGERAL" WHERE "TENANT_ID" = $1) AS cadastros,
       (SELECT COUNT(*)::int FROM "WMS_CROSSDOCK_LOTE" WHERE "TENANT_ID" = $1 AND "FGACTIVE" = 'S') AS cargas,
       (SELECT COUNT(*)::int FROM "WMS_CARGA_PROGRAMADA" WHERE "TENANT_ID" = $1) AS programadas,
       (SELECT COUNT(*)::int FROM "USUARIOATIVIDADE" WHERE "SGUSUARIO" = 'demo') AS menus`,
    [TID]
  );
  console.log(JSON.stringify({ tenant: TID, defaultInalterado: true, demo: demo.rows[0] }));
  await pool.end();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
