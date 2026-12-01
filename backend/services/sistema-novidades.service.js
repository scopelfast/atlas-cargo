'use strict';

const { pool } = require('../config/db');

const TIPOS_OK = new Set(['NOVIDADE', 'CORRECAO', 'INFRA']);

function mapRow(row) {
  if (!row) return null;
  return {
    ID: row.ID != null ? row.ID : row.id,
    DH: row.DH != null ? row.DH : row.dh,
    TIPO: row.TIPO != null ? row.TIPO : row.tipo,
    TITULO: row.TITULO != null ? row.TITULO : row.titulo,
    CORPO: row.CORPO != null ? row.CORPO : row.corpo,
    COMMIT_HASH: row.COMMIT_HASH != null ? row.COMMIT_HASH : row.commit_hash,
    FG_PUBLICADO: row.FG_PUBLICADO != null ? row.FG_PUBLICADO : row.fg_publicado,
    SGUSUARIO: row.SGUSUARIO != null ? row.SGUSUARIO : row.sgusuario,
  };
}

function normalizarTipo(tipo) {
  const t = String(tipo || 'NOVIDADE').trim().toUpperCase();
  return TIPOS_OK.has(t) ? t : null;
}

function normalizarPub(fg) {
  const v = String(fg == null ? 'S' : fg).trim().toUpperCase();
  if (v === 'S' || v === 'N') return v;
  return null;
}

async function listarPublicadas(limit) {
  const lim = Math.min(Math.max(Number(limit) || 10, 1), 50);
  const r = await pool.query(
    `SELECT "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO"
       FROM "SISTEMA_NOVIDADE"
      WHERE "FG_PUBLICADO" = 'S'
      ORDER BY "DH" DESC
      LIMIT $1`,
    [lim]
  );
  return (r.rows || []).map(mapRow);
}

async function listarAdmin(filtros) {
  const f = filtros || {};
  const lim = Math.min(Math.max(Number(f.limit) || 100, 1), 200);
  const params = [];
  const where = [];

  if (f.tipo) {
    const tipo = normalizarTipo(f.tipo);
    if (tipo) {
      params.push(tipo);
      where.push(`"TIPO" = $${params.length}`);
    }
  }
  if (f.publicado === 'S' || f.publicado === 'N') {
    params.push(f.publicado);
    where.push(`"FG_PUBLICADO" = $${params.length}`);
  }
  if (f.q && String(f.q).trim()) {
    params.push('%' + String(f.q).trim() + '%');
    where.push(`("TITULO" ILIKE $${params.length} OR "CORPO" ILIKE $${params.length})`);
  }

  params.push(lim);
  const sql =
    `SELECT "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO"
       FROM "SISTEMA_NOVIDADE"` +
    (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
    ` ORDER BY "DH" DESC LIMIT $${params.length}`;

  const r = await pool.query(sql, params);
  return (r.rows || []).map(mapRow);
}

async function obterPorId(id) {
  const r = await pool.query(
    `SELECT "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO"
       FROM "SISTEMA_NOVIDADE"
      WHERE "ID" = $1`,
    [id]
  );
  return mapRow((r.rows || [])[0]);
}

async function criar({ tipo, titulo, corpo, fgPublicado, sgUsuario, commitHash }) {
  const t = normalizarTipo(tipo) || 'NOVIDADE';
  const pub = normalizarPub(fgPublicado) || 'S';
  const tit = String(titulo || '').trim();
  const cor = String(corpo || '').trim();
  if (!tit) {
    const err = new Error('Título é obrigatório.');
    err.status = 400;
    throw err;
  }
  if (!cor) {
    const err = new Error('Corpo é obrigatório.');
    err.status = 400;
    throw err;
  }
  const r = await pool.query(
    `INSERT INTO "SISTEMA_NOVIDADE"
      ("TIPO", "TITULO", "CORPO", "FG_PUBLICADO", "SGUSUARIO", "COMMIT_HASH")
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO"`,
    [t, tit, cor, pub, sgUsuario || null, commitHash || null]
  );
  return mapRow((r.rows || [])[0]);
}

async function atualizar(id, { tipo, titulo, corpo, fgPublicado, commitHash }) {
  const atual = await obterPorId(id);
  if (!atual) {
    const err = new Error('Novidade não encontrada.');
    err.status = 404;
    throw err;
  }
  const t = tipo != null ? normalizarTipo(tipo) : atual.TIPO;
  if (tipo != null && !t) {
    const err = new Error('Tipo inválido.');
    err.status = 400;
    throw err;
  }
  const pub =
    fgPublicado != null ? normalizarPub(fgPublicado) : atual.FG_PUBLICADO;
  if (fgPublicado != null && !pub) {
    const err = new Error('FG_PUBLICADO inválido.');
    err.status = 400;
    throw err;
  }
  const tit = titulo != null ? String(titulo).trim() : atual.TITULO;
  const cor = corpo != null ? String(corpo).trim() : atual.CORPO;
  if (!tit || !cor) {
    const err = new Error('Título e corpo são obrigatórios.');
    err.status = 400;
    throw err;
  }
  const commit =
    commitHash !== undefined ? commitHash || null : atual.COMMIT_HASH;
  const r = await pool.query(
    `UPDATE "SISTEMA_NOVIDADE"
        SET "TIPO" = $2,
            "TITULO" = $3,
            "CORPO" = $4,
            "FG_PUBLICADO" = $5,
            "COMMIT_HASH" = $6
      WHERE "ID" = $1
      RETURNING "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO"`,
    [id, t, tit, cor, pub, commit]
  );
  return mapRow((r.rows || [])[0]);
}

async function setPublicado(id, fgPublicado) {
  const pub = normalizarPub(fgPublicado);
  if (!pub) {
    const err = new Error('FG_PUBLICADO inválido.');
    err.status = 400;
    throw err;
  }
  const r = await pool.query(
    `UPDATE "SISTEMA_NOVIDADE"
        SET "FG_PUBLICADO" = $2
      WHERE "ID" = $1
      RETURNING "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH", "FG_PUBLICADO", "SGUSUARIO"`,
    [id, pub]
  );
  const row = mapRow((r.rows || [])[0]);
  if (!row) {
    const err = new Error('Novidade não encontrada.');
    err.status = 404;
    throw err;
  }
  return row;
}

async function excluir(id) {
  const r = await pool.query(
    `DELETE FROM "SISTEMA_NOVIDADE" WHERE "ID" = $1 RETURNING "ID"`,
    [id]
  );
  if (!(r.rows || []).length) {
    const err = new Error('Novidade não encontrada.');
    err.status = 404;
    throw err;
  }
  return true;
}

module.exports = {
  listarPublicadas,
  listarAdmin,
  obterPorId,
  criar,
  atualizar,
  setPublicado,
  excluir,
};
