'use strict';

/**
 * Limpeza de dados de teste, só para o dono da plataforma.
 * A tela marca tabela por tabela. Apagar um pai puxa os filhos que travariam a exclusão.
 * A ordem é sempre filho antes do pai, só no tenant escolhido.
 * Não usa TRUNCATE CASCADE: isso seguiria a chave e levaria linha de outro tenant.
 * O contador volta a 1 só se a tabela ficar vazia; senão fica no maior id que restou.
 */

const GRUPOS = {
  torre: {
    nome: 'Operação da torre',
    detalhe: 'Marque as tabelas. O bloco marca todas. Cadastro de pessoas, veículos e usuários ficam.',
    passos: [
      passo('avisos-alerta', 'Avisos de alerta',
        `DELETE FROM "ALERT_NOTIFICATION_LOG" n USING "VIAGEMMESTRE" v WHERE n."IDVIAGEM" = v."IDVIAGEM" AND v."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "ALERT_NOTIFICATION_LOG" n JOIN "VIAGEMMESTRE" v ON n."IDVIAGEM" = v."IDVIAGEM" WHERE v."TENANT_ID" = $1`),
      passoTenant('historico-alertas', 'Histórico de alertas', 'ALERT_HISTORY'),
      passoTenant('alertas', 'Alertas', 'ALERTS', ['historico-alertas']),
      passoTenant('mensagens', 'Mensagens', 'MESSAGES'),
      passoTenant('conversas', 'Conversas', 'CONVERSAS', ['mensagens']),
      passoTenant('historico-sos', 'Histórico SOS', 'SOS_HISTORY'),
      passoTenant('sos', 'SOS', 'SOS_ALERTS', ['historico-sos']),
      passoTenant('comprovantes', 'Comprovantes de entrega', 'DELIVERY_PROOFS'),
      passoTenant('feedback', 'Feedback', 'FEEDBACK'),
      passoTenant('reabertura', 'Histórico de reabertura', 'HISTORICOREABERTURA'),
      passoPorPai('webhook', 'Logs de webhook', 'LOGSWEBHOOKMETA', 'CONVOCACAO', 'IDCONVOCACAO', 'IDCONVOCACAO'),
      passoPorPai('whatsapp', 'Logs de WhatsApp', 'LOG_ENVIO_WHATSAPP', 'CONVOCACAO', 'IDCONVOCACAO', 'IDCONVOCACAO'),
      passoTenant('chat', 'Chat da viagem', 'VIAGEMCHAT'),
      passoTenant('comprovante-viagem', 'Comprovante da viagem', 'VIAGEMCOMPROVANTE'),
      passoTenant('eventos', 'Eventos da viagem', 'VIAGEMEVENTO'),
      passoTenant('ocorrencias', 'Ocorrências da viagem', 'VIAGEMOCORRENCIA'),
      passoTenant('rastreamento', 'Rastreamento', 'VIAGEMRASTREAMENTO'),
      passoTenant('rastreamento-visao', 'Rastreamento (visão)', 'VIAGEM_RASTREAMENTO'),
      passoPorPai('motorista-viagem', 'Motorista da viagem', 'VIAGEMMOTORISTA', 'VIAGEMMESTRE', 'IDVIAGEM', 'IDVIAGEM'),
      passoPorPai('veiculo-viagem', 'Veículo da viagem', 'VIAGEMVEICULO', 'VIAGEMMESTRE', 'IDVIAGEM', 'IDVIAGEM'),
      passoTenant('rastreamento-invalidos', 'Rastreamento inválido', 'VIAGEMRASTREAMENTO_INVALIDOS'),
      passoTenant('derivacao', 'Auditoria de viagem filha', 'VIAGEM_DERIVACAO_AUDITORIA'),
      passoTenant('motorista-rastreamento', 'Rastreamento do motorista', 'MOTORISTARASTREAMENTO'),
      passoTenant('reputacao', 'Reputação do motorista', 'DRIVER_REPUTATION'),
      passoTenant('ranking', 'Ranking', 'RANKING_DATA'),
      passoTenant('logs-acao', 'Logs de ação', 'USUARIOLOGACAO'),
      passoTenant('logs-acesso', 'Logs de acesso', 'USUARIOLOGACESSO'),
      passo('apoio-whatsapp', 'Logs de apoio WhatsApp',
        `DELETE FROM "APOIO_WHATSAPP_LOG" WHERE "TENANT_ORIGEM" = $1`,
        `SELECT COUNT(*)::int AS n FROM "APOIO_WHATSAPP_LOG" WHERE "TENANT_ORIGEM" = $1`),
      passoTenant('campanha-convocacao', 'Campanha — convocação', 'OPORT_CAMPANHA_CONVOCACAO'),
      passoTenant('convocacoes', 'Convocações', 'CONVOCACAO', ['feedback', 'reabertura', 'webhook', 'whatsapp', 'campanha-convocacao', 'derivacao']),
      passoTenant('campanha-evento', 'Campanha — evento', 'OPORT_CAMPANHA_EVENTO'),
      passoTenant('campanha-viagem', 'Campanha — viagem', 'OPORT_CAMPANHA_VIAGEM'),
      passoTenant('campanha-destino', 'Campanha — destino', 'OPORT_CAMPANHA_DEST'),
      passoTenant('campanhas', 'Campanhas', 'OPORT_CAMPANHA', ['campanha-convocacao', 'campanha-evento', 'campanha-viagem', 'campanha-destino']),
      passoTenant('viagens', 'Viagens', 'VIAGEMMESTRE', [
        'avisos-alerta', 'alertas', 'mensagens', 'conversas', 'historico-sos', 'sos', 'comprovantes',
        'feedback', 'reabertura', 'webhook', 'whatsapp', 'chat', 'comprovante-viagem', 'eventos',
        'ocorrencias', 'rastreamento', 'rastreamento-visao', 'rastreamento-invalidos', 'motorista-viagem', 'veiculo-viagem',
        'convocacoes', 'campanha-viagem', 'derivacao',
      ]),
      passoPorPai('pontos-roteiro', 'Pontos do roteiro', 'ROTEIROPONTOS', 'ROTEIRO', 'IDROTEIRO', 'IDROTEIRO'),
      passoTenant('roteiro-cg', 'Roteiro por cadastro', 'ROTEIRO_CG'),
      passoTenant('roteiros', 'Roteiros', 'ROTEIRO', ['viagens', 'pontos-roteiro', 'roteiro-cg']),
    ],
  },
  wms: {
    nome: 'Operação do estoque',
    detalhe: 'Marque as tabelas. O bloco marca todas. Motivos de baixa globais ficam.',
    passos: [
      passo('itens-espelho', 'Itens do espelho',
        `DELETE FROM "WMS_OPL_ITEM" i USING "WMS_OPL_PEDIDO" p, "WMS_OPL_ARQUIVO" a WHERE i."CD_OPL_PEDIDO" = p."CD_OPL_PEDIDO" AND p."CD_OPL_ARQUIVO" = a."CD_OPL_ARQUIVO" AND a."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "WMS_OPL_ITEM" i JOIN "WMS_OPL_PEDIDO" p ON i."CD_OPL_PEDIDO" = p."CD_OPL_PEDIDO" JOIN "WMS_OPL_ARQUIVO" a ON p."CD_OPL_ARQUIVO" = a."CD_OPL_ARQUIVO" WHERE a."TENANT_ID" = $1`),
      passo('pedidos-espelho', 'Pedidos do espelho',
        `DELETE FROM "WMS_OPL_PEDIDO" p USING "WMS_OPL_ARQUIVO" a WHERE p."CD_OPL_ARQUIVO" = a."CD_OPL_ARQUIVO" AND a."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "WMS_OPL_PEDIDO" p JOIN "WMS_OPL_ARQUIVO" a ON p."CD_OPL_ARQUIVO" = a."CD_OPL_ARQUIVO" WHERE a."TENANT_ID" = $1`,
        ['itens-espelho']),
      passo('itens-validacao', 'Itens da validação',
        `DELETE FROM "WMS_CARGA_VALIDACAO_ITEM" i USING "WMS_CARGA_VALIDACAO" v WHERE i."CD_VALIDACAO" = v."CD_VALIDACAO" AND v."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "WMS_CARGA_VALIDACAO_ITEM" i JOIN "WMS_CARGA_VALIDACAO" v ON i."CD_VALIDACAO" = v."CD_VALIDACAO" WHERE v."TENANT_ID" = $1`),
      passo('notas-carga', 'Notas da carga',
        `DELETE FROM "WMS_CARGA_PROGRAMADA_NFE" n USING "WMS_CARGA_PROGRAMADA" c WHERE n."CD_CARGA" = c."CD_CARGA" AND c."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "WMS_CARGA_PROGRAMADA_NFE" n JOIN "WMS_CARGA_PROGRAMADA" c ON n."CD_CARGA" = c."CD_CARGA" WHERE c."TENANT_ID" = $1`),
      passo('linhas-inventario', 'Linhas do inventário',
        `DELETE FROM "WMS_INVENTARIO_LINHA" l USING "WMS_INVENTARIO" i WHERE l."CD_INVENTARIO" = i."CD_INVENTARIO" AND i."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "WMS_INVENTARIO_LINHA" l JOIN "WMS_INVENTARIO" i ON l."CD_INVENTARIO" = i."CD_INVENTARIO" WHERE i."TENANT_ID" = $1`),
      passo('linhas-baixa', 'Linhas da baixa',
        `DELETE FROM "WMS_BAIXA_ESTOQUE_LINHA" l USING "WMS_BAIXA_ESTOQUE" b WHERE l."CD_BAIXA" = b."CD_BAIXA" AND b."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "WMS_BAIXA_ESTOQUE_LINHA" l JOIN "WMS_BAIXA_ESTOQUE" b ON l."CD_BAIXA" = b."CD_BAIXA" WHERE b."TENANT_ID" = $1`),
      passoTenant('movimento-endereco', 'Movimentos de endereço', 'WMS_MOVIMENTO_ENDERECO'),
      passoTenant('ocupacao-endereco', 'Ocupação de endereço', 'WMS_OCUPACAO_ENDERECO'),
      passoTenant('produto-endereco', 'Produto no endereço', 'WMS_PRODUTO_ENDERECO'),
      passoTenant('crossdock-separacao', 'Separação do crossdock', 'WMS_CROSSDOCK_SEPARACAO'),
      passoTenant('crossdock-romaneio-nfe', 'Notas do romaneio', 'WMS_CROSSDOCK_ROMANEIO_NFE'),
      passoTenant('carga-romaneio', 'Romaneio da carga', 'WMS_CARGA_PROGRAMADA_ROMANEIO'),
      passoTenant('crossdock-romaneio', 'Romaneios', 'WMS_CROSSDOCK_ROMANEIO', [
        'crossdock-separacao', 'crossdock-romaneio-nfe', 'carga-romaneio',
      ]),
      passoTenant('crossdock-conf-sku', 'Conferência por SKU', 'WMS_CROSSDOCK_CONF_SKU'),
      passoTenant('crossdock-equipe', 'Equipe da descarga', 'WMS_CROSSDOCK_LOTE_EQUIPE'),
      passoTenant('crossdock-nfe', 'Notas do crossdock', 'WMS_CROSSDOCK_LOTE_NFE'),
      passoTenant('paradas-rota', 'Paradas da rota', 'WMS_CARGA_ROTA_PARADA'),
      passoTenant('rotas-carga', 'Rotas da carga', 'WMS_CARGA_ROTA_OPERACIONAL', ['paradas-rota']),
      passoTenant('separacao', 'Itens da separação', 'WMS_SEPARACAO_PEDIDO_ITEM'),
      passoTenant('liberacao-divergencia', 'Liberação de divergência', 'WMS_EXPEDICAO_LIBERACAO_DIVERGENCIA'),
      passoTenant('liberacao-cobertura', 'Liberação de cobertura', 'WMS_OPL_LIBERACAO_COBERTURA'),
      passoTenant('expedicao', 'Expedição', 'WMS_EXPEDICAO_CARGA'),
      passoTenant('validacao-carga', 'Validação da carga', 'WMS_CARGA_VALIDACAO', ['itens-validacao']),
      passoTenant('reservas', 'Reservas', 'WMS_RESERVA_ESTOQUE_OPL'),
      passoTenant('transferencias', 'Transferências', 'WMS_TRANSFERENCIA_DONO'),
      passoTenant('crossdock-lote', 'Lotes de crossdock', 'WMS_CROSSDOCK_LOTE', [
        'crossdock-nfe', 'crossdock-romaneio', 'crossdock-conf-sku', 'crossdock-equipe',
      ]),
      passoTenant('cargas', 'Cargas', 'WMS_CARGA_PROGRAMADA', [
        'notas-carga', 'itens-validacao', 'validacao-carga', 'paradas-rota', 'rotas-carga',
        'separacao', 'liberacao-divergencia', 'liberacao-cobertura', 'expedicao', 'carga-romaneio',
      ]),
      passoTenant('espelhos', 'Espelhos', 'WMS_OPL_ARQUIVO', ['itens-espelho', 'pedidos-espelho']),
      passoTenant('nf-saida', 'NF de saída', 'WMS_NFE_SAIDA', ['notas-carga']),
      passoTenant('nf-entrada', 'NF de entrada', 'WMS_NFE_ENTRADA', ['crossdock-nfe', 'crossdock-romaneio-nfe']),
      passoTenant('movimentos', 'Movimentos', 'WMS_MOVIMENTO_ESTOQUE'),
      passoTenant('saldo-lote', 'Saldo de lote', 'WMS_INVENTARIO_SALDO_LOTE'),
      passoTenant('inventarios', 'Inventários', 'WMS_INVENTARIO', ['linhas-inventario']),
      passoTenant('snapshot', 'Snapshot diário', 'WMS_ESTOQUE_SNAPSHOT_DIARIO'),
      passoTenant('baixas', 'Baixas', 'WMS_BAIXA_ESTOQUE', ['linhas-baixa']),
      passoTenant('shelf', 'Shelf apontado', 'WMS_SHELF_APONTADO'),
      passoTenant('liberacao-validade', 'Liberação de validade', 'WMS_RECEBIMENTO_LIBERACAO_VALIDADE'),
      passoTenant('envios-vencimento', 'Envios de vencimento', 'WMS_RELATORIO_VENCIMENTO_ENVIO'),
      passoTenant('produto-operacional', 'Produto operacional', 'WMS_PRODUTO_OPERACIONAL'),
      passoTenant('depara', 'De-para', 'WMS_DEPARA_PRODUTO'),
      passoTenant('produtos-dono', 'Produtos do dono', 'WMS_PRODUTO_DONO', ['produto-operacional', 'depara', 'produto-endereco', 'ocupacao-endereco', 'movimento-endereco']),
      passoTenant('sugestao-categoria', 'Log de sugestão de categoria', 'WMS_CATEGORIA_SUGESTAO_JOB_LOG'),
      passoTenant('categorias', 'Categorias', 'WMS_CATEGORIA_PRODUTO'),
      passoTenant('grupos-produto', 'Grupos de produto', 'WMS_GRUPO_PRODUTO', ['categorias']),
      passoTenant('areas', 'Áreas', 'WMS_AREA'),
      passoTenant('docas', 'Docas', 'WMS_DOCA'),
      passoTenant('armazens', 'Armazéns', 'WMS_ARMAZEM', ['areas', 'docas']),
      passoTenant('enderecos', 'Endereços', 'WMS_ENDERECO', ['movimento-endereco', 'ocupacao-endereco', 'produto-endereco']),
      passoTenant('depositos', 'Depósitos', 'WMS_DEPOSITO', ['enderecos']),
      passoTenant('donos', 'Donos do estoque', 'WMS_DONO_ESTOQUE', [
        'transferencias', 'reservas', 'movimentos', 'saldo-lote', 'inventarios', 'snapshot', 'baixas',
        'shelf', 'produtos-dono', 'armazens', 'cargas', 'espelhos', 'nf-saida', 'nf-entrada',
        'liberacao-validade', 'envios-vencimento', 'movimento-endereco', 'ocupacao-endereco',
      ]),
    ],
  },
  pay: {
    nome: 'Atlas Pay',
    detalhe: 'Marque as tabelas. O bloco marca todas. Permissão de usuário e catálogo ficam.',
    passos: [
      passo('fin-evento', 'Eventos da cobrança',
        `DELETE FROM "FIN_COBRANCA_EVENTO" e USING "FIN_COBRANCA" c WHERE e."ID_COBRANCA" = c."ID" AND c."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "FIN_COBRANCA_EVENTO" e JOIN "FIN_COBRANCA" c ON e."ID_COBRANCA" = c."ID" WHERE c."TENANT_ID" = $1`),
      passo('fin-fech-evento', 'Eventos do fechamento',
        `DELETE FROM "FIN_FECHAMENTO_USO_EVENTO" e USING "FIN_FECHAMENTO_USO" f WHERE e."ID_FECHAMENTO" = f."ID" AND f."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "FIN_FECHAMENTO_USO_EVENTO" e JOIN "FIN_FECHAMENTO_USO" f ON e."ID_FECHAMENTO" = f."ID" WHERE f."TENANT_ID" = $1`),
      passoTenant('fin-decisao', 'Decisões de cobrança', 'FIN_COBRANCA_DECISAO'),
      passoTenant('fin-whatsapp', 'Logs de WhatsApp da cobrança', 'FIN_WHATSAPP_LOG'),
      passoTenant('fin-fechamento', 'Fechamento de uso', 'FIN_FECHAMENTO_USO', ['fin-fech-evento']),
      passoTenant('fin-cobranca', 'Cobranças', 'FIN_COBRANCA', ['fin-evento', 'fin-decisao', 'fin-fechamento']),
      passo('fin-componente', 'Componentes do contrato',
        `DELETE FROM "FIN_CONTRATO_COMPONENTE" x USING "FIN_CONTRATO" c WHERE x."ID_CONTRATO" = c."ID" AND c."TENANT_ID" = $1`,
        `SELECT COUNT(*)::int AS n FROM "FIN_CONTRATO_COMPONENTE" x JOIN "FIN_CONTRATO" c ON x."ID_CONTRATO" = c."ID" WHERE c."TENANT_ID" = $1`),
      passoTenant('fin-contrato', 'Contratos', 'FIN_CONTRATO', ['fin-componente']),
      passoTenant('fin-perm-audit', 'Auditoria de permissão', 'FIN_PERM_AUDIT'),
    ],
  },
};

