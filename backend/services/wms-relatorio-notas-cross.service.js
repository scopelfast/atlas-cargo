'use strict';

const { pool } = require('../config/db');

const ROTULO_SITUACAO = {
  PENDENTE: 'Pendente de entrega',
  SAIU: 'Entregue',
  SEM_ENCERRAR: 'Sem encerrar',
};

function classificarSituacaoNota(stRecebimento, codigoSaida) {
  if (codigoSaida) return 'SAIU';
  if (String(stRecebimento || '').trim().toUpperCase() === 'ENCERRADA') return 'PENDENTE';
  return 'SEM_ENCERRAR';
}

function normalizarSituacao(valor) {
  const s = String(valor || 'pendente').trim().toLowerCase();
  if (s === 'saiu' || s === 'entregue') return 'SAIU';
  if (s === 'sem_encerrar' || s === 'sem-encerrar') return 'SEM_ENCERRAR';
  if (s === 'todas' || s === 'todos') return '';
  return 'PENDENTE';
}

function rotuloSituacao(codigo) {
  return ROTULO_SITUACAO[codigo] || codigo;
}

async function listarNotasCross(tenantId, filtros) {
  filtros = filtros || {};
  const cdDono = filtros.cdDono != null && String(filtros.cdDono).trim() !== ''
    ? parseInt(filtros.cdDono, 10)
    : null;
  const situacao = normalizarSituacao(filtros.situacao);
  const r = await pool.query(
    `SELECT e."CD_NFE", e."NUMERO_NF", e."SERIE", e."CD_DONO",
            d."NOME" AS "NM_DONO",
            e."XNOME_DEST",
            e."ST_RECEBIMENTO",
            ent.codigo AS "ENTRADA",
            ent.embarcador AS "EMBARCADOR",
            sai.codigo AS "SAIDA"
       FROM (
         SELECT DISTINCT n."CD_NFE", n."TENANT_ID"
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
           JOIN "WMS_CROSSDOCK_LOTE" l
             ON l."CD_LOTE" = n."CD_LOTE"
            AND l."TENANT_ID" = n."TENANT_ID"
            AND l."FGACTIVE" = 'S'
          WHERE n."TENANT_ID" = $1
            AND n."DH_DESVINCULO" IS NULL
       ) v
       JOIN "WMS_NFE_ENTRADA" e
         ON e."CD_NFE" = v."CD_NFE" AND e."TENANT_ID" = v."TENANT_ID"
       LEFT JOIN "WMS_DONO_ESTOQUE" d
         ON d."CD_DONO" = e."CD_DONO" AND d."TENANT_ID" = e."TENANT_ID"
       LEFT JOIN LATERAL (
         SELECT l."CODIGO" AS codigo, NULLIF(TRIM(cg."RZSOCIAL"), '') AS embarcador
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
           JOIN "WMS_CROSSDOCK_LOTE" l
             ON l."CD_LOTE" = n."CD_LOTE" AND l."TENANT_ID" = n."TENANT_ID"
           LEFT JOIN "CADASTROGERAL" cg
             ON cg."CDCADASTRO" = l."CD_EMBARCADOR" AND cg."TENANT_ID" = l."TENANT_ID"
          WHERE n."CD_NFE" = e."CD_NFE"
            AND n."TENANT_ID" = e."TENANT_ID"
            AND n."DH_DESVINCULO" IS NULL
            AND COALESCE(l."TP_FLUXO", 'ENTRADA') <> 'SAIDA'
          ORDER BY n."DH_VINCULO" DESC
          LIMIT 1
       ) ent ON true
       LEFT JOIN LATERAL (
         SELECT l."CODIGO" AS codigo
           FROM "WMS_CROSSDOCK_LOTE_NFE" n
           JOIN "WMS_CROSSDOCK_LOTE" l
             ON l."CD_LOTE" = n."CD_LOTE" AND l."TENANT_ID" = n."TENANT_ID"
          WHERE n."CD_NFE" = e."CD_NFE"
            AND n."TENANT_ID" = e."TENANT_ID"
            AND n."DH_DESVINCULO" IS NULL
            AND l."TP_FLUXO" = 'SAIDA'
            AND n."ST_CROSS" = 'SAIU'
          ORDER BY n."DH_SAIDA" DESC NULLS LAST
          LIMIT 1
       ) sai ON true
      WHERE ($2::integer IS NULL OR e."CD_DONO" = $2::integer)
      ORDER BY d."NOME", ent.embarcador, e."NUMERO_NF"`,
    [tenantId, Number.isFinite(cdDono) ? cdDono : null]
  );
  const notas = (r.rows || []).map((row) => {
    const codigo = classificarSituacaoNota(row.ST_RECEBIMENTO, row.SAIDA);
    return {
      ...row,
      EMBARCADOR: row.EMBARCADOR || 'Sem embarcador',
      SITUACAO: codigo,
      SITUACAO_LABEL: rotuloSituacao(codigo),
    };
  }).filter((row) => !situacao || row.SITUACAO === situacao);

  const porDono = new Map();
  for (const nota of notas) {
    const kDono = nota.CD_DONO != null ? String(nota.CD_DONO) : '0';
    if (!porDono.has(kDono)) {
      porDono.set(kDono, {
        CD_DONO: nota.CD_DONO,
        NM_DONO: nota.NM_DONO,
        LABEL_DONO: nota.CD_DONO != null && nota.NM_DONO ? `${nota.CD_DONO} — ${nota.NM_DONO}` : 'Sem dono',
        embarcadores: new Map(),
      });
    }
    const dono = porDono.get(kDono);
    const kEmb = nota.EMBARCADOR;
    if (!dono.embarcadores.has(kEmb)) dono.embarcadores.set(kEmb, []);
    dono.embarcadores.get(kEmb).push(nota);
  }
  const grupos = [...porDono.values()].map((dono) => ({
    CD_DONO: dono.CD_DONO,
    NM_DONO: dono.NM_DONO,
    LABEL_DONO: dono.LABEL_DONO,
    embarcadores: [...dono.embarcadores.entries()].map(([nome, lista]) => ({
      EMBARCADOR: nome,
      notas: lista,
    })),
  }));
  return { grupos, totalLinhas: notas.length, situacao, situacaoLabel: situacao ? rotuloSituacao(situacao) : 'Todas' };
}

function linhasParaCsv(grupos) {
  const cols = ['DONO', 'EMBARCADOR', 'NF', 'SERIE', 'DESTINATARIO', 'ENTRADA', 'SAIDA', 'SITUACAO'];
  const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    if (/[",\n\r;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const rows = [];
  (grupos || []).forEach((g) => {
    (g.embarcadores || []).forEach((emb) => {
      (emb.notas || []).forEach((n) => {
        rows.push([
          g.LABEL_DONO,
          emb.EMBARCADOR,
          n.NUMERO_NF,
          n.SERIE,
          n.XNOME_DEST,
          n.ENTRADA,
          n.SAIDA,
          n.SITUACAO_LABEL,
        ].map(esc).join(';'));
      });
    });
  });
  return `${cols.join(';')}\n${rows.join('\n')}`;
}

module.exports = {
  classificarSituacaoNota,
  normalizarSituacao,
  rotuloSituacao,
  listarNotasCross,
  linhasParaCsv,
};
