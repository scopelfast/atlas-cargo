// Garante viagem no tenant; JWT motorista exige vínculo em VIAGEMMOTORISTA (anti-IDOR).

const sql = require('../config/mssql-compat');
const { poolPromise } = require('../config/db');
const { tenantIdForRequest } = require('./tenant-context');

function getMotoristaCadastroId(req) {
  const id = req.user && (req.user.cdcadastro ?? req.user.id);
  if (id == null || id === '') return NaN;
  const n = parseFloat(id);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * @returns {Promise<boolean>}
 */
async function idsMotoristaMesmoDocumento(pool, cdMotorista) {
  const id = Number(cdMotorista);
  const ids = new Set();
  if (Number.isFinite(id) && id > 0) ids.add(id);
  if (!Number.isFinite(id) || id <= 0) return [...ids];
  const r = await pool.query(
    `SELECT cg2."CDCADASTRO"::float8 AS id
       FROM "CADASTROGERAL" eu
       JOIN "CADASTROGERAL" cg2
         ON regexp_replace(COALESCE(cg2."CGCCPF", ''), '\\D', '', 'g')
          = regexp_replace(COALESCE(eu."CGCCPF", ''), '\\D', '', 'g')
      WHERE eu."CDCADASTRO" = $1::numeric
        AND regexp_replace(COALESCE(eu."CGCCPF", ''), '\\D', '', 'g') <> ''
        AND (cg2."FGACTIVE" = 'A' OR cg2."FGACTIVE" = 'S')
        AND (
          cg2."FGMOTORISTA" = 'S'
          OR cg2."FGTIPOCADASTRO" = 'M'
          OR cg2."CDCADASTRO" = eu."CDCADASTRO"
        )`,
    [id]
  );
  for (const row of r.rows || []) {
    const n = Number(row.id);
    if (Number.isFinite(n) && n > 0) ids.add(n);
  }
  return [...ids];
}

async function assertViagemTenantAccess(req, res, idViagemRaw) {
  const idViagem = parseFloat(idViagemRaw);
  if (!Number.isFinite(idViagem)) {
    res.status(400).json({ error: 'ID da viagem inválido.' });
    return false;
  }
  const pool = await poolPromise;
  if (req.user && req.user.tipo === 'motorista') {
    const self = getMotoristaCadastroId(req);
    if (!Number.isFinite(self)) {
      res.status(401).json({ error: 'Sessão inválida.', errorKey: 'login.tokenInvalido' });
      return false;
    }
    const ids = await idsMotoristaMesmoDocumento(pool, self);
    const vm = await pool.query(
      `SELECT 1 AS ok
         FROM "VIAGEMMESTRE" v
         JOIN "VIAGEMMOTORISTA" vm ON vm."IDVIAGEM" = v."IDVIAGEM"
        WHERE v."IDVIAGEM" = $1::numeric
          AND vm."CDMOTORISTA" = ANY($2::numeric[])`,
      [idViagem, ids]
    );
    if (!vm.rows.length) {
      res.status(404).json({ error: 'Viagem não encontrada.', errorKey: 'commonErrors.naoEncontrado' });
      return false;
    }
    return true;
  }
  const tid = tenantIdForRequest(req);
  const ex = await pool
    .request()
    .input('idViagem', sql.Decimal(15, 0), idViagem)
    .input('tenantId', sql.NVarChar(64), tid)
    .query(`
      SELECT 1 AS ok FROM [dbo].[VIAGEMMESTRE]
      WHERE [IDVIAGEM] = @idViagem AND [TENANT_ID] = @tenantId
    `);
  if (!ex.recordset?.length) {
    res.status(404).json({ error: 'Viagem não encontrada.', errorKey: 'commonErrors.naoEncontrado' });
    return false;
  }
  return true;
}

module.exports = { assertViagemTenantAccess, getMotoristaCadastroId };
