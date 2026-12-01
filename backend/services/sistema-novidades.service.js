'use strict';

const { pool } = require('../config/db');

async function listarPublicadas(limit) {
  const lim = Math.min(Math.max(Number(limit) || 10, 1), 50);
  const r = await pool.query(
    `SELECT "ID", "DH", "TIPO", "TITULO", "CORPO", "COMMIT_HASH"
       FROM "SISTEMA_NOVIDADE"
      WHERE "FG_PUBLICADO" = 'S'
      ORDER BY "DH" DESC
      LIMIT $1`,
    [lim]
  );
  return (r.rows || []).map((row) => ({
    ID: row.ID != null ? row.ID : row.id,
    DH: row.DH != null ? row.DH : row.dh,
    TIPO: row.TIPO != null ? row.TIPO : row.tipo,
    TITULO: row.TITULO != null ? row.TITULO : row.titulo,
    CORPO: row.CORPO != null ? row.CORPO : row.corpo,
    COMMIT_HASH: row.COMMIT_HASH != null ? row.COMMIT_HASH : row.commit_hash,
  }));
}

module.exports = { listarPublicadas };
