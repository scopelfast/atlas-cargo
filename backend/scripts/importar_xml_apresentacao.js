'use strict';

/**
 * Gera e grava, no tenant default, a NF-e de entrada, o espelho de separação
 * e a NF-e de saída da apresentação. Usa as mesmas funções da tela.
 * Pode rodar de novo: não duplica chave, espelho nem carga.
 *
 * Uso: node scripts/importar_xml_apresentacao.js
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const { parseNfeXml } = require('../services/wms-nfe-xml-parse.service');
const { buildChaveImport } = require('../services/cadastro-endereco-entrega-import.service');
const recebimento = require('../controllers/wms-recebimento.controller');
const separacao = require('../controllers/wms-separacao.controller');
const carga = require('../controllers/wms-carga.controller');
const crossdock = require('../services/wms-crossdock.service');
const { provisionarEnderecoEntregaDaNf } = require('../services/cadastro-endereco-entrega-provision.service');
const ocupacao = require('../services/wms-ocupacao-endereco.service');

const TID = 'default';
const SG = 'admin';
const DIR = path.join(__dirname, '..', '..', 'docs', 'xml-apresentacao');

function dvCnpj(base12) {
  function calc(base, factorStart) {
    let sum = 0;
    let factor = factorStart;
    for (let i = 0; i < base.length; i++) {
      sum += Number(base[i]) * factor;
      factor = factor === 2 ? 9 : factor - 1;
    }
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  }
  const d1 = calc(base12, 5);
  const d2 = calc(base12 + String(d1), 6);
  return base12 + String(d1) + String(d2);
}

function dvChave(ch43) {
  let peso = 2;
  let soma = 0;
  for (let i = ch43.length - 1; i >= 0; i--) {
    soma += Number(ch43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const mod = soma % 11;
  return ch43 + String(mod < 2 ? 0 : 11 - mod);
}

function montarChave(cnpjEmit, nNF, cNF) {
  const ch43 =
    '41' +
    '2612' +
    cnpjEmit +
    '55' +
    '001' +
    String(nNF).padStart(9, '0') +
    '1' +
    String(cNF).padStart(8, '0');
  if (ch43.length !== 43) throw new Error('Chave com ' + ch43.length + ' dígitos.');
  return dvChave(ch43);
}

function fix(s, n) {
  return (String(s == null ? '' : s) + ' '.repeat(n)).slice(0, n);
}

function put1(line, inicio, tam, val) {
  const s = fix(val, tam);
  for (let i = 0; i < tam; i++) line[inicio - 1 + i] = s[i];
}

function xmlNfe(opts) {
  const dets = opts.itens
    .map((it, i) => {
      return (
        '      <det nItem="' +
        (i + 1) +
        '"><prod>' +
        '<cProd>' +
        it.cProd +
        '</cProd>' +
        '<cEAN>' +
        it.cEAN +
        '</cEAN>' +
        '<xProd>' +
        it.xProd +
        '</xProd>' +
        '<CFOP>' +
        it.cfop +
        '</CFOP>' +
        '<uCom>UN</uCom><qCom>' +
        it.qCom +
        '</qCom><vUnCom>' +
        it.vUnCom +
        '</vUnCom><vProd>' +
        it.vProd +
        '</vProd>' +
        (it.xPed ? '<xPed>' + it.xPed + '</xPed>' : '') +
        '</prod></det>'
      );
    })
    .join('');
  const entrega = opts.entrega
    ? '<entrega><CNPJ>' +
      opts.entrega.cnpj +
      '</CNPJ><xNome>' +
      opts.entrega.nome +
      '</xNome><xLgr>' +
      opts.entrega.lgr +
      '</xLgr><nro>' +
      opts.entrega.nro +
      '</nro><xBairro>' +
      opts.entrega.bairro +
      '</xBairro><xMun>' +
      opts.entrega.mun +
      '</xMun><UF>' +
      opts.entrega.uf +
      '</UF><CEP>' +
      opts.entrega.cep +
      '</CEP></entrega>'
    : '';
  const sai = opts.dhSaida ? '<dhSaiEnt>' + opts.dhSaida + '</dhSaiEnt>' : '';
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<nfeProc versao="4.00"><NFe><infNFe Id="NFe' +
    opts.chave +
    '" versao="4.00"><ide>' +
    '<cUF>41</cUF><natOp>' +
    opts.natOp +
    '</natOp><mod>55</mod><serie>1</serie><nNF>' +
    opts.nNF +
    '</nNF><dhEmi>2026-12-06T10:00:00-03:00</dhEmi>' +
    sai +
    '<tpNF>' +
    opts.tpNF +
    '</tpNF></ide>' +
    '<emit><CNPJ>' +
    opts.emit.cnpj +
    '</CNPJ><xNome>' +
    opts.emit.nome +
    '</xNome><enderEmit><xMun>Cidade Teste</xMun><UF>PR</UF></enderEmit></emit>' +
    '<dest><CNPJ>' +
    opts.dest.cnpj +
    '</CNPJ><xNome>' +
    opts.dest.nome +
    '</xNome><enderDest><xLgr>' +
    opts.dest.lgr +
    '</xLgr><nro>' +
    opts.dest.nro +
    '</nro><xBairro>' +
    opts.dest.bairro +
    '</xBairro><xMun>' +
    opts.dest.mun +
    '</xMun><UF>' +
    opts.dest.uf +
    '</UF><CEP>' +
    opts.dest.cep +
    '</CEP></enderDest></dest>' +
    entrega +
    dets +
    '<total><ICMSTot><vNF>' +
    opts.vNF +
    '</vNF></ICMSTot></total>' +
    '</infNFe></NFe></nfeProc>\n'
  );
}

function espelho(cnpjCli, cnpjDest) {
  const t1 = ('1' + fix(cnpjCli, 14) + fix('Cliente 01', 50) + fix('061226', 6)).split('');
  const t2 = ' '.repeat(292).split('');
  t2[0] = '2';
  put1(t2, 2, 10, 'DEST01');
  put1(t2, 12, 50, 'Destinatario 01');
  put1(t2, 62, 50, 'Rua Teste, 200');
  put1(t2, 112, 20, 'Cidade Teste');
  put1(t2, 132, 9, '80010000');
  put1(t2, 141, 25, 'Cidade Teste');
  put1(t2, 166, 2, 'PR');
  put1(t2, 168, 10, '900001');
  put1(t2, 178, 6, '061226');
  put1(t2, 251, 14, cnpjDest);
  const t3 = ' '.repeat(149).split('');
  t3[0] = '3';
  const desc = fix('Produto Teste 001', 50);
  for (let i = 0; i < 50; i++) t3[11 + i] = desc[i];
  const cod = fix('OL-001', 10);
  for (let i = 0; i < 10; i++) t3[109 + i] = cod[i];
  const qt = '0000000006';
  for (let i = 0; i < 10; i++) t3[129 + i] = qt[i];
  return t1.join('') + '\r\n' + t2.join('') + '\r\n' + t3.join('') + '\r\n';
}

function resposta() {
  const r = { statusCode: 200, body: null };
  r.status = (c) => {
    r.statusCode = c;
    return r;
  };
  r.json = (b) => {
    r.body = b;
    return r;
  };
  return r;
}

function pedido(extra) {
  return Object.assign(
    {
      tenantId: TID,
      headers: { 'user-login': SG },
      body: {},
      params: {},
    },
    extra
  );
}

async function main() {
  const db = await pool.query('SELECT current_database() AS d');
  if (String(db.rows[0].d) !== 'atlas_cargo_prd') throw new Error('Banco inesperado.');

  const cli = dvCnpj('000000000001');
  const forn = dvCnpj('000000000002');
  const dest = dvCnpj('000000000003');
  const cli2 = dvCnpj('000000000004');
  const chaveEnt = montarChave(forn, 301, 301);
  const chaveSai = montarChave(cli, 401, 401);

  const endEntrega = {
    cnpj: dest,
    nome: 'Destinatário 01',
    lgr: 'Rua Teste',
    nro: '200',
    bairro: 'Cidade Teste',
    mun: 'Cidade Teste',
    uf: 'PR',
    cep: '80010000',
  };

  const xmlEnt = xmlNfe({
    chave: chaveEnt,
    nNF: '301',
    natOp: 'Entrada para estoque de terceiro',
    tpNF: '0',
    emit: { cnpj: forn, nome: 'Fornecedor 01' },
    dest: { cnpj: cli, nome: 'Cliente 01', lgr: 'Rua Teste', nro: '123', bairro: 'Cidade Teste', mun: 'Cidade Teste', uf: 'PR', cep: '80000000' },
    vNF: '696.00',
    itens: [
      { cProd: 'SKU 001', cEAN: '7890000000001', xProd: 'Produto Teste 001', cfop: '1102', qCom: '48.0000', vUnCom: '12.50', vProd: '600.00' },
      { cProd: 'SKU 002', cEAN: '7890000000002', xProd: 'Produto Teste 002', cfop: '1102', qCom: '12.0000', vUnCom: '8.00', vProd: '96.00' },
    ],
  });
  const xmlSai = xmlNfe({
    chave: chaveSai,
    nNF: '401',
    natOp: 'Saida de mercadoria',
    tpNF: '1',
    dhSaida: '2026-12-06T18:00:00-03:00',
    emit: { cnpj: cli, nome: 'Cliente 01' },
    dest: { cnpj: dest, nome: 'Destinatário 01', lgr: 'Rua Teste', nro: '200', bairro: 'Cidade Teste', mun: 'Cidade Teste', uf: 'PR', cep: '80010000' },
    entrega: endEntrega,
    vNF: '75.00',
    itens: [
      { cProd: 'SKU 001', cEAN: '7890000000001', xProd: 'Produto Teste 001', cfop: '5102', qCom: '6.0000', vUnCom: '12.50', vProd: '75.00', xPed: '900001' },
    ],
  });
  const txt = espelho(cli, dest);

  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'nfe-entrada-000301.xml'), xmlEnt, 'utf8');
  fs.writeFileSync(path.join(DIR, 'nfe-saida-000401.xml'), xmlSai, 'utf8');
  fs.writeFileSync(path.join(DIR, 'espelho-separacao-900001.txt'), txt, 'utf8');

  const parsedEnt = parseNfeXml(xmlEnt);
  const parsedSai = parseNfeXml(xmlSai);
  if (parsedEnt.err || parsedSai.err) throw new Error(parsedEnt.err || parsedSai.err);
  if (parsedEnt.ok.chave !== chaveEnt || parsedSai.ok.chave !== chaveSai) {
    throw new Error('A chave lida do XML não bate com a chave gerada.');
  }

  await pool.query(
    `UPDATE "WMS_DONO_ESTOQUE" SET "CGC" = $2 WHERE "TENANT_ID" = $1 AND "CODIGO" = 'CLI01'`,
    [TID, cli]
  );
  await pool.query(
    `UPDATE "WMS_DONO_ESTOQUE" SET "CGC" = $2 WHERE "TENANT_ID" = $1 AND "CODIGO" = 'CLI02'`,
    [TID, cli2]
  );
  await pool.query(
    `UPDATE "CADASTROGERAL"
        SET "CGCCPF" = $2, "FGUNIDADENEGOCIO" = 'S', "FGEMBARCADOR" = 'S', "FGACTIVE" = 'A',
            "LATITUDE" = -25.50, "LONGITUDE" = -49.25
      WHERE "TENANT_ID" = $1 AND "RZSOCIAL" = 'Cliente 01'`,
    [TID, cli]
  );

  let destCad = await pool.query(
    `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1 AND regexp_replace(COALESCE("CGCCPF", ''), '\\D', '', 'g') = $2`,
    [TID, dest]
  );
  let cdDest;
  if (destCad.rows[0]) cdDest = Number(destCad.rows[0].CDCADASTRO);
  else {
    const max = await pool.query(`SELECT COALESCE(MAX("CDCADASTRO"), 0)::numeric + 1 AS m FROM "CADASTROGERAL"`);
    cdDest = Number(max.rows[0].m);
    await pool.query(
      `INSERT INTO "CADASTROGERAL" (
         "CDCADASTRO", "CGCCPF", "RZSOCIAL", "FGFISICAJURIDICA", "NRCELULAR", "FGACTIVE",
         "FGTIPOCADASTRO", "FGCLIENTE", "FGEMBARCADOR", "FGTRANSPORTADOR", "FGMOTORISTA",
         "ENDERECO", "NRENDERECO", "BAIRRO", "TENANT_ID", "DHMAINTENANCE", "SGUSER", "SERVERORIG"
       ) VALUES ($1, $2, 'Destinatário 01', 'J', '00000000000', 'A', 'C', 'S', 'N', 'N', 'N',
                 'Rua Teste', '200', 'Cidade Teste', $3, CURRENT_TIMESTAMP, $4, 'apresentacao')`,
      [cdDest, dest, TID, SG]
    );
  }

  const chaveEnd = buildChaveImport(TID, dest, 'Destinatário 01', 'Rua Teste', '200', '80010000');
  const endJa = await pool.query(
    `SELECT "CD_ENDERECO_ENTREGA" FROM "CADASTRO_ENDERECO_ENTREGA"
      WHERE "TENANT_ID" = $1 AND "CHAVE_IMPORT" = $2`,
    [TID, chaveEnd]
  );
  if (!endJa.rows[0]) {
    await pool.query(
      `INSERT INTO "CADASTRO_ENDERECO_ENTREGA" (
         "TENANT_ID", "CD_CLIENTE", "CHAVE_IMPORT", "DS_PONTO_ENTREGA", "UF_ENTREGA", "NM_MUNICIPIO",
         "CEP", "LOGRADOURO", "NUMERO", "LATITUDE", "LONGITUDE", "NR_ROTA", "FGACTIVE", "SGUSER", "ST_COMPLETUDE"
       ) VALUES ($1, $2::integer, $3, 'Destinatário 01', 'PR', 'Cidade Teste',
                 '80010000', 'Rua Teste', '200', -25.52, -49.27, 1, 'A', $4, 'COMPLETO')`,
      [TID, cdDest, chaveEnd, SG]
    );
  } else {
    await pool.query(
      `UPDATE "CADASTRO_ENDERECO_ENTREGA"
          SET "LATITUDE" = -25.52, "LONGITUDE" = -49.27, "NR_ROTA" = 1, "ST_COMPLETUDE" = 'COMPLETO', "FGACTIVE" = 'A'
        WHERE "CD_ENDERECO_ENTREGA" = $1::integer`,
      [endJa.rows[0].CD_ENDERECO_ENTREGA]
    );
  }

  const dono = await pool.query(
    `SELECT "CD_DONO" FROM "WMS_DONO_ESTOQUE" WHERE "TENANT_ID" = $1 AND "CODIGO" = 'CLI01'`,
    [TID]
  );
  const cdDono = Number(dono.rows[0].CD_DONO);
  const prod = await pool.query(
    `SELECT "CODIGO", "CD_PRODUTO" FROM "WMS_PRODUTO_DONO"
      WHERE "TENANT_ID" = $1 AND "CD_DONO" = $2::integer AND "CODIGO" IN ('SKU 001', 'SKU 002')`,
    [TID, cdDono]
  );
  const cdSku = {};
  for (const row of prod.rows) cdSku[row.CODIGO] = Number(row.CD_PRODUTO);

  let nfEnt = await pool.query(
    `SELECT "CD_NFE", "ST_RECEBIMENTO" FROM "WMS_NFE_ENTRADA"
      WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE") = $2`,
    [TID, chaveEnt]
  );
  if (!nfEnt.rows[0]) {
    const d = parsedEnt.ok;
    const ins = await pool.query(
      `INSERT INTO "WMS_NFE_ENTRADA" (
         "TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO",
         "CNPJ_EMITENTE", "XNOME_EMIT", "CNPJ_DEST", "XNOME_DEST", "Q_ITENS", "LINHAS_JSON", "SG_USER"
       ) VALUES ($1, $2::integer, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
       RETURNING "CD_NFE", "ST_RECEBIMENTO"`,
      [
        TID, cdDono, d.chave, d.numero_nf, d.serie, d.dh_emissao,
        d.cnpj_emitente, d.xnome_emit, d.cnpj_dest, d.xnome_dest, d.q_itens,
        JSON.stringify(d.linhas_json), SG,
      ]
    );
    nfEnt = ins;
  }
  const cdNfeEnt = Number(nfEnt.rows[0].CD_NFE);

  const lote = await pool.query(
    `SELECT "CD_LOTE" FROM "WMS_CROSSDOCK_LOTE"
      WHERE "TENANT_ID" = $1 AND "CODIGO" = 'APRES-01' AND "FGACTIVE" = 'S'`,
    [TID]
  );
  let vinculo = null;
  if (lote.rows[0]) {
    try {
      vinculo = await crossdock.vincularNfes(TID, SG, Number(lote.rows[0].CD_LOTE), [cdNfeEnt]);
    } catch (e) {
      vinculo = { aviso: e.message };
    }
  }

  const stEnt = String(nfEnt.rows[0].ST_RECEBIMENTO || 'ABERTA').toUpperCase();
  let conferencia = null;
  if (stEnt !== 'ENCERRADA') {
    const itens = [
      { nItem: '1', codigoProduto: 'SKU 001', lote: 'PALETE-01', validade: '2027-12-31', qtdRecebida: '48' },
      { nItem: '2', codigoProduto: 'SKU 002', lote: 'PALETE-02', validade: '2027-12-31', qtdRecebida: '12' },
    ];
    const rSalva = resposta();
    await recebimento.salvarConferencia(
      pedido({ params: { cdNfe: String(cdNfeEnt) }, body: { itens } }),
      rSalva
    );
    const rEnc = resposta();
    await recebimento.encerrarRecebimento(
      pedido({
        params: { cdNfe: String(cdNfeEnt) },
        body: { itens, nmConferente: 'Conferente 01', dtRecebimento: '2026-12-06' },
      }),
      rEnc
    );
    conferencia = { salvar: rSalva.statusCode, salvarBody: rSalva.body, encerrar: rEnc.statusCode, encerrarBody: rEnc.body };
    if (rEnc.statusCode >= 400) {
      console.log(JSON.stringify({ etapa: 'encerrar', conferencia, cdNfeEnt }, null, 2));
      throw new Error('Encerrar recebimento falhou.');
    }
  }

  const livres = await pool.query(
    `SELECT e."CD_ENDERECO"
       FROM "WMS_ENDERECO" e
      WHERE e."TENANT_ID" = $1
        AND COALESCE(e."FGACTIVE", 'S') <> 'N'
        AND NOT EXISTS (
          SELECT 1 FROM "WMS_OCUPACAO_ENDERECO" o
           WHERE o."CD_ENDERECO" = e."CD_ENDERECO" AND o."QTD" > 0
        )
      ORDER BY e."CD_ENDERECO"
      LIMIT 2`,
    [TID]
  );
  const alocacoes = [];
  const pares = [
    { cod: 'SKU 001', qtd: 48, lote: 'PALETE-01', end: livres.rows[0] },
    { cod: 'SKU 002', qtd: 12, lote: 'PALETE-02', end: livres.rows[1] },
  ];
  for (const p of pares) {
    if (!p.end || !cdSku[p.cod]) {
      alocacoes.push({ cod: p.cod, aviso: 'Sem endereço livre.' });
      continue;
    }
    const r = await ocupacao.alocar(TID, SG, {
      CD_DONO: cdDono,
      CD_PRODUTO: cdSku[p.cod],
      CD_ENDERECO: Number(p.end.CD_ENDERECO),
      QTD: p.qtd,
      LOTE: p.lote,
      VALIDADE: '2027-12-31',
      IDEMPOTENCY_KEY: 'APRES|XML|ALOC|' + p.cod,
      REF_CD_NFE: cdNfeEnt,
      MOTIVO: 'Acondicionamento da NF 000301',
    });
    alocacoes.push({ cod: p.cod, endereco: Number(p.end.CD_ENDERECO), resultado: r.err || r.ok || r });
  }

  const oplJa = await pool.query(
    `SELECT "CD_OPL_ARQUIVO" FROM "WMS_OPL_ARQUIVO"
      WHERE "TENANT_ID" = $1 AND "NM_ARQUIVO" = 'espelho-separacao-900001.txt'`,
    [TID]
  );
  let opl;
  if (oplJa.rows[0]) opl = { CD_OPL_ARQUIVO: Number(oplJa.rows[0].CD_OPL_ARQUIVO), jaExistia: true };
  else {
    const rOpl = resposta();
    await separacao.importarOplTxt(
      pedido({
        file: { buffer: Buffer.from(txt, 'utf8'), originalname: 'espelho-separacao-900001.txt' },
        body: { CD_DONO: String(cdDono) },
      }),
      rOpl
    );
    opl = { status: rOpl.statusCode, body: rOpl.body };
    if (rOpl.statusCode >= 400) throw new Error('Espelho não importou: ' + JSON.stringify(rOpl.body));
  }

  let nfSai = await pool.query(
    `SELECT "CD_NFE_SAIDA" FROM "WMS_NFE_SAIDA" WHERE "TENANT_ID" = $1 AND trim("CHAVE_NFE") = $2`,
    [TID, chaveSai]
  );
  let enderecoEntrega = null;
  if (!nfSai.rows[0]) {
    const d = parsedSai.ok;
    const ins = await pool.query(
      `INSERT INTO "WMS_NFE_SAIDA" (
         "TENANT_ID", "CD_DONO", "CHAVE_NFE", "NUMERO_NF", "SERIE", "DH_EMISSAO", "DH_SAIDA",
         "CNPJ_EMITENTE", "XNOME_EMIT", "XMUN_EMIT", "UF_EMIT", "CNPJ_DEST", "XNOME_DEST",
         "CNPJ_ENTREGA", "XNOME_ENTREGA",
         "XLGR_DEST", "NRO_DEST", "XCPL_DEST", "XBAIRRO_DEST", "XMUN_DEST", "UF_DEST", "CEP_DEST",
         "Q_ITENS", "LINHAS_JSON", "SG_USER", "VNF_TOTAL"
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25,$26)
       RETURNING "CD_NFE_SAIDA"`,
      [
        TID, cdDono, d.chave, d.numero_nf, d.serie, d.dh_emissao, d.dh_saida,
        d.cnpj_emitente, d.xnome_emit, d.xmun_emit, d.uf_emit, d.cnpj_dest, d.xnome_dest,
        d.cnpj_entrega, d.xnome_entrega,
        d.xlgr_dest, d.nro_dest, d.xcpl_dest, d.xbairro_dest, d.xmun_dest, d.uf_dest, d.cep_dest,
        d.q_itens, JSON.stringify(d.linhas_json), SG, d.vnf_total,
      ]
    );
    nfSai = ins;
    enderecoEntrega = await provisionarEnderecoEntregaDaNf(pool, TID, { ...d, CD_DONO: cdDono }, SG);
  }
  const cdNfeSai = Number(nfSai.rows[0].CD_NFE_SAIDA);

  let cargaRow = await pool.query(
    `SELECT "CD_CARGA" FROM "WMS_CARGA_PROGRAMADA" WHERE "TENANT_ID" = $1 AND "OBS" = 'XML-APRES'`,
    [TID]
  );
  let cdCarga;
  if (cargaRow.rows[0]) cdCarga = Number(cargaRow.rows[0].CD_CARGA);
  else {
    const rC = resposta();
    await carga.criarCarga(
      pedido({
        body: { CD_DONO: cdDono, NM_DESCRICAO: 'Carga XML 01', OBS: 'XML-APRES' },
      }),
      rC
    );
    if (rC.statusCode >= 400) throw new Error('Carga não criou: ' + JSON.stringify(rC.body));
    cdCarga = Number(rC.body.CD_CARGA);
  }
  const jaNf = await pool.query(
    `SELECT 1 FROM "WMS_CARGA_PROGRAMADA_NFE" WHERE "CD_NFE_SAIDA" = $1::integer`,
    [cdNfeSai]
  );
  let ligacao = null;
  if (!jaNf.rows[0]) {
    const rL = resposta();
    await carga.adicionarNfeCarga(
      pedido({ params: { cdCarga: String(cdCarga) }, body: { cdNfeSaida: cdNfeSai } }),
      rL
    );
    ligacao = { status: rL.statusCode, body: rL.body };
    if (rL.statusCode >= 400) throw new Error('NF não entrou na carga: ' + JSON.stringify(rL.body));
  }

  const dEnt = parsedEnt.ok;
  const dSai = parsedSai.ok;
  await pool.query(
    `UPDATE "WMS_NFE_ENTRADA"
        SET "CNPJ_EMITENTE" = $3, "CNPJ_DEST" = $4, "XNOME_EMIT" = $5, "XNOME_DEST" = $6
      WHERE "TENANT_ID" = $1 AND "CD_NFE" = $2::integer`,
    [TID, cdNfeEnt, dEnt.cnpj_emitente, dEnt.cnpj_dest, dEnt.xnome_emit, dEnt.xnome_dest]
  );
  await pool.query(
    `UPDATE "WMS_NFE_SAIDA"
        SET "CNPJ_EMITENTE" = $3, "CNPJ_DEST" = $4, "CNPJ_ENTREGA" = $5,
            "XNOME_EMIT" = $6, "XNOME_DEST" = $7, "XNOME_ENTREGA" = $8
      WHERE "TENANT_ID" = $1 AND "CD_NFE_SAIDA" = $2::integer`,
    [TID, cdNfeSai, dSai.cnpj_emitente, dSai.cnpj_dest, dSai.cnpj_entrega, dSai.xnome_emit, dSai.xnome_dest, dSai.xnome_entrega]
  );

  const un = await pool.query(
    `SELECT "CDCADASTRO" FROM "CADASTROGERAL"
      WHERE "TENANT_ID" = $1 AND "RZSOCIAL" = 'Cliente 01' AND "FGUNIDADENEGOCIO" = 'S'
      LIMIT 1`,
    [TID]
  );
  let rota = null;
  const rotaJa = await pool.query(
    `SELECT "CD_ROTA_OPER", "ST_ROTA" FROM "WMS_CARGA_ROTA_OPERACIONAL"
      WHERE "TENANT_ID" = $1 AND "CD_CARGA" = $2::integer AND "ST_ROTA" = 'CALCULADA'
      LIMIT 1`,
    [TID, cdCarga]
  );
  if (rotaJa.rows[0]) rota = { jaExistia: true, CD_ROTA_OPER: Number(rotaJa.rows[0].CD_ROTA_OPER) };
  else if (un.rows[0]) {
    const rR = resposta();
    await carga.calcularSalvarRotaOperacionalCarga(
      pedido({
        params: { cdCarga: String(cdCarga) },
        body: { cdCadastroEmbarque: Number(un.rows[0].CDCADASTRO), returnToStart: 'S', originLabel: 'Embarcador 01' },
      }),
      rR
    );
    rota = { status: rR.statusCode, body: rR.body };
  }

  let viagem = null;
  if (rota && (rota.jaExistia || rota.status < 400)) {
    const rV = resposta();
    await carga.criarViagemRascunhoDeCarga(pedido({ params: { cdCarga: String(cdCarga) }, body: {} }), rV);
    viagem = { status: rV.statusCode, body: rV.body };
  }

  console.log(
    JSON.stringify(
      {
        instalacao: 'default',
        usuario: SG,
        cnpj: { cliente01: cli, fornecedor01: forn, destinatario01: dest, cliente02: cli2 },
        arquivos: ['nfe-entrada-000301.xml', 'espelho-separacao-900001.txt', 'nfe-saida-000401.xml'],
        nfEntrada: cdNfeEnt,
        chaveEntrada: chaveEnt,
        vinculoCross: vinculo,
        conferencia,
        alocacoes,
        opl,
        nfSaida: cdNfeSai,
        chaveSaida: chaveSai,
        enderecoEntrega,
        carga: cdCarga,
        ligacao,
        rota,
        viagem,
      },
      null,
      2
    )
  );
  await pool.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
