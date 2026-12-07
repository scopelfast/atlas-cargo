'use strict';

const { getContexto } = require('./contexto.service');

const OBSERVACAO_TORRE = 'Apontada pela torre';

function trim(v) {
  return v == null ? '' : String(v).trim();
}

function parseQuando(texto) {
  const m = trim(texto).match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/);
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const ano = Number(m[3]);
  const hora = Number(m[4]);
  const minuto = Number(m[5]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || minuto > 59) return null;
  const prova = new Date(ano, mes - 1, dia);
  if (prova.getFullYear() !== ano || prova.getMonth() !== mes - 1 || prova.getDate() !== dia) return null;
  return { ano, mes, dia, hora, minuto };
}

/** Relógio de parede no fuso da instalação, como instante UTC. */
function instanteNoFuso(ano, mes, dia, hora, minuto, timeZone) {
  const tz = timeZone || 'America/Sao_Paulo';
  const desejado = Date.UTC(ano, mes - 1, dia, hora, minuto, 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  function vistoComoUtc(ms) {
    const p = {};
    for (const part of fmt.formatToParts(new Date(ms))) {
      if (part.type !== 'literal') p[part.type] = Number(part.value);
    }
    let h = p.hour;
    let d = p.day;
    let mo = p.month;
    let y = p.year;
    if (h === 24) h = 0;
    return Date.UTC(y, mo - 1, d, h, p.minute, p.second);
  }
  let ms = desejado;
  for (let i = 0; i < 4; i++) {
    const diff = desejado - vistoComoUtc(ms);
    if (diff === 0) break;
    ms += diff;
  }
  return new Date(ms);
}

function ehViagemFim(nome) {
  return trim(nome).toLowerCase().replace(/\s+/g, ' ') === 'viagem - fim';
}

function fgSeq(row) {
  const seq = Number(row && row.seq);
  return {
    fg: trim(row && row.fg).toUpperCase(),
    seq: Number.isFinite(seq) ? seq : null
  };
}

/** Mesma regra de macros.html (validarSequencia): FGSITUACAO + SEQ, última macro primeiro. */
function macroLiberada(historicoDesc, tipo) {
  const s = fgSeq(tipo);
  const lista = Array.isArray(historicoDesc) ? historicoDesc : [];
  const norm = (h) => fgSeq(h);
  if (lista.some((h) => { const x = norm(h); return x.fg === 'F' && x.seq === 1; })) {
    return { liberada: false, mensagem: 'Viagem encerrada. Não é permitido registrar mais macros.' };
  }
  if (!lista.length) {
    return s.fg === 'T' && s.seq === 1
      ? { liberada: true }
      : { liberada: false, mensagem: 'Primeira macro deve ser: Início de viagem' };
  }
  const ultima = norm(lista[0]);
  if (s.fg === 'T' && s.seq === 1) {
    const jaInicio = lista.some((h) => { const x = norm(h); return x.fg === 'T' && x.seq === 1; });
    return jaInicio
      ? { liberada: false, mensagem: 'Início de viagem já registrado' }
      : { liberada: true };
  }
  if (s.fg === 'T' && s.seq === 2) {
    const ok = ultima.fg === 'P'
      || (ultima.fg === 'C' && ultima.seq === 3)
      || (ultima.fg === 'D' && ultima.seq === 3);
    return ok
      ? { liberada: true }
      : { liberada: false, mensagem: 'Reinício só após parada ou fim de carga/descarga' };
  }
  if (s.fg === 'P') {
    return ultima.fg === 'T'
      ? { liberada: true }
      : { liberada: false, mensagem: 'Parada só após Partida' };
  }
  if (s.fg === 'C' && s.seq === 1) {
    return ultima.fg === 'T'
      ? { liberada: true }
      : { liberada: false, mensagem: 'Chegada ao carregamento só quando estiver em trânsito' };
  }
  if (s.fg === 'C' && s.seq === 2) {
    return ultima.fg === 'C' && ultima.seq === 1
      ? { liberada: true }
      : { liberada: false, mensagem: 'Registre a chegada ao carregamento primeiro' };
  }
  if (s.fg === 'C' && s.seq === 3) {
    return ultima.fg === 'C' && ultima.seq === 2
      ? { liberada: true }
      : { liberada: false, mensagem: 'Registre o início do carregamento primeiro' };
  }
  const teveCicloCarga = lista.some((h) => { const x = norm(h); return x.fg === 'C' && x.seq === 3; });
  if (s.fg === 'D' && s.seq === 1) {
    const ok = ultima.fg === 'T' && teveCicloCarga;
    return ok
      ? { liberada: true }
      : { liberada: false, mensagem: 'Descarga só após Partida e um ciclo completo de carregamento' };
  }
  if (s.fg === 'D' && s.seq === 2) {
    return ultima.fg === 'D' && ultima.seq === 1
      ? { liberada: true }
      : { liberada: false, mensagem: 'Registre a chegada à descarga primeiro' };
  }
  if (s.fg === 'D' && s.seq === 3) {
    return ultima.fg === 'D' && ultima.seq === 2
      ? { liberada: true }
      : { liberada: false, mensagem: 'Registre o início da descarga primeiro' };
  }
  if (s.fg === 'F' && s.seq === 1) {
    const ok = ultima.fg === 'T' || (ultima.fg === 'D' && ultima.seq === 3);
    return ok
      ? { liberada: true }
      : { liberada: false, mensagem: 'Fim de rota só após Partida ou fim da descarga' };
  }
  return { liberada: false, mensagem: 'Sequência não permitida' };
}

function fgBloqueada(fg) {
  const s = trim(fg).toUpperCase();
  if (s === 'F') return 'Esta viagem já está finalizada.';
  if (s === 'E') return 'Esta viagem já está no final da rota.';
  if (s === 'C') return 'Esta viagem está cancelada.';
  return '';
}

async function lerViagem(pool, idViagem, tenantId) {
  const r = await pool.query(
    `SELECT v."IDVIAGEM" AS id,
            TRIM(COALESCE(sv."FGSITVIAGEM", v."FGSITVIAGEM", '')) AS fg,
            COALESCE(sv."DSSITUACAOVIAGEM", '') AS situacao
       FROM "VIAGEMMESTRE" v
       LEFT JOIN "SITUACAOVIAGEM" sv ON sv."CDSITUACAOVIAGEM" = v."CDSITUACAOVIAGEM"
      WHERE v."IDVIAGEM" = $1::numeric
        AND v."TENANT_ID" = $2`,
    [idViagem, tenantId]
  );
  return r.rows[0] || null;
}

async function lerMotorista(pool, idViagem, tenantId) {
  const r = await pool.query(
    `SELECT vm."CDMOTORISTA" AS id,
            COALESCE(cg."RZSOCIAL", '') AS nome
       FROM "VIAGEMMESTRE" v
       JOIN "VIAGEMMOTORISTA" vm ON vm."IDVIAGEM" = v."IDVIAGEM"
       LEFT JOIN "CADASTROGERAL" cg
         ON cg."CDCADASTRO" = vm."CDMOTORISTA"
        AND cg."TENANT_ID" = v."TENANT_ID"
      WHERE v."IDVIAGEM" = $1::numeric
        AND v."TENANT_ID" = $2
      ORDER BY vm."CDMOTORISTA"
      LIMIT 1`,
    [idViagem, tenantId]
  );
  return r.rows[0] || null;
}

async function lerTipos(pool, tenantId) {
  const r = await pool.query(
    `SELECT "CDTIPOOCORRENCIA" AS id,
            "DSTIPOOCORRENCIA" AS nome,
            "CDSITUACAOVIAGEM" AS cd_situacao,
            TRIM(COALESCE("FGSITUACAO", '')) AS fg,
            "SEQ" AS seq
       FROM "TIPOOCORRENCIA"
      WHERE ("TENANT_ID" = $1 OR "TENANT_ID" = 'default')
        AND COALESCE("FGACTIVE", 'A') IN ('A', 'S', 'T')
      ORDER BY "CDTIPOOCORRENCIA"`,
    [tenantId]
  );
  return r.rows || [];
}

async function lerUltimas(pool, idViagem) {
  const r = await pool.query(
    `SELECT vo."IDVIAGEM_OCORRENCIA" AS id,
            vo."DTOCORRENCIA" AS quando,
            t."DSTIPOOCORRENCIA" AS nome,
            TRIM(COALESCE(t."FGSITUACAO", '')) AS fg,
            t."SEQ" AS seq,
            (UPPER(TRIM(COALESCE(vo."DSDEVICE", ''))) = 'TORRE') AS torre
       FROM "VIAGEMOCORRENCIA" vo
       JOIN "TIPOOCORRENCIA" t ON t."CDTIPOOCORRENCIA" = vo."CDTIPOOCORRENCIA"
      WHERE vo."IDVIAGEM" = $1::int
      ORDER BY vo."IDVIAGEM_OCORRENCIA" ASC
      LIMIT 80`,
    [idViagem]
  );
  return (r.rows || []).map((row) => ({
    id: Number(row.id),
    nome: trim(row.nome),
    quando: row.quando instanceof Date ? row.quando.toISOString() : row.quando,
    fg: trim(row.fg).toUpperCase(),
    seq: row.seq != null ? Number(row.seq) : null,
    torre: row.torre === true || row.torre === 't' || row.torre === 'true'
  }));
}

async function escolherFinalizada(pool, tenantId) {
  const r = await pool.query(
    `SELECT "CDSITUACAOVIAGEM" AS id,
            "DSSITUACAOVIAGEM" AS nome,
            TRIM(COALESCE("FGSITVIAGEM", '')) AS fg,
            COALESCE("FGACTIVE", 'A') AS ativo
       FROM "SITUACAOVIAGEM"
      WHERE TRIM(COALESCE("FGSITVIAGEM", '')) = 'F'
        AND COALESCE("FGACTIVE", 'A') IN ('A', 'S', 'T')
        AND ("TENANT_ID" = $1 OR "TENANT_ID" = 'default')
      ORDER BY "CDSITUACAOVIAGEM"`,
    [tenantId]
  );
  const rows = r.rows || [];
  return rows.find((row) => /finaliz/i.test(row.nome) && !/bloque/i.test(row.nome))
    || rows.find((row) => !/bloque/i.test(row.nome))
    || null;
}

async function escolherProgramada(db, tenantId) {
  const r = await db.query(
    `SELECT "CDSITUACAOVIAGEM" AS id,
            "DSSITUACAOVIAGEM" AS nome
       FROM "SITUACAOVIAGEM"
      WHERE TRIM(COALESCE("FGSITVIAGEM", '')) = 'P'
        AND COALESCE("FGACTIVE", 'A') IN ('A', 'S', 'T')
        AND ("TENANT_ID" = $1 OR "TENANT_ID" = 'default')
      ORDER BY "CDSITUACAOVIAGEM"`,
    [tenantId]
  );
  const rows = r.rows || [];
  return rows.find((row) => /programad/i.test(row.nome) && !/bloque/i.test(row.nome))
    || rows.find((row) => !/bloque/i.test(row.nome))
    || null;
}

async function aplicarSituacao(client, idViagem, tenantId, cdSituacao) {
  await client.query(
    `UPDATE "VIAGEMMESTRE"
        SET "CDSITUACAOVIAGEM" = $1,
            "FGSITVIAGEM" = COALESCE(
              (SELECT "FGSITVIAGEM" FROM "SITUACAOVIAGEM" WHERE "CDSITUACAOVIAGEM" = $1),
              "FGSITVIAGEM"
            )
      WHERE "IDVIAGEM" = $2::numeric
        AND "TENANT_ID" = $3`,
    [cdSituacao, idViagem, tenantId]
  );
}

async function contexto(pool, idViagemRaw, tenantId) {
  const idViagem = parseFloat(idViagemRaw);
  if (!Number.isFinite(idViagem)) return { status: 400, error: 'ID da viagem inválido.' };
  const viagem = await lerViagem(pool, idViagem, tenantId);
  if (!viagem) return { status: 404, error: 'Viagem não encontrada.' };
  const motorista = await lerMotorista(pool, idViagem, tenantId);
  const fg = trim(viagem.fg).toUpperCase();
  const bloqueio = fgBloqueada(viagem.fg);
  const temMotorista = !!(motorista && Number(motorista.id) > 0);
  const tipos = await lerTipos(pool, tenantId);
  const ultimas = await lerUltimas(pool, idViagem);
  const historicoDesc = ultimas.slice().reverse();
  const podeApontar = temMotorista && !bloqueio;
  const tiposComRegra = tipos.map((t) => {
    const lib = macroLiberada(historicoDesc, t);
    return {
      id: Number(t.id),
      nome: trim(t.nome),
      fg: trim(t.fg).toUpperCase(),
      fim: ehViagemFim(t.nome),
      liberada: podeApontar && lib.liberada
    };
  });
  const fimLiberada = tiposComRegra.some((t) => t.fim && t.liberada);
  let motivo = '';
  if (!temMotorista) motivo = 'Esta viagem não tem motorista.';
  else if (fg === 'F') motivo = 'Esta viagem já está finalizada.';
  else if (fg === 'C') motivo = 'Esta viagem está cancelada.';
  else if (fg === 'E') motivo = 'Final de rota. Encerrar tira esta viagem da lista.';
  else if (bloqueio) motivo = bloqueio;
  else if (!tiposComRegra.some((t) => t.liberada)) motivo = 'Nenhuma macro liberada nesta etapa.';
  return {
    idViagem: Number(viagem.id),
    situacao: trim(viagem.situacao),
    fg,
    motorista: temMotorista ? trim(motorista.nome) : '',
    podeApontar,
    podeEncerrar: temMotorista && fg !== 'F' && fg !== 'C' && (fg === 'E' || fimLiberada),
    motivo,
    tipos: tiposComRegra,
    ultimas: ultimas.map((item) => ({
      id: item.id,
      nome: item.nome,
      quando: item.quando,
      torre: item.torre
    }))
  };
}

async function gravar(pool, opts) {
  const idViagem = parseFloat(opts.idViagem);
  const tenantId = trim(opts.tenantId) || 'default';
  const cdTipo = parseInt(opts.cdTipo, 10);
  const encerrar = opts.encerrar === true;
  if (!Number.isFinite(idViagem)) return { status: 400, error: 'ID da viagem inválido.' };
  if (!Number.isFinite(cdTipo)) return { status: 400, error: 'Escolha a macro.' };

  const partes = parseQuando(opts.quando);
  if (!partes) return { status: 400, error: 'Data e hora: use dd/mm/aaaa hh:mm.' };

  const ctxTz = await getContexto(tenantId);
  const instante = instanteNoFuso(
    partes.ano, partes.mes, partes.dia, partes.hora, partes.minuto,
    (ctxTz && ctxTz.timezone) || 'America/Sao_Paulo'
  );
  const agora = Date.now();
  if (instante.getTime() > agora + 5 * 60 * 1000) {
    return { status: 400, error: 'A data do evento não pode ser no futuro.' };
  }
  if (instante.getTime() < agora - 90 * 24 * 60 * 60 * 1000) {
    return { status: 400, error: 'A data do evento está antiga demais.' };
  }

  const viagem = await lerViagem(pool, idViagem, tenantId);
  if (!viagem) return { status: 404, error: 'Viagem não encontrada.' };
  const fgAtual = trim(viagem.fg).toUpperCase();
  const encerrarNoFinalDeRota = encerrar && fgAtual === 'E';
  const bloqueio = fgBloqueada(viagem.fg);
  if (bloqueio && !encerrarNoFinalDeRota) return { status: 409, error: bloqueio };

  const motorista = await lerMotorista(pool, idViagem, tenantId);
  if (!motorista || !(Number(motorista.id) > 0)) {
    return { status: 422, error: 'Esta viagem não tem motorista.' };
  }

  const tipos = await lerTipos(pool, tenantId);
  const tipo = tipos.find((t) => Number(t.id) === cdTipo);
  if (!tipo) return { status: 400, error: 'Macro inválida para este cliente.' };
  if (encerrar && !ehViagemFim(tipo.nome)) {
    return { status: 422, error: 'Encerrar grava a macro Viagem - Fim.' };
  }

  const historicoDesc = (await lerUltimas(pool, idViagem)).slice().reverse();
  const regra = macroLiberada(historicoDesc, tipo);
  if (!encerrarNoFinalDeRota && !regra.liberada) {
    return { status: 409, error: regra.mensagem || 'Sequência não permitida.' };
  }

  let cdFinal = null;
  if (encerrar) {
    const fin = await escolherFinalizada(pool, tenantId);
    if (!fin) return { status: 422, error: 'Não há situação de viagem finalizada ativa.' };
    cdFinal = Number(fin.id);
  }

  let pularMacro = false;
  if (encerrarNoFinalDeRota) {
    const jaFim = await pool.query(
      `SELECT 1
         FROM "VIAGEMOCORRENCIA" vo
         JOIN "TIPOOCORRENCIA" t ON t."CDTIPOOCORRENCIA" = vo."CDTIPOOCORRENCIA"
        WHERE vo."IDVIAGEM" = $1::int
          AND lower(trim(t."DSTIPOOCORRENCIA")) = 'viagem - fim'
        LIMIT 1`,
      [idViagem]
    );
    pularMacro = jaFim.rows.length > 0;
  }

  const dup = pularMacro ? { rows: [] } : await pool.query(
    `SELECT 1
       FROM "VIAGEMOCORRENCIA"
      WHERE "IDVIAGEM" = $1::int
        AND "CDTIPOOCORRENCIA" = $2
        AND date_trunc('minute', "DTOCORRENCIA") = date_trunc('minute', $3::timestamp)
      LIMIT 1`,
    [idViagem, cdTipo, instante]
  );
  if (dup.rows.length) {
    return { status: 409, error: 'Esta macro já está apontada neste minuto.' };
  }

  const sgUser = trim(opts.sgUser).slice(0, 50) || null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!pularMacro) await client.query(
      `INSERT INTO "VIAGEMOCORRENCIA" (
         "IDVIAGEM", "CDTIPOOCORRENCIA", "CDMOTORISTA", "DTOCORRENCIA",
         "DSOBSERVACAO", "FGSINCRONIZADO", "DTSINCRONIZACAO", "DSDEVICE", "SGUSER"
       ) VALUES (
         $1::int, $2, $3, $4::timestamp, $5, 'S', CURRENT_TIMESTAMP, 'TORRE', $6
       )`,
      [idViagem, cdTipo, Number(motorista.id), instante, OBSERVACAO_TORRE, sgUser]
    );
    const cdSituacao = encerrar ? cdFinal : (tipo.cd_situacao != null ? Number(tipo.cd_situacao) : null);
    if (cdSituacao != null && Number.isFinite(cdSituacao)) {
      await aplicarSituacao(client, idViagem, tenantId, cdSituacao);
    }
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }

  const depois = await lerViagem(pool, idViagem, tenantId);
  const fg = trim(depois && depois.fg).toUpperCase();
  return {
    ok: true,
    nome: trim(tipo.nome),
    situacao: trim(depois && depois.situacao),
    fg,
    encerrou: fg === 'F'
  };
}

