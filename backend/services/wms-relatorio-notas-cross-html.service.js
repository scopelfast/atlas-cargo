'use strict';

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function linhaNota(n) {
  return (
    '<tr>' +
    `<td class="num">${esc(n.NUMERO_NF || '—')}</td>` +
    `<td class="num">${esc(n.SERIE || '—')}</td>` +
    `<td>${esc(n.XNOME_DEST || '—')}</td>` +
    `<td>${esc(n.ENTRADA || '—')}</td>` +
    `<td>${esc(n.SAIDA || '—')}</td>` +
    `<td>${esc(n.SITUACAO_LABEL || '—')}</td>` +
    '</tr>'
  );
}

function buildNotasCrossHtml({ grupos, totalLinhas, situacaoLabel, filtroDonoLabel, geradoEm }) {
  const dhBr = esc((geradoEm ? new Date(geradoEm) : new Date()).toLocaleString('pt-BR'));
  const corpo = (grupos || []).length
    ? (grupos || []).map((g) => {
      const blocos = (g.embarcadores || []).map((emb) => (
        '<section class="emb">' +
        `<h3>Embarcador: ${esc(emb.EMBARCADOR)} <span>(${(emb.notas || []).length})</span></h3>` +
        '<table><thead><tr><th>NF</th><th>Série</th><th>Destinatário</th><th>Entrada</th><th>Saída</th><th>Situação</th></tr></thead><tbody>' +
        (emb.notas || []).map(linhaNota).join('') +
        '</tbody></table></section>'
      )).join('');
      return `<section class="dono"><h2>${esc(g.LABEL_DONO)}</h2>${blocos}</section>`;
    }).join('')
    : '<p class="vazio">Nenhuma nota nesta situação.</p>';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<title>Notas de cross — WMS</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font-family: system-ui, "Segoe UI", sans-serif; font-size: 10pt; color: #0f172a; margin: 0; padding-bottom: 48px; }
h1 { font-size: 15pt; margin: 0 0 8px; }
.meta { font-size: 9pt; color: #334155; margin-bottom: 14px; line-height: 1.45; }
h2 { font-size: 12pt; margin: 16px 0 8px; border-bottom: 2px solid #0f172a; padding-bottom: 4px; }
h3 { font-size: 10pt; margin: 10px 0 6px; }
h3 span { font-weight: 500; color: #475569; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
th, td { border: 1px solid #334155; padding: 4px 6px; text-align: left; }
thead th { background: #0f172a; color: #fff; }
td.num, th:nth-child(1), th:nth-child(2) { text-align: right; white-space: nowrap; }
p.vazio { color: #64748b; }
.toolbar { position: fixed; bottom: 0; left: 0; right: 0; padding: 10px; background: #f8fafc; border-top: 1px solid #cbd5e1; text-align: center; }
@media print { .toolbar { display: none !important; } body { padding-bottom: 0; } }
</style>
</head>
<body>
<h1>Notas de cross — WMS</h1>
<p class="meta"><strong>Gerado em:</strong> ${dhBr}<br/>
<strong>Filtro dono:</strong> ${esc(filtroDonoLabel || 'Todos')}<br/>
<strong>Situação:</strong> ${esc(situacaoLabel || 'Pendente de entrega')}<br/>
<strong>Notas:</strong> ${totalLinhas != null ? totalLinhas : 0}</p>
<p class="meta">Pendente de entrega: a entrada já encerrou e nenhuma saída baixou a nota. Entregue: a saída baixou. Sem encerrar: a nota está numa entrada e o saldo ainda não entrou.</p>
${corpo}
<div class="toolbar">
<button type="button" id="wmsPrintBtn">Imprimir / PDF</button>
<button type="button" id="wmsCloseBtn">Fechar</button>
</div>
<script>
document.getElementById('wmsPrintBtn')?.addEventListener('click', function () { window.focus(); window.print(); });
document.getElementById('wmsCloseBtn')?.addEventListener('click', function () { window.close(); });
</script>
</body>
</html>`;
}

module.exports = { buildNotasCrossHtml };
