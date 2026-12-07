// backend/controllers/relatorio-convocacoes.controller.js
// Controller para Relatório de Convocações
// Versão: 1.0
// Atlas Cargo

const sql = require('../config/mssql-compat');
const { poolPromise } = require('../config/db');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { getSgUser } = require('../utils/audit');
const {
  enviarUmaMensagemSwitchDigital,
  protocoloInstante,
} = require('../services/whatsapp-switch-digital.service');

function limparTextoErroWhatsApp(texto) {
  let s = String(texto || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/Atendente:\s*(undefined|null|não informado)\s*-?\s*/gi, '');
  s = s.replace(/Número\s*\d[\d\s().-]{7,}\s*:?\s*/gi, '');
  s = s.replace(/\b\d{8,}\b/g, '');
  return s.replace(/\s+/g, ' ').trim().slice(0, 180);
}

function rotuloTipoWhatsApp(tipo) {
  const t = String(tipo || '').trim().toUpperCase();
  if (t === 'PIX_CONFIRMACAO') return 'PIX na confirmação';
  if (t === 'PIX' || t === 'PIX_GERAR_USO') return 'PIX';
  if (t === 'AVISO_ABERTA') return 'Aviso de cobrança aberta';
  if (t === 'BAIXA_PAGADOR') return 'WhatsApp na baixa, para o pagador';
  if (t === 'BAIXA_TENANT') return 'WhatsApp na baixa, para a torre';
  if (t === 'CONVOCACAO') return 'Envio da convocação';
  return t || 'Envio de WhatsApp';
}