function passo(id, nome, del, cnt, precisa) {
  return { id, nome, del, cnt, precisa: precisa || [] };
}

function passoTenant(id, nome, tabela, precisa) {
  return passo(
    id,
    nome,
    `DELETE FROM "${tabela}" WHERE "TENANT_ID" = $1`,
    `SELECT COUNT(*)::int AS n FROM "${tabela}" WHERE "TENANT_ID" = $1`,
    precisa
  );
}

function passoPorPai(id, nome, tabela, pai, colFilho, colPai, precisa) {
  const onde = `f."TENANT_ID" = $1 OR f."${colFilho}" IN (SELECT p."${colPai}" FROM "${pai}" p WHERE p."TENANT_ID" = $1)`;
  return passo(
    id,
    nome,
    `DELETE FROM "${tabela}" f WHERE ${onde}`,
    `SELECT COUNT(*)::int AS n FROM "${tabela}" f WHERE ${onde}`,
    precisa
  );
}

function catalogo() {
  const lista = [];
  Object.keys(GRUPOS).forEach((gid) => {
    GRUPOS[gid].passos.forEach((p) => {
      lista.push({ ...p, grupo: gid, grupoNome: GRUPOS[gid].nome });
    });
  });
  return lista;
}

function listarGrupos() {
  return Object.keys(GRUPOS).map((id) => ({
    id,
    nome: GRUPOS[id].nome,
    detalhe: GRUPOS[id].detalhe,
    tabelas: GRUPOS[id].passos.map((p) => ({ id: p.id, nome: p.nome, precisa: p.precisa })),
  }));
}