async function desfazerUltima(pool, opts) {
  const idViagem = parseFloat(opts.idViagem);
  const tenantId = trim(opts.tenantId) || 'default';
  const idEsperado = parseInt(opts.idOcorrencia, 10);
  if (!Number.isFinite(idViagem)) return { status: 400, error: 'ID da viagem inválido.' };
  if (!Number.isFinite(idEsperado)) return { status: 400, error: 'Macro inválida.' };

  const viagem = await lerViagem(pool, idViagem, tenantId);
  if (!viagem) return { status: 404, error: 'Viagem não encontrada.' };
  if (trim(viagem.fg).toUpperCase() === 'C') {
    return { status: 409, error: 'Esta viagem está cancelada.' };
  }

  const client = await pool.connect();
  let nomeRemovida = '';
  let nomeVolta = '';
  try {
    await client.query('BEGIN');
    const ult = await client.query(
      `SELECT vo."IDVIAGEM_OCORRENCIA" AS id,
              t."DSTIPOOCORRENCIA" AS nome
         FROM "VIAGEMOCORRENCIA" vo
         JOIN "TIPOOCORRENCIA" t ON t."CDTIPOOCORRENCIA" = vo."CDTIPOOCORRENCIA"
        WHERE vo."IDVIAGEM" = $1::int
        ORDER BY vo."IDVIAGEM_OCORRENCIA" DESC
        LIMIT 1
        FOR UPDATE OF vo`,
      [idViagem]
    );
    const row = ult.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return { status: 409, error: 'Esta viagem não tem macro para desfazer.' };
    }
    if (Number(row.id) !== idEsperado) {
      await client.query('ROLLBACK');
      return { status: 409, error: 'A última macro mudou. Atualize a faixa e tente de novo.' };
    }
    const apagou = await client.query(
      `DELETE FROM "VIAGEMOCORRENCIA"
        WHERE "IDVIAGEM_OCORRENCIA" = $1
          AND "IDVIAGEM" = $2::int`,
      [idEsperado, idViagem]
    );
    if (!apagou.rowCount) {
      await client.query('ROLLBACK');
      return { status: 409, error: 'A última macro mudou. Atualize a faixa e tente de novo.' };
    }
    nomeRemovida = trim(row.nome);
    const ant = await client.query(
      `SELECT t."DSTIPOOCORRENCIA" AS nome,
              t."CDSITUACAOVIAGEM" AS cd_situacao
         FROM "VIAGEMOCORRENCIA" vo
         JOIN "TIPOOCORRENCIA" t ON t."CDTIPOOCORRENCIA" = vo."CDTIPOOCORRENCIA"
        WHERE vo."IDVIAGEM" = $1::int
        ORDER BY vo."IDVIAGEM_OCORRENCIA" DESC
        LIMIT 1`,
      [idViagem]
    );
    const anterior = ant.rows[0] || null;
    let cdSituacao = anterior && anterior.cd_situacao != null ? Number(anterior.cd_situacao) : null;
    if (!anterior) {
      const prog = await escolherProgramada(client, tenantId);
      if (!prog) {
        await client.query('ROLLBACK');
        return { status: 422, error: 'Não há situação programada para voltar a viagem.' };
      }
      cdSituacao = Number(prog.id);
    }
    nomeVolta = anterior ? trim(anterior.nome) : '';
    if (cdSituacao != null && Number.isFinite(cdSituacao)) {
      await aplicarSituacao(client, idViagem, tenantId, cdSituacao);
    }
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }

  const depois = await lerViagem(pool, idViagem, tenantId);
  return {
    ok: true,
    nome: nomeRemovida,
    volta: nomeVolta,
    situacao: trim(depois && depois.situacao)
  };
}

module.exports = {
  contexto,
  gravar,
  desfazerUltima,
  parseQuando,
  instanteNoFuso
};