async function garantirDispensaWhatsapp(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "WHATSAPP_FALHA_DISPENSA" (
      "ID" bigserial PRIMARY KEY,
      "TENANT_ID" varchar(64) NOT NULL,
      "ORIGEM" varchar(20) NOT NULL,
      "ID_LOG" bigint NOT NULL,
      "TIPO" varchar(30) NOT NULL,
      "DH_DISPENSA" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "SGUSUARIO" varchar(80) NULL
    )
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "UX_WA_FALHA_DISPENSA"
      ON "WHATSAPP_FALHA_DISPENSA" ("TENANT_ID", "ORIGEM", "ID_LOG")
  `);
}

async function listarFalhasWhatsApp(pool, tenantId) {
  await garantirDispensaWhatsapp(pool);
  const conv = await pool.query(
    `SELECT ult."IDLOG", ult."IDCONVOCACAO", ult."MENSAGEM_ERRO", ult."DHENVIO", c."IDVIAGEM"
     FROM (
       SELECT DISTINCT ON ("IDCONVOCACAO")
         "IDCONVOCACAO", "TENANT_ID", "STATUS_ENVIO", "MENSAGEM_ERRO", "DHENVIO", "IDLOG"
       FROM "LOG_ENVIO_WHATSAPP"
       WHERE "TENANT_ID" = $1 AND "IDCONVOCACAO" IS NOT NULL
       ORDER BY "IDCONVOCACAO", "DHENVIO" DESC NULLS LAST, "IDLOG" DESC
     ) ult
     LEFT JOIN "CONVOCACAO" c
       ON c."IDCONVOCACAO" = ult."IDCONVOCACAO" AND c."TENANT_ID" = ult."TENANT_ID"
     WHERE UPPER(TRIM(COALESCE(ult."STATUS_ENVIO", ''))) <> 'ENVIADO'
       AND NOT EXISTS (
         SELECT 1 FROM "WHATSAPP_FALHA_DISPENSA" d
         WHERE d."TENANT_ID" = $1 AND d."ORIGEM" = 'convocacao' AND d."ID_LOG" = ult."IDLOG"
       )`,
    [tenantId]
  );
  const fin = await pool.query(
    `SELECT fin."ID", fin."ID_COBRANCA", fin."TIPO", fin."DETALHE", fin."DH", cob."IDVIAGEM", cob."IDCONVOCACAO"
     FROM (
       SELECT DISTINCT ON ("ID_COBRANCA", "TIPO")
         "ID_COBRANCA", "TIPO", "RESULTADO", "DETALHE", "DH", "ID"
       FROM "FIN_WHATSAPP_LOG"
       WHERE "TENANT_ID" = $1 AND "TIPO" NOT LIKE 'SKIP%'
       ORDER BY "ID_COBRANCA", "TIPO", "DH" DESC, "ID" DESC
     ) fin
     LEFT JOIN "FIN_COBRANCA" cob ON cob."ID" = fin."ID_COBRANCA"
     WHERE fin."RESULTADO" = 'N'
       AND NOT EXISTS (
         SELECT 1 FROM "WHATSAPP_FALHA_DISPENSA" d
         WHERE d."TENANT_ID" = $1 AND d."ORIGEM" = 'financeiro' AND d."ID_LOG" = fin."ID"
       )`,
    [tenantId]
  );
  const itens = [];
  for (const row of conv.rows || []) {
    itens.push({
      onde: 'convocacao',
      origem: 'convocacao',
      idLog: row.IDLOG ?? row.idlog ?? null,
      tipo: 'CONVOCACAO',
      rotulo: rotuloTipoWhatsApp('CONVOCACAO'),
      idViagem: row.IDVIAGEM ?? row.idviagem ?? null,
      idConvocacao: row.IDCONVOCACAO ?? row.idconvocacao ?? null,
      idCobranca: null,
      erro: limparTextoErroWhatsApp(row.MENSAGEM_ERRO ?? row.mensagem_erro) || 'Falha no envio',
      dh: row.DHENVIO ?? row.dhenvio ?? null,
    });
  }
  for (const row of fin.rows || []) {
    itens.push({
      onde: 'financeiro',
      origem: 'financeiro',
      idLog: row.ID ?? row.id ?? null,
      tipo: row.TIPO ?? row.tipo,
      rotulo: rotuloTipoWhatsApp(row.TIPO ?? row.tipo),
      idViagem: row.IDVIAGEM ?? row.idviagem ?? null,
      idConvocacao: row.IDCONVOCACAO ?? row.idconvocacao ?? null,
      idCobranca: row.ID_COBRANCA ?? row.id_cobranca ?? null,
      erro: limparTextoErroWhatsApp(row.DETALHE ?? row.detalhe) || 'Falha no envio',
      dh: row.DH ?? row.dh ?? null,
    });
  }
  itens.sort((a, b) => new Date(b.dh || 0) - new Date(a.dh || 0));
  return itens;
}

const relatorioController = {
  // Buscar dados do relatório com filtros
  buscarRelatorio: async (req, res) => {
    try {
      const {
        dataInicio,
        dataFim,
        status,
        idViagem,
        idConvocacao,
        motorista,
        viagemConfirmada,
        motivoRecusa,
        contratador,
        divergenciaPlacas
      } = req.query;

      const pool = await poolPromise;

      // Construir query base
      let whereConditions = [];
      
      // Função auxiliar para validar valores
      const isValidValue = (value) => {
        if (!value) return false;
        if (typeof value !== 'string') return false;
        const trimmed = value.trim();
        if (trimmed === '' || trimmed === 'undefined' || trimmed === 'null') return false;
        return true;
      };
      
      // Validar e construir condições WHERE apenas se tiverem valor válido
      if (isValidValue(dataInicio)) {
        whereConditions.push('[conv].[DHCONVOCACAO] >= @dataInicio');
      }
      
      if (isValidValue(dataFim)) {
        whereConditions.push('[conv].[DHCONVOCACAO] <= @dataFim');
      }
      
      if (isValidValue(status)) {
        whereConditions.push('[conv].[STATUS] = @status');
      }
      
      if (isValidValue(idViagem) && !isNaN(idViagem.trim())) {
        whereConditions.push('[conv].[IDVIAGEM] = @idViagem');
      }
      
      if (isValidValue(idConvocacao) && !isNaN(idConvocacao.trim())) {
        whereConditions.push('[conv].[IDCONVOCACAO] = @idConvocacao');
      }
      
      if (isValidValue(motorista)) {
        if (!isNaN(motorista.trim())) {
          whereConditions.push('[conv].[CDCADASTRO_MOTORISTA] = @motoristaId');
        } else {
          whereConditions.push('[cg].[RZSOCIAL] LIKE @motorista');
        }
      }
      
      if (viagemConfirmada && (viagemConfirmada === 'true' || viagemConfirmada === '1')) {
        whereConditions.push('EXISTS (SELECT 1 FROM [dbo].[CONVOCACAO] [conv2] WHERE [conv2].[IDVIAGEM] = [conv].[IDVIAGEM] AND [conv2].[TENANT_ID] = [conv].[TENANT_ID] AND [conv2].[STATUS] = \'CONFIRMADA\')');
      } else if (viagemConfirmada && (viagemConfirmada === 'false' || viagemConfirmada === '0')) {
        whereConditions.push('NOT EXISTS (SELECT 1 FROM [dbo].[CONVOCACAO] [conv2] WHERE [conv2].[IDVIAGEM] = [conv].[IDVIAGEM] AND [conv2].[TENANT_ID] = [conv].[TENANT_ID] AND [conv2].[STATUS] = \'CONFIRMADA\')');
      }
      
      if (isValidValue(motivoRecusa) && !isNaN(motivoRecusa.trim())) {
        whereConditions.push('[conv].[CDMOTIVORECUSA] = @motivoRecusa');
      }
      
      if (isValidValue(contratador) && !isNaN(contratador.trim())) {
        whereConditions.push('[v].[CDCONTRATADOR] = @contratador');
      }

      const divPlacasRaw = divergenciaPlacas != null && String(divergenciaPlacas).trim() !== ''
        ? String(divergenciaPlacas).trim().toLowerCase()
        : '';
      if (['1', 'true', 's', 'sim', 'yes'].includes(divPlacasRaw)) {
        whereConditions.push("UPPER(TRIM(COALESCE([conv].[FGCONFIRMACAOPLACAS], ''))) = 'D'");
      }

      whereConditions.unshift('[conv].[TENANT_ID] = @TENANT_ID');

      const whereClause = whereConditions.length > 0 
        ? 'WHERE ' + whereConditions.join(' AND ')
        : '';

      // Query principal - Lista de convocações (alias conv para evitar problema com [c] no PostgreSQL)
      const queryLista = `
        SELECT 
          [conv].[IDCONVOCACAO],
          [conv].[IDVIAGEM],
          [conv].[CDCADASTRO_MOTORISTA],
          UPPER([cg].[RZSOCIAL]) AS [NOME_MOTORISTA],
          [conv].[NRCELULAR],
          [conv].[STATUS],
          [conv].[CDMOTIVORECUSA],
          [mr].[DSMOTIVO] AS [MOTIVO_RECUSA],
          [conv].[DHCONVOCACAO],
          [conv].[DHRESPOSTA],
          [conv].[DHACESSO],
          [conv].[LATITUDE],
          [conv].[LONGITUDE],
          [conv].[SGUSER],
          [conv].[FGCONFIRMACAOPLACAS],
          [conv].[TXTPLACASDIVERGENCIA],
          [conv].[DHMAINTENANCE] AS [DHMAINTENANCE_CONVOCACAO],
          (
            SELECT MAX(COALESCE([vr].[DHPOSICAO], [vr].[DHREGISTRO]))
            FROM [dbo].[VIAGEMRASTREAMENTO] [vr]
            WHERE [vr].[IDVIAGEM] = [conv].[IDVIAGEM]
              AND [vr].[CDCADASTRO] = [conv].[CDCADASTRO_MOTORISTA]
          ) AS [ULTIMA_POSICAO_VIAGEM_DH],
          [v].[IDROTEIRO],
          [v].[DTPREVINICIO],
          [v].[DTPREVFINAL],
          [r].[DSROTEIRO],
          [co].[ESTADO] AS [ORIGEM_ESTADO],
          [co].[NMCIDADE] AS [ORIGEM_CIDADE],
          [cd].[ESTADO] AS [DESTINO_ESTADO],
          [cd].[NMCIDADE] AS [DESTINO_CIDADE],
          [cf].[DSCLASSEFROTA],
          [tv].[DSTIPOVIAGEM],
          UPPER([cg_contratador].[RZSOCIAL]) AS [CONTRATADOR],
          [v].[VLFRETE],
          COALESCE([v].[MOEDA], 'BRL') AS [MOEDA],
          CASE 
            WHEN EXISTS (SELECT 1 FROM [dbo].[CONVOCACAO] [conv2] WHERE [conv2].[IDVIAGEM] = [conv].[IDVIAGEM] AND [conv2].[TENANT_ID] = [conv].[TENANT_ID] AND [conv2].[STATUS] = 'CONFIRMADA')
            THEN 'S' ELSE 'N'
          END AS [VIAGEM_CONFIRMADA]
        FROM [dbo].[CONVOCACAO] [conv]
        LEFT JOIN [dbo].[CADASTROGERAL] [cg] ON [conv].[CDCADASTRO_MOTORISTA] = [cg].[CDCADASTRO]
        LEFT JOIN [dbo].[VIAGEMMESTRE] [v] ON [conv].[IDVIAGEM] = [v].[IDVIAGEM] AND [conv].[TENANT_ID] = [v].[TENANT_ID]
        LEFT JOIN [dbo].[ROTEIRO] [r] ON [v].[IDROTEIRO] = [r].[IDROTEIRO] AND ([r].[TENANT_ID] = [v].[TENANT_ID] OR [r].[TENANT_ID] = 'default')
        LEFT JOIN [dbo].[CIDADE] [co] ON [r].[CDCIDADEORIGEM] = [co].[CDCIDADE]
        LEFT JOIN [dbo].[CIDADE] [cd] ON [r].[CDCIDADEDESTINO] = [cd].[CDCIDADE]
        LEFT JOIN [dbo].[CLASSEFROTA] [cf] ON [v].[CDCLASSEFROTA] = [cf].[CDCLASSEFROTA]
          AND ([cf].[TENANT_ID] = [v].[TENANT_ID] OR [cf].[TENANT_ID] = 'default')
        LEFT JOIN [dbo].[TIPOVIAGEM] [tv] ON [v].[CDTIPOVIAGEM] = [tv].[CDTIPOVIAGEM]
          AND ([tv].[TENANT_ID] = [v].[TENANT_ID] OR [tv].[TENANT_ID] = 'default')
        LEFT JOIN [dbo].[CADASTROGERAL] [cg_contratador] ON [v].[CDCONTRATADOR] = [cg_contratador].[CDCADASTRO] AND [cg_contratador].[TENANT_ID] = [v].[TENANT_ID]
        LEFT JOIN [dbo].[MOTIVORECUSA] [mr] ON [conv].[CDMOTIVORECUSA] = [mr].[CDMOTIVO]
        ${whereClause}
        ORDER BY [conv].[DHCONVOCACAO] DESC
      `;

      let queryEstatisticas = `
        SELECT 
          COUNT(*) AS [TOTAL],
          COUNT(DISTINCT [conv].[IDVIAGEM]) AS [TOTAL_VIAGENS],
          SUM(CASE WHEN [conv].[STATUS] = 'PENDENTE' THEN 1 ELSE 0 END) AS [PENDENTE],
          SUM(
            CASE
              WHEN [conv].[STATUS] = 'PENDENTE'
               AND NOT EXISTS (
                 SELECT 1
                 FROM [dbo].[CONVOCACAO] [convp]
                 WHERE [convp].[IDVIAGEM] = [conv].[IDVIAGEM]
                   AND [convp].[TENANT_ID] = [conv].[TENANT_ID]
                   AND [convp].[STATUS] = 'CONFIRMADA'
               )
              THEN 1
              ELSE 0
            END
          ) AS [PENDENTE_ACIONAVEL],
          SUM(CASE WHEN [conv].[STATUS] = 'ACEITA' THEN 1 ELSE 0 END) AS [ACEITA],
          SUM(CASE WHEN [conv].[STATUS] = 'RECUSADA' THEN 1 ELSE 0 END) AS [RECUSADA],
          SUM(CASE WHEN [conv].[STATUS] = 'CONFIRMADA' THEN 1 ELSE 0 END) AS [CONFIRMADA],
          SUM(CASE WHEN [conv].[STATUS] = 'ACEITA_DESCARTADA' THEN 1 ELSE 0 END) AS [ACEITA_DESCARTADA],
          SUM(CASE WHEN [conv].[DHACESSO] IS NOT NULL THEN 1 ELSE 0 END) AS [COM_ACESSO],
          SUM(CASE WHEN [conv].[DHACESSO] IS NULL THEN 1 ELSE 0 END) AS [SEM_ACESSO],
          SUM(CASE WHEN [conv].[DHRESPOSTA] IS NOT NULL THEN 1 ELSE 0 END) AS [COM_RESPOSTA],
          SUM(CASE WHEN [conv].[DHRESPOSTA] IS NULL THEN 1 ELSE 0 END) AS [SEM_RESPOSTA],
          SUM(
            CASE
              WHEN UPPER(LTRIM(RTRIM(COALESCE([conv].[FGCONFIRMACAOPLACAS], '')))) = 'D'
               AND [conv].[STATUS] = 'PENDENTE'
               AND NOT EXISTS (
                 SELECT 1
                 FROM [dbo].[CONVOCACAO] [convp]
                 WHERE [convp].[IDVIAGEM] = [conv].[IDVIAGEM]
                   AND [convp].[TENANT_ID] = [conv].[TENANT_ID]
                   AND [convp].[STATUS] = 'CONFIRMADA'
               )
              THEN 1
              ELSE 0
            END
          ) AS [DIVERGENCIA_PLACAS]
        FROM [dbo].[CONVOCACAO] [conv]
      `;
      
      if ((motorista && isNaN(motorista)) || (contratador && isValidValue(contratador))) {
        let joins = [];
        if (motorista && isNaN(motorista)) {
          joins.push('LEFT JOIN [dbo].[CADASTROGERAL] [cg] ON [conv].[CDCADASTRO_MOTORISTA] = [cg].[CDCADASTRO]');
        }
        if (contratador && isValidValue(contratador)) {
          joins.push('LEFT JOIN [dbo].[VIAGEMMESTRE] [v] ON [conv].[IDVIAGEM] = [v].[IDVIAGEM] AND [conv].[TENANT_ID] = [v].[TENANT_ID]');
        }
        if (joins.length > 0) {
          queryEstatisticas = queryEstatisticas.replace(
            'FROM [dbo].[CONVOCACAO] [conv]',
            `FROM [dbo].[CONVOCACAO] [conv] ${joins.join(' ')}`
          );
        }
      }
      
      queryEstatisticas += whereClause;

      let queryEstatisticasPorData = `
        SELECT 
          CAST([conv].[DHCONVOCACAO] AS DATE) AS [DATA],
          COUNT(*) AS [TOTAL],
          SUM(CASE WHEN [conv].[STATUS] = 'PENDENTE' THEN 1 ELSE 0 END) AS [PENDENTE],
          SUM(
            CASE
              WHEN [conv].[STATUS] = 'PENDENTE'
               AND NOT EXISTS (
                 SELECT 1
                 FROM [dbo].[CONVOCACAO] [convp]
                 WHERE [convp].[IDVIAGEM] = [conv].[IDVIAGEM]
                   AND [convp].[TENANT_ID] = [conv].[TENANT_ID]
                   AND [convp].[STATUS] = 'CONFIRMADA'
               )
              THEN 1
              ELSE 0
            END
          ) AS [PENDENTE_ACIONAVEL],
          SUM(CASE WHEN [conv].[STATUS] = 'ACEITA' THEN 1 ELSE 0 END) AS [ACEITA],
          SUM(CASE WHEN [conv].[STATUS] = 'RECUSADA' THEN 1 ELSE 0 END) AS [RECUSADA],
          SUM(CASE WHEN [conv].[STATUS] = 'CONFIRMADA' THEN 1 ELSE 0 END) AS [CONFIRMADA]
        FROM [dbo].[CONVOCACAO] [conv]
      `;
      
      if ((motorista && isNaN(motorista)) || (contratador && isValidValue(contratador))) {
        let joins = [];
        if (motorista && isNaN(motorista)) {
          joins.push('LEFT JOIN [dbo].[CADASTROGERAL] [cg] ON [conv].[CDCADASTRO_MOTORISTA] = [cg].[CDCADASTRO]');
        }
        if (contratador && isValidValue(contratador)) {
          joins.push('LEFT JOIN [dbo].[VIAGEMMESTRE] [v] ON [conv].[IDVIAGEM] = [v].[IDVIAGEM] AND [conv].[TENANT_ID] = [v].[TENANT_ID]');
        }
        if (joins.length > 0) {
          queryEstatisticasPorData = queryEstatisticasPorData.replace(
            'FROM [dbo].[CONVOCACAO] [conv]',
            `FROM [dbo].[CONVOCACAO] [conv] ${joins.join(' ')}`
          );
        }
      }
      
      queryEstatisticasPorData += `${whereClause}
        GROUP BY CAST([conv].[DHCONVOCACAO] AS DATE)
        ORDER BY [DATA] DESC`;

      // Criar requests separados para cada query
      const requestLista = pool.request();
      const requestEstatisticas = pool.request();
      const requestEstatisticasPorData = pool.request();

      const tenantId = String(tenantIdForRequest(req) || 'default').trim();
      requestLista.input('TENANT_ID', sql.NVarChar(64), tenantId);
      requestEstatisticas.input('TENANT_ID', sql.NVarChar(64), tenantId);
      requestEstatisticasPorData.input('TENANT_ID', sql.NVarChar(64), tenantId);

      // Aplicar parâmetros em cada request APENAS se forem válidos (mesma lógica do whereClause)
      if (isValidValue(dataInicio)) {
        const dataInicioValue = new Date(dataInicio.trim());
        requestLista.input('dataInicio', sql.DateTime, dataInicioValue);
        requestEstatisticas.input('dataInicio', sql.DateTime, dataInicioValue);
        requestEstatisticasPorData.input('dataInicio', sql.DateTime, dataInicioValue);
      }
      if (isValidValue(dataFim)) {
        const dataFimValue = new Date(dataFim.trim() + ' 23:59:59');
        requestLista.input('dataFim', sql.DateTime, dataFimValue);
        requestEstatisticas.input('dataFim', sql.DateTime, dataFimValue);
        requestEstatisticasPorData.input('dataFim', sql.DateTime, dataFimValue);
      }
      if (isValidValue(status)) {
        const statusValue = status.trim();
        requestLista.input('status', sql.VarChar(50), statusValue);
        requestEstatisticas.input('status', sql.VarChar(50), statusValue);
        requestEstatisticasPorData.input('status', sql.VarChar(50), statusValue);
      }
      if (isValidValue(idViagem) && !isNaN(idViagem.trim())) {
        const idViagemValue = parseInt(idViagem.trim());
        requestLista.input('idViagem', sql.Int, idViagemValue);
        requestEstatisticas.input('idViagem', sql.Int, idViagemValue);
        requestEstatisticasPorData.input('idViagem', sql.Int, idViagemValue);
      }
      if (isValidValue(idConvocacao) && !isNaN(idConvocacao.trim())) {
        const idConvocacaoValue = parseInt(idConvocacao.trim());
        requestLista.input('idConvocacao', sql.Int, idConvocacaoValue);
        requestEstatisticas.input('idConvocacao', sql.Int, idConvocacaoValue);
        requestEstatisticasPorData.input('idConvocacao', sql.Int, idConvocacaoValue);
      }
      if (isValidValue(motorista)) {
        if (!isNaN(motorista.trim())) {
          // Se for número, buscar por ID
          const motoristaIdValue = parseInt(motorista.trim());
          requestLista.input('motoristaId', sql.Int, motoristaIdValue);
          requestEstatisticas.input('motoristaId', sql.Int, motoristaIdValue);
          requestEstatisticasPorData.input('motoristaId', sql.Int, motoristaIdValue);
        } else {
          // Se for texto, buscar por nome
          const motoristaValue = `%${motorista.trim()}%`;
          requestLista.input('motorista', sql.VarChar(200), motoristaValue);
          requestEstatisticas.input('motorista', sql.VarChar(200), motoristaValue);
          requestEstatisticasPorData.input('motorista', sql.VarChar(200), motoristaValue);
        }
      }
      if (isValidValue(motivoRecusa) && !isNaN(motivoRecusa.trim())) {
        const motivoRecusaValue = parseInt(motivoRecusa.trim());
        requestLista.input('motivoRecusa', sql.Int, motivoRecusaValue);
        requestEstatisticas.input('motivoRecusa', sql.Int, motivoRecusaValue);
        requestEstatisticasPorData.input('motivoRecusa', sql.Int, motivoRecusaValue);
      }
      if (isValidValue(contratador) && !isNaN(contratador.trim())) {
        const contratadorValue = parseFloat(contratador.trim());
        requestLista.input('contratador', sql.Decimal(15, 0), contratadorValue);
        requestEstatisticas.input('contratador', sql.Decimal(15, 0), contratadorValue);
        requestEstatisticasPorData.input('contratador', sql.Decimal(15, 0), contratadorValue);
      }

      // Executar queries
      const [listaResult, estatisticasResult, estatisticasPorDataResult] = await Promise.all([
        requestLista.query(queryLista),
        requestEstatisticas.query(queryEstatisticas),
        requestEstatisticasPorData.query(queryEstatisticasPorData)
      ]);

      const lista = listaResult.recordset || [];
      const estatisticas = estatisticasResult.recordset[0] || {};
      const statusFiltro = isValidValue(status) ? status.trim().toUpperCase() : '';
      const confirmadaFiltro = viagemConfirmada === 'true' || viagemConfirmada === '1';
      const incluirViagemSemConvocacao = (!statusFiltro || statusFiltro === 'PENDENTE')
        && !confirmadaFiltro
        && !isValidValue(idConvocacao)
        && !isValidValue(motorista)
        && !['1', 'true', 's', 'sim', 'yes'].includes(divPlacasRaw);
      if (incluirViagemSemConvocacao) {
        const reqSem = pool.request().input('TENANT_ID', sql.NVarChar(64), tenantId);
        let extraWhere = '';
        if (isValidValue(idViagem) && !isNaN(idViagem.trim())) {
          extraWhere += ' AND [v].[IDVIAGEM] = @idViagem';
          reqSem.input('idViagem', sql.Int, parseInt(idViagem.trim(), 10));
        }
        if (isValidValue(contratador) && !isNaN(contratador.trim())) {
          extraWhere += ' AND [v].[CDCONTRATADOR] = @contratador';
          reqSem.input('contratador', sql.Decimal(15, 0), parseFloat(contratador.trim()));
        }
        const semConv = await reqSem.query(`
          SELECT
            NULL AS [IDCONVOCACAO],
            [v].[IDVIAGEM],
            NULL AS [CDCADASTRO_MOTORISTA],
            NULL AS [NOME_MOTORISTA],
            NULL AS [NRCELULAR],
            'SEM_CONVOCACAO' AS [STATUS],
            NULL AS [CDMOTIVORECUSA],
            NULL AS [MOTIVO_RECUSA],
            NULL AS [DHCONVOCACAO],
            NULL AS [DHRESPOSTA],
            NULL AS [DHACESSO],
            NULL AS [LATITUDE],
            NULL AS [LONGITUDE],
            NULL AS [SGUSER],
            NULL AS [FGCONFIRMACAOPLACAS],
            NULL AS [TXTPLACASDIVERGENCIA],
            [v].[DHMAINTENANCE] AS [DHMAINTENANCE_CONVOCACAO],
            NULL AS [ULTIMA_POSICAO_VIAGEM_DH],
            [v].[IDROTEIRO],
            [v].[DTPREVINICIO],
            [v].[DTPREVFINAL],
            [r].[DSROTEIRO],
            [co].[ESTADO] AS [ORIGEM_ESTADO],
            [co].[NMCIDADE] AS [ORIGEM_CIDADE],
            [cd].[ESTADO] AS [DESTINO_ESTADO],
            [cd].[NMCIDADE] AS [DESTINO_CIDADE],
            [cf].[DSCLASSEFROTA],
            [tv].[DSTIPOVIAGEM],
            UPPER([cg_contratador].[RZSOCIAL]) AS [CONTRATADOR],
            [v].[VLFRETE],
            COALESCE([v].[MOEDA], 'BRL') AS [MOEDA],
            'N' AS [VIAGEM_CONFIRMADA]
          FROM [dbo].[VIAGEMMESTRE] [v]
          LEFT JOIN [dbo].[ROTEIRO] [r] ON [v].[IDROTEIRO] = [r].[IDROTEIRO]
            AND ([r].[TENANT_ID] = [v].[TENANT_ID] OR [r].[TENANT_ID] = 'default')
          LEFT JOIN [dbo].[CIDADE] [co] ON [r].[CDCIDADEORIGEM] = [co].[CDCIDADE]
          LEFT JOIN [dbo].[CIDADE] [cd] ON [r].[CDCIDADEDESTINO] = [cd].[CDCIDADE]
          LEFT JOIN [dbo].[CLASSEFROTA] [cf] ON [v].[CDCLASSEFROTA] = [cf].[CDCLASSEFROTA]
            AND ([cf].[TENANT_ID] = [v].[TENANT_ID] OR [cf].[TENANT_ID] = 'default')
          LEFT JOIN [dbo].[TIPOVIAGEM] [tv] ON [v].[CDTIPOVIAGEM] = [tv].[CDTIPOVIAGEM]
            AND ([tv].[TENANT_ID] = [v].[TENANT_ID] OR [tv].[TENANT_ID] = 'default')
          LEFT JOIN [dbo].[CADASTROGERAL] [cg_contratador] ON [v].[CDCONTRATADOR] = [cg_contratador].[CDCADASTRO]
            AND [cg_contratador].[TENANT_ID] = [v].[TENANT_ID]
          WHERE [v].[TENANT_ID] = @TENANT_ID
            AND [v].[FGACTIVE] = 'A'
            AND [v].[FGSITVIAGEM] IN ('P', 'D')
            AND NOT EXISTS (
              SELECT 1 FROM [dbo].[CONVOCACAO] [c0]
              WHERE [c0].[IDVIAGEM] = [v].[IDVIAGEM] AND [c0].[TENANT_ID] = [v].[TENANT_ID]
            )
            ${extraWhere}
          ORDER BY [v].[DTPREVINICIO] ASC
        `);
        const extras = semConv.recordset || [];
        if (extras.length) {
          lista.unshift(...extras);
          const n = extras.length;
          estatisticas.PENDENTE = Number(estatisticas.PENDENTE || 0) + n;
          estatisticas.PENDENTE_ACIONAVEL = Number(estatisticas.PENDENTE_ACIONAVEL || 0) + n;
          estatisticas.TOTAL = Number(estatisticas.TOTAL || 0) + n;
          estatisticas.TOTAL_VIAGENS = Number(estatisticas.TOTAL_VIAGENS || 0) + n;
        }
      }

      res.json({
        lista,
        estatisticas,
        estatisticasPorData: estatisticasPorDataResult.recordset || []
      });
    } catch (err) {
      console.error('Erro ao buscar relatório de convocações:', err);
      const errorMessage = err.message || 'Erro interno ao buscar relatório.';
      res.status(500).json({ 
        error: errorMessage,
        details: process.env.NODE_ENV === 'development' ? err.stack : undefined
      });
    }
  },

  // Buscar estatísticas resumidas (PostgreSQL - alias entre aspas para preservar caso)
  buscarEstatisticas: async (req, res) => {
    const pool = await poolPromise;
    const tenantId = String(tenantIdForRequest(req) || 'default').trim();
    const sqlBase = `
        SELECT 
          COUNT(*)::int AS "TOTAL",
          COUNT(DISTINCT "conv"."IDVIAGEM")::int AS "TOTAL_VIAGENS",
          COALESCE(SUM(CASE WHEN "conv"."STATUS" = 'PENDENTE' THEN 1 ELSE 0 END), 0)::int AS "PENDENTE",
          COALESCE(SUM(
            CASE
              WHEN "conv"."STATUS" = 'PENDENTE'
               AND NOT EXISTS (
                 SELECT 1
                 FROM "CONVOCACAO" "convp"
                 WHERE "convp"."IDVIAGEM" = "conv"."IDVIAGEM"
                   AND "convp"."TENANT_ID" = "conv"."TENANT_ID"
                   AND "convp"."STATUS" = 'CONFIRMADA'
               )
              THEN 1 ELSE 0
            END
          ), 0)::int AS "PENDENTE_ACIONAVEL",
          COALESCE(SUM(CASE WHEN "conv"."STATUS" = 'ACEITA' THEN 1 ELSE 0 END), 0)::int AS "ACEITA",
          COALESCE(SUM(CASE WHEN "conv"."STATUS" = 'RECUSADA' THEN 1 ELSE 0 END), 0)::int AS "RECUSADA",
          COALESCE(SUM(CASE WHEN "conv"."STATUS" = 'CONFIRMADA' THEN 1 ELSE 0 END), 0)::int AS "CONFIRMADA",
          COALESCE(SUM(CASE WHEN "conv"."STATUS" = 'ACEITA_DESCARTADA' THEN 1 ELSE 0 END), 0)::int AS "ACEITA_DESCARTADA",
          COALESCE(SUM(CASE WHEN "conv"."DHACESSO" IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS "COM_ACESSO",
          COALESCE(SUM(CASE WHEN "conv"."DHACESSO" IS NULL THEN 1 ELSE 0 END), 0)::int AS "SEM_ACESSO",
          COALESCE(SUM(CASE WHEN "conv"."DHRESPOSTA" IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS "COM_RESPOSTA",
          COALESCE(SUM(CASE WHEN "conv"."DHRESPOSTA" IS NULL THEN 1 ELSE 0 END), 0)::int AS "SEM_RESPOSTA",
          (COUNT(DISTINCT "conv"."IDVIAGEM") - COUNT(DISTINCT CASE WHEN "conv"."STATUS" = 'CONFIRMADA' THEN "conv"."IDVIAGEM" END))::int AS "VIAGENS_COM_CONVOCACAO_SEM_CONFIRMADA"`;
    const sqlComPlacas = `${sqlBase},
          COALESCE(SUM(
            CASE
              WHEN UPPER(TRIM(COALESCE("conv"."FGCONFIRMACAOPLACAS", ''))) = 'D'
               AND "conv"."STATUS" = 'PENDENTE'
               AND NOT EXISTS (
                 SELECT 1 FROM "CONVOCACAO" "convp"
                 WHERE "convp"."IDVIAGEM" = "conv"."IDVIAGEM"
                   AND "convp"."TENANT_ID" = "conv"."TENANT_ID"
                   AND "convp"."STATUS" = 'CONFIRMADA'
               )
              THEN 1 ELSE 0
            END
          ), 0)::int AS "DIVERGENCIA_PLACAS"
        FROM "CONVOCACAO" "conv"
        WHERE "conv"."TENANT_ID" = $1`;
    const sqlSemPlacas = `${sqlBase}
        FROM "CONVOCACAO" "conv"
        WHERE "conv"."TENANT_ID" = $1`;
    /** Contagens do cadastro (VIAGEMMESTRE) — alinhadas ao grid Gerenciar Viagens / viagens-pendentes. */
    const sqlCadastro = `
        SELECT
          COUNT(*)::int AS "TOTAL_VIAGENS_CADASTRO",
          COUNT(*) FILTER (
            WHERE "v"."FGACTIVE" = 'A'
              AND "v"."FGSITVIAGEM" IN ('P', 'D')
              AND NOT EXISTS (
                SELECT 1
                FROM "CONVOCACAO" "c"
                WHERE "c"."IDVIAGEM" = "v"."IDVIAGEM"
                  AND "c"."TENANT_ID" = "v"."TENANT_ID"
                  AND "c"."STATUS" IN ('ACEITA', 'CONFIRMADA')
              )
          )::int AS "VIAGENS_PENDENTES",
          COUNT(*) FILTER (
            WHERE "v"."FGACTIVE" = 'A'
              AND COALESCE("v"."FGSITVIAGEM", '') NOT IN ('F', 'C')
          )::int AS "VIAGENS_NO_MAPA"
        FROM "VIAGEMMESTRE" "v"
        WHERE "v"."TENANT_ID" = $1`;
    try {
      let result;
      let row = {};
      try {
        result = await pool.query(sqlComPlacas, [tenantId]);
        row = result.rows[0] || {};
      } catch (inner) {
        if (inner.code === '42703') {
          result = await pool.query(sqlSemPlacas, [tenantId]);
          row = result.rows[0] || {};
          row.DIVERGENCIA_PLACAS = 0;
        } else {
          throw inner;
        }
      }
      try {
        const cad = await pool.query(sqlCadastro, [tenantId]);
        const cadRow = cad.rows[0] || {};
        row.TOTAL_VIAGENS_CADASTRO = Number(cadRow.TOTAL_VIAGENS_CADASTRO) || 0;
        row.VIAGENS_PENDENTES = Number(cadRow.VIAGENS_PENDENTES) || 0;
        row.VIAGENS_NO_MAPA = Number(cadRow.VIAGENS_NO_MAPA) || 0;
      } catch (cadErr) {
        console.warn('Estatísticas: falha ao contar VIAGEMMESTRE, usando fallback de convocações:', cadErr.message);
        row.TOTAL_VIAGENS_CADASTRO = Number(row.TOTAL_VIAGENS) || 0;
        row.VIAGENS_PENDENTES = Number(row.VIAGENS_COM_CONVOCACAO_SEM_CONFIRMADA) || 0;
      }
      row.WHATSAPP_ERROS = 0;
      try {
        const falhasWa = await listarFalhasWhatsApp(pool, tenantId);
        row.WHATSAPP_ERROS = falhasWa.length;
      } catch (waErr) {
        console.warn('Estatísticas: falha ao contar WhatsApp com erro:', waErr.message);
      }
      res.json(row);
    } catch (err) {
      console.error('Erro ao buscar estatísticas:', err);
      res.status(500).json({ error: 'Erro interno ao buscar estatísticas.' });
    }
  },

  listarFalhasWhatsApp: async (req, res) => {
    try {
      const pool = await poolPromise;
      const tenantId = String(tenantIdForRequest(req) || 'default').trim();
      const itens = await listarFalhasWhatsApp(pool, tenantId);
      res.json({ total: itens.length, itens });
    } catch (err) {
      console.error('Erro ao listar falhas de WhatsApp:', err);
      res.status(500).json({ error: 'Erro ao listar falhas de WhatsApp.' });
    }
  },

  dispensarFalhaWhatsApp: async (req, res) => {
    try {
      const pool = await poolPromise;
      const tenantId = String(tenantIdForRequest(req) || 'default').trim();
      const origem = String((req.body && req.body.origem) || '').trim();
      const idLog = parseInt(req.body && req.body.idLog, 10);
      if (!['convocacao', 'financeiro'].includes(origem) || !Number.isFinite(idLog) || idLog <= 0) {
        return res.status(400).json({ error: 'Falha inválida.' });
      }
      const itens = await listarFalhasWhatsApp(pool, tenantId);
      const alvo = itens.find((i) => i.origem === origem && Number(i.idLog) === idLog);
      if (!alvo) return res.json({ success: true, jaResolvida: true });
      await pool.query(
        `INSERT INTO "WHATSAPP_FALHA_DISPENSA" ("TENANT_ID", "ORIGEM", "ID_LOG", "TIPO", "SGUSUARIO")
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT ("TENANT_ID", "ORIGEM", "ID_LOG") DO NOTHING`,
        [tenantId, origem, idLog, String(alvo.tipo || '').slice(0, 30), (getSgUser(req) || 'SYSTEM').slice(0, 80)]
      );
      res.json({ success: true });
    } catch (err) {
      console.error('Erro ao dispensar falha de WhatsApp:', err);
      res.status(500).json({ error: 'Erro ao dispensar a falha.' });
    }
  },

  reenviarFalhaWhatsApp: async (req, res) => {
    try {
      const pool = await poolPromise;
      const tenantId = String(tenantIdForRequest(req) || 'default').trim();
      const origem = String((req.body && req.body.origem) || '').trim();
      const idLog = parseInt(req.body && req.body.idLog, 10);
      if (!['convocacao', 'financeiro'].includes(origem) || !Number.isFinite(idLog) || idLog <= 0) {
        return res.status(400).json({ error: 'Falha inválida.' });
      }
      const itens = await listarFalhasWhatsApp(pool, tenantId);
      const alvo = itens.find((i) => i.origem === origem && Number(i.idLog) === idLog);
      if (!alvo) return res.status(404).json({ error: 'Esta falha já saiu da lista.' });

      if (origem === 'convocacao') {
        const idConv = parseInt(alvo.idConvocacao, 10);
        const conv = await pool.query(
          `SELECT "IDCONVOCACAO", "NRCELULAR", "TXTCONVOCACAO"
           FROM "CONVOCACAO"
           WHERE "IDCONVOCACAO" = $1 AND "TENANT_ID" = $2`,
          [idConv, tenantId]
        );
        const row = (conv.rows && conv.rows[0]) || null;
        const texto = row && String(row.TXTCONVOCACAO || row.txtconvocacao || '').trim();
        const numero = row && String(row.NRCELULAR || row.nrcelular || '').replace(/\D/g, '');
        if (!row || !texto) {
          return res.status(422).json({ error: 'Esta convocação não tem texto salvo para reenviar.' });
        }
        if (!numero) {
          return res.status(422).json({ error: 'Esta convocação não tem celular para reenviar.' });
        }
        const r = await enviarUmaMensagemSwitchDigital(pool, req, {
          idConvocacao: idConv,
          numeroCelular: numero,
          corpoMensagem: texto,
          tenantId,
          protocolo: protocoloInstante(new Date(), 'America/Sao_Paulo'),
        });
        if (!r.ok) {
          const bruto = String(r.error || '');
          const msg = /ticket em outro atendimento|conversa em aberto|atendimento em aberto/i.test(bruto)
            ? 'A Switch recusou: este contato já está em outro atendimento. Encerre o ticket lá, ou dispense este alerta.'
            : (limparTextoErroWhatsApp(bruto) || 'Falha no envio');
          return res.status(502).json({ error: msg });
        }
        return res.json({ success: true });
      }

      const finWa = require('../services/financeiro-whatsapp.service');
      const fin = require('../services/financeiro-cobranca.service');
      const idCob = parseInt(alvo.idCobranca, 10);
      if (!Number.isFinite(idCob) || idCob <= 0) {
        return res.status(422).json({ error: 'Esta falha não tem cobrança para reenviar. Dispense se já resolveu.' });
      }
      await finWa.reenviarFalha({
        tenantId,
        id: idCob,
        tipo: alvo.tipo,
        usuario: getSgUser(req) || 'SYSTEM',
        ip: fin.ipDe(req),
        req,
      });
      return res.json({ success: true });
    } catch (err) {
      const status = Number(err && err.statusCode) || 500;
      const bruto = String((err && err.message) || '');
      let msg;
      if (/ticket em outro atendimento|conversa em aberto|atendimento em aberto/i.test(bruto)) {
        msg = 'A Switch recusou: este contato já está em outro atendimento. Encerre o ticket lá, ou dispense este alerta.';
      } else if (status >= 400 && status < 500) {
        msg = bruto || 'Não foi possível reenviar.';
      } else {
        msg = limparTextoErroWhatsApp(bruto) || 'Falha no envio';
      }
      if (status >= 500) console.error('Erro ao reenviar falha de WhatsApp:', err.message || err);
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: msg });
    }
  }
};

module.exports = relatorioController;