function tabelasValidas(lista) {
  const conhecidas = new Set(catalogo().map((p) => p.id));
  const ids = Array.isArray(lista) ? lista.map((x) => String(x || '').trim()).filter(Boolean) : [];
  return [...new Set(ids)].filter((id) => conhecidas.has(id));
}

function expandir(ids) {
  const todos = catalogo();
  const porId = new Map(todos.map((p) => [p.id, p]));
  const pedido = new Set(tabelasValidas(ids));
  const ativo = new Set(pedido);
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const id of ativo) {
      const p = porId.get(id);
      (p && p.precisa ? p.precisa : []).forEach((dep) => {
        if (porId.has(dep) && !ativo.has(dep)) {
          ativo.add(dep);
          mudou = true;
        }
      });
    }
  }
  return {
    passos: todos.filter((p) => ativo.has(p.id)),
    pedido,
  };
}

async function comManutencaoFinanceira(client, fn) {
  await client.query("SELECT set_config('atlas.fin_evt_manutencao', '1', true)");
  let trocar = false;
  try {
    const pode = await client.query(
      `SELECT pg_has_role(current_user, 'atlas_fin_manutencao', 'USAGE') AS ok`
    );
    trocar = !(pode.rows[0] && pode.rows[0].ok);
  } catch (e) {
    trocar = false;
  }
  if (trocar) await client.query('SET LOCAL ROLE atlas_fin_manutencao');
  try {
    return await fn();
  } finally {
    if (trocar) await client.query('RESET ROLE');
  }
}

