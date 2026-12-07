'use strict';

const { getSgUser } = require('../utils/audit');
const { tenantIdForRequest } = require('../utils/tenant-context');
const { ehTenantDemo } = require('../utils/demo-apresentacao');
const { buildBiCenarioBaseHtml } = require('../services/wms-bi-cenario-base-html.service');

function htmlBiDemonstracao() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>BI · Demonstração</title>
<style>
  body{margin:0;background:#04140f;color:#e8f5ef;font-family:"Segoe UI",sans-serif}
  main{max-width:720px;margin:0 auto;padding:48px 24px}
  h1{font-size:28px;margin:0 0 8px}
  p{color:#b8cec4}
  ul{list-style:none;padding:0;display:grid;gap:12px}
  li{background:#061a14;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:16px 18px;font-size:18px;font-weight:650}
</style>
</head>
<body>
<main>
  <h1>Demonstração</h1>
  <p>Somente os clientes deste ambiente.</p>
  <ul>
    <li>Cliente 01</li>
    <li>Cliente 02</li>
  </ul>
</main>
<script>try{if(location.search)history.replaceState(null,'',location.pathname);}catch(e){}</script>
</body>
</html>`;
}

/**
 * GET /api/wms/bi/cenario-base.html
 * BI dedicado: Colombo/PR → Joinville ou Araquari/SC (pauta reunião)
 */
async function obterHtml(req, res) {
  try {
    const sg = getSgUser(req);
    if (!sg) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(401).send(
        '<!DOCTYPE html><html><body style="font-family:Segoe UI,sans-serif;background:#04140f;color:#e8f5ef;padding:40px">' +
          '<h2>Login necessário</h2><p>Abra o Atlas Cargo, faça login e acesse de novo, ou use <code>?token=SEU_JWT</code>.</p>' +
          '</body></html>'
      );
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (ehTenantDemo(tenantIdForRequest(req))) {
      return res.send(htmlBiDemonstracao());
    }
    res.send(buildBiCenarioBaseHtml());
  } catch (e) {
    console.error('[WMS BI cenário base] html:', e);
    res.status(500).type('html').send('<p>Erro ao abrir BI cenário de base.</p>');
  }
}

module.exports = { obterHtml };
