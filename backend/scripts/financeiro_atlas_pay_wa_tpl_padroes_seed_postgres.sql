-- Atlas Pay — se template de mensagem estiver vazio, grava o modelo padrão do sistema.
-- Não sobrescreve textos já personalizados.

BEGIN;

UPDATE "CONFIGURACAO" c
   SET "VALOR" = v.padrao,
       "DHMAINTENANCE" = CURRENT_TIMESTAMP
  FROM (VALUES
    ('fin_wa_tpl_aviso',
     E'Olá{{saudacao_nome}}!\n\nHá uma fatura Atlas Pay em aberto (#{{id}}, {{modalidade}}) no valor de {{valor}}{{linha_vencimento}}.\nQualquer dúvida, fale com a Atlas Cargo.'),
    ('fin_wa_tpl_pix',
     E'Olá{{saudacao_nome}}!\n\nSegue a chave PIX para pagamento da fatura Atlas Pay #{{id}} — {{valor}}{{linha_venc_curto}}.\n\n{{bloco_pix}}Após o pagamento, envie o comprovante. Obrigado.'),
    ('fin_wa_tpl_baixa_pagador',
     E'Olá{{saudacao_nome}}!\n\nConfirmamos o recebimento da fatura Atlas Pay #{{id}} ({{modalidade}}) no valor de {{valor}}.\n{{linha_ajuste}}Obrigado. Qualquer dúvida, fale com a Atlas Cargo.'),
    ('fin_wa_tpl_baixa_tenant',
     E'Olá{{saudacao_nome}}!\n\nAtlas Pay — baixa registrada.\nFatura #{{id}} ({{modalidade}}) no valor de {{valor}} foi quitada pelo pagador.\n{{linha_ajuste}}Controle operacional.')
  ) AS v(chave, padrao)
 WHERE c."CHAVE" = v.chave
   AND TRIM(COALESCE(c."VALOR", '')) = '';

COMMIT;