async function executarPassos(client, passos, tid, apagar, pedido) {
  const linhas = [];
  for (const p of passos) {
    const rodar = () => client.query(apagar ? p.del : p.cnt, [tid]);
    const r = apagar && p.id === 'fin-evento'
      ? await comManutencaoFinanceira(client, rodar)
      : await rodar();
    const n = apagar ? r.rowCount : Number(r.rows[0] && (r.rows[0].n ?? r.rows[0].N)) || 0;
    if (n) linhas.push({ nome: p.nome, n, grupo: p.grupo, grupoNome: p.grupoNome, inclusa: pedido ? !pedido.has(p.id) : false });
  }
  return linhas;
}

function blocosDe(linhas) {
  const ordem = [];
  const map = new Map();
  linhas.forEach((l) => {
    if (!map.has(l.grupo)) {
      map.set(l.grupo, { id: l.grupo, nome: l.grupoNome, total: 0, linhas: [] });
      ordem.push(l.grupo);
    }
    const b = map.get(l.grupo);
    b.total += l.n;
    b.linhas.push({ nome: l.nome, n: l.n, inclusa: l.inclusa });
  });
  return ordem.map((id) => map.get(id));
}

function tabelaDoPasso(p) {
  const m = String(p.del || '').match(/DELETE FROM "([^"]+)"/i);
  return m ? m[1] : null;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function ident(nome) {
  if (!IDENT.test(String(nome || ''))) throw new Error('identificador invalido');
  return '"' + nome + '"';
}

async function ajustarSequencias(client, tabelas) {
  const sequencias = [];
  for (const tabela of tabelas) {
    if (!IDENT.test(String(tabela || ''))) continue;
    let achadas;
    try {
      achadas = await client.query(
        `SELECT pg_get_serial_sequence(format('%I.%I', 'public', $1::text), a.attname) AS seq,
                a.attname AS coluna
           FROM pg_attribute a
           JOIN pg_class t ON t.oid = a.attrelid
           JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = 'public' AND t.relname = $1::text
            AND a.attnum > 0 AND NOT a.attisdropped
            AND pg_get_serial_sequence(format('%I.%I', 'public', $1::text), a.attname) IS NOT NULL`,
        [tabela]
      );
    } catch (e) {
      sequencias.push({ tabela, erro: 'contador não localizado' });
      continue;
    }
    for (const row of achadas.rows) {
      const seq = row.seq;
      const coluna = row.coluna;
      try {
        if (!IDENT.test(String(coluna || ''))) throw new Error('coluna invalida');
        const adj = await client.query(
          `SELECT setval($1::regclass, GREATEST(COALESCE(m.v, 1), 1), m.v IS NOT NULL) AS atual,
                  CASE WHEN m.v IS NULL THEN 1 ELSE m.v + 1 END AS proximo
             FROM (SELECT MAX(${ident(coluna)})::bigint AS v FROM ${ident(tabela)}) m`,
          [seq]
        );
        const proximo = adj.rows[0] && adj.rows[0].proximo != null ? Number(adj.rows[0].proximo) : null;
        sequencias.push({ seq, proximo: Number.isFinite(proximo) ? proximo : 1 });
      } catch (e) {
        sequencias.push({ seq, erro: 'contador não ajustado' });
      }
    }
  }
  return sequencias;
}

async function previarLimpeza(pool, tenantId, ids) {
  const { passos, pedido } = expandir(ids);
  const client = await pool.connect();
  try {
    const linhas = await executarPassos(client, passos, tenantId, false, pedido);
    return { blocos: blocosDe(linhas) };
  } finally {
    client.release();
  }
}

async function executarLimpeza(pool, tenantId, ids) {
  const { passos, pedido } = expandir(ids);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const linhas = await executarPassos(client, passos, tenantId, true, pedido);
    await client.query('COMMIT');
    let sequencias = [];
    try {
      const tabelas = passos.map(tabelaDoPasso).filter(Boolean);
      sequencias = await ajustarSequencias(client, [...new Set(tabelas)]);
    } catch (e) {
      sequencias = [{ erro: 'as linhas saíram, mas algum contador não foi ajustado' }];
    }
    return { blocos: blocosDe(linhas), sequencias };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (e) { /* já desfeito */ }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  listarGrupos,
  tabelasValidas,
  previarLimpeza,
  executarLimpeza,
  ajustarSequencias,
};
