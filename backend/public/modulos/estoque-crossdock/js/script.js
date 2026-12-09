(function () {
  var lotes = [];
  var ocupado = false;
  var cargaAbertaId = null;
  var equipeAtual = [];
  var fichaModo = 'POR_NF';
  var fichaTipo = '';
  var fichaPrevisao = '';
  var painelCarga = null;

  function authHeaders() {
    var headers = { 'Content-Type': 'application/json' };
    var token = localStorage.getItem('token');
    if (token) headers.Authorization = 'Bearer ' + token;
    try {
      var user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user && (user.login || user.SGUSUARIO)) headers['user-login'] = user.login || user.SGUSUARIO;
    } catch (e) {}
    return headers;
  }

  function showMessage(text, type) {
    if (typeof window.showMessage === 'function') {
      window.showMessage(text || '', type || 'info', false);
    }
  }

  function showLoading(titulo, texto, det) {
    var o = document.getElementById('loadingOverlay');
    if (!o) return;
    document.getElementById('loadingTitle').textContent = titulo || 'Carregando';
    document.getElementById('loadingText').textContent = texto || 'Aguarde...';
    document.getElementById('loadingDetalhe').textContent = det || 'Isso pode levar alguns segundos.';
    if (o.parentNode !== document.body) document.body.appendChild(o);
    o.style.display = 'flex';
  }

  function hideLoading() {
    var o = document.getElementById('loadingOverlay');
    if (!o) return;
    o.style.display = 'none';
    var box = document.querySelector('.cdk-container');
    if (o.parentNode === document.body && box) box.insertBefore(o, box.firstChild);
  }

  function yieldPaint() {
    return new Promise(function (r) {
      requestAnimationFrame(function () { requestAnimationFrame(r); });
    });
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function showTab(id) {
    document.querySelectorAll('.cdk-container .tab-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === id);
    });
    document.querySelectorAll('.cdk-container .tab-content').forEach(function (c) {
      c.classList.toggle('active', c.id === 'tab-' + id);
    });
  }

  function dataCodigoCrossdock(agora) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(agora || new Date());
  }

  function escolherCodigoCrossdock(codigos, agora) {
    var dia = dataCodigoCrossdock(agora);
    var prefixo = 'CDK-' + dia + '-';
    var maior = 0;
    (codigos || []).forEach(function (item) {
      var cod = String(item || '').trim().toUpperCase();
      if (cod.indexOf(prefixo) !== 0) return;
      var suf = cod.slice(prefixo.length);
      if (!/^[0-9]+$/.test(suf)) return;
      var n = Number(suf);
      if (Number.isSafeInteger(n) && n > maior) maior = n;
    });
    var proximo = String(maior + 1);
    while (proximo.length < 4) proximo = '0' + proximo;
    return prefixo + proximo;
  }

  function preencherCodigoAutomatico() {
    var el = document.getElementById('novoCodigo');
    if (!el) return;
    var prefixo = 'CDK-' + dataCodigoCrossdock() + '-';
    el.value = escolherCodigoCrossdock(lotes.map(function (l) { return l.CODIGO; }));
    api('/api/wms/recebimento/crossdock/lotes?codigo=' + encodeURIComponent(prefixo), { headers: authHeaders() })
      .then(function (rows) {
        var box = document.getElementById('boxNovoLote');
        if (!el || (box && box.style.display === 'none')) return;
        var lista = Array.isArray(rows) ? rows.map(function (l) { return l.CODIGO; }) : [];
        el.value = escolherCodigoCrossdock(lista);
      })
      .catch(function () {});
  }

  function modoDados(modo) {
    var criando = modo === 'novo';
    var novo = document.getElementById('boxNovoLote');
    var notas = document.getElementById('boxNotasLote');
    var fase = document.getElementById('boxFaseLote');
    if (novo) novo.style.display = criando ? '' : 'none';
    if (notas) notas.style.display = criando ? 'none' : '';
    if (fase) fase.style.display = criando ? 'none' : '';
  }

  function marcarLote(id) {
    var sid = id != null && String(id) !== '' ? String(id) : '';
    var loteSel = document.getElementById('loteSelect');
    var cargaSel = document.getElementById('cargaLote');
    if (loteSel && sid) loteSel.value = sid;
    if (cargaSel && sid) cargaSel.value = sid;
    if (cargaAbertaId && cargaAbertaId !== sid) cargaAbertaId = null;
  }

  function loteAtual() {
    var id = parseInt(document.getElementById('loteSelect').value, 10);
    if (!Number.isFinite(id)) return null;
    for (var i = 0; i < lotes.length; i++) {
      if (parseInt(lotes[i].CD_LOTE, 10) === id) return lotes[i];
    }
    return null;
  }

  function rotuloFase(fase) {
    var f = String(fase || '').toUpperCase();
    if (f === 'RECEBIMENTO') return 'Recebimento';
    if (f === 'SEPARACAO') return 'Separação';
    if (f === 'PRE_EMBARQUE') return 'Pré-embarque';
    if (f === 'EMBARCADO') return 'Embarcado';
    if (f === 'ENCERRADO') return 'Encerrado';
    return fase ? String(fase) : '—';
  }

  function classeFase(fase) {
    var f = String(fase || '').toUpperCase();
    if (f === 'EMBARCADO') return 'badge-ok';
    if (f === 'ENCERRADO') return 'badge-mute';
    if (f === 'SEPARACAO' || f === 'PRE_EMBARQUE') return 'badge-alerta';
    return 'badge-info';
  }

  function badge(texto, classe) {
    return '<span class="badge ' + classe + '">' + esc(texto) + '</span>';
  }

  function rotuloStatusNf(st) {
    var f = String(st || '').toUpperCase();
    if (f === 'ABERTA') return { t: 'Aberta', c: 'badge-info' };
    if (f === 'ENCERRADA') return { t: 'Encerrada', c: 'badge-ok' };
    if (f === 'REABERTA') return { t: 'Reaberta', c: 'badge-alerta' };
    return { t: st ? String(st) : '—', c: 'badge-mute' };
  }

  function rotuloSituacao(st, saida, recebimento, fisica) {
    var f = String(st || '').toUpperCase();
    if (saida) {
      return f === 'SAIU' ? { t: 'Baixada', c: 'badge-ok' } : { t: 'Na carga', c: 'badge-mute' };
    }
    var rec = String(recebimento || '').toUpperCase();
    if (rec === 'ENCERRADA') return { t: 'Encerrada', c: 'badge-ok' };
    if (rec === 'REABERTA') return { t: 'Reaberta', c: 'badge-alerta' };
    if (f === 'SAIU') return { t: 'Saiu', c: 'badge-ok' };
    if (String(fisica || '').toUpperCase() === 'S') return { t: 'Conferida', c: 'badge-info' };
    return { t: 'Sem conferir', c: 'badge-mute' };
  }

  function pastaDoLote(l) {
    if (!l) return { t: 'Aberta', c: 'badge-ok', fechar: true, encerrada: false };
    var q = Number(l.Q_NFES) || 0;
    var no = l.Q_NO_GALPAO != null && l.Q_NO_GALPAO !== '' ? Number(l.Q_NO_GALPAO) : q;
    if (q > 0 && no === 0) return { t: 'Encerrada', c: 'badge-mute', fechar: false, encerrada: true };
    if (String(l.FG_PASTA || 'A').trim().toUpperCase() === 'F') return { t: 'Fechada', c: 'badge-alerta', fechar: false, encerrada: false };
    return { t: 'Aberta', c: 'badge-ok', fechar: true, encerrada: false };
  }

  function rotuloCross(st) {
    var f = String(st || '').toUpperCase();
    if (f === 'PENDENTE') return { t: 'Pendente', c: 'badge-mute' };
    if (f === 'ENTROU') return { t: 'Entrou', c: 'badge-info' };
    if (f === 'SAIU') return { t: 'Saiu', c: 'badge-ok' };
    return { t: st ? String(st) : '—', c: 'badge-mute' };
  }

  function faseBloqueia(fase) {
    var f = String(fase || '').toUpperCase();
    return f === 'EMBARCADO' || f === 'ENCERRADO';
  }

  function api(url, options) {
    return fetch(url, options).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error((j && j.error) || r.statusText || 'Erro');
        return j;
      }).catch(function (e) {
        if (e && e.message && e.message !== 'Unexpected end of JSON input') throw e;
        if (!r.ok) throw new Error(r.statusText || 'Erro');
        throw e;
      });
    });
  }

  function pintarGrid(id, vazio, rows, factory) {
    var host = document.getElementById(id);
    if (!host) return Promise.resolve();
    if (!rows || !rows.length) {
      host.innerHTML = '<p class="hint">' + vazio + '</p>';
      return Promise.resolve();
    }
    return carregarGridEditor().then(function () {
      if (!gridsCdk[id]) gridsCdk[id] = factory();
      gridsCdk[id].render(rows);
    });
  }

  function renderNfes(rows) {
    var lote = loteAtual();
    var lista = Array.isArray(rows) ? rows : [];
    if (!lote) {
      var host = document.getElementById('nfesLista');
      if (host) host.innerHTML = '<p class="hint">Selecione um lote para ver as NF.</p>';
      return;
    }
    var resumo = document.getElementById('notasResumo');
    if (resumo) {
      var saidaLista = operacaoSaida(lote);
      var notas = lista.length;
      var conferidas = 0;
      var fechadas = 0;
      lista.forEach(function (n) {
        if (String(n.FG_FISICA || '').toUpperCase() === 'S') conferidas += 1;
        if (saidaLista) {
          if (String(n.SITUACAO || '').toUpperCase() === 'SAIU') fechadas += 1;
        } else if (String(n.ST_RECEBIMENTO || '').toUpperCase() === 'ENCERRADA') {
          fechadas += 1;
        }
      });
      var antigo = lote.CD_CARGA != null && lote.CD_CARGA !== ''
        ? ' Este lote ainda guarda o código antigo ' + lote.CD_CARGA + '. Ele não marca SAIU.'
        : '';
      resumo.innerHTML = montarContadores([
        { n: notas, t: 'Notas' },
        { n: conferidas, t: 'Conferidas' },
        { n: fechadas, t: saidaLista ? 'Baixadas' : 'Encerradas' }
      ]) + (antigo ? '<p class="hint">' + esc(antigo.trim()) + '</p>' : '');
    }
    pintarGrid('nfesLista', 'Nenhuma NF vinculada a este lote.', lista, function () {
      return new window.GridEditor({
        container: '#nfesLista',
        actionsWidth: '10%',
        showEdit: false,
        deleteTitle: 'Desvincular',
        autoSave: false,
        onBeforeEdit: function () { return false; },
        canDeleteRow: function (row) {
          var atual = loteAtual();
          if (!atual || faseBloqueia(atual.FASE)) return false;
          var s = String(row && row.SITUACAO || '').toUpperCase();
          return s !== 'SAIU' && s !== 'NA_VAN';
        },
        onDelete: function (id) {
          var atual = loteAtual();
          if (!atual) return;
          guardar(function () {
            showLoading('Crossdocking', 'Desvinculando NF...', 'A NF e o saldo permanecem.');
            return yieldPaint().then(function () {
              return api('/api/wms/recebimento/crossdock/lotes/' + atual.CD_LOTE + '/desvincular-nfes', {
                method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdNfes: [id] })
              });
            }).then(function () {
              showMessage('NF desvinculada. A nota não foi apagada e o saldo não mudou.', 'success');
              return carregar();
            });
          });
        },
        columns: [
          { field: 'CD_NFE', header: 'Id', editable: false, isId: true, hidden: true },
          { field: 'NUMERO_NF', header: 'NF', editable: false, width: '14%', align: 'right', format: function (v, row) { return celula(v || row.CD_NFE); } },
          { field: 'CHAVE_NFE', header: 'Chave', editable: false, width: '58%', format: function (v) { return celula(v); } },
          { field: 'VER', header: '', editable: false, sortable: false, width: '12%', format: function (_v, row) {
            return '<button type="button" class="btn-filtro btn-filtro-aplicar btn-ver-nota" data-cd="' + esc(row.CD_NFE) + '">Ver nota</button>';
          } },
          { field: 'SITUACAO', header: 'Onde está', editable: false, width: '18%', format: function (v, row) {
            var st = rotuloSituacao(v, operacaoSaida(loteAtual()), row && row.ST_RECEBIMENTO, row && row.FG_FISICA);
            return badge(st.t, st.c);
          } }
        ]
      });
    });
  }

  function pintarPasta(lote) {
    var btn = document.getElementById('btnPasta');
    var pasta = pastaDoLote(lote);
    if (!btn) return pasta;
    if (!lote || pasta.encerrada) {
      btn.style.display = lote ? '' : 'none';
      btn.disabled = true;
      btn.innerHTML = '<i class="bx bx-lock-alt"></i> Encerrada';
      return pasta;
    }
    btn.style.display = '';
    btn.disabled = false;
    btn.innerHTML = pasta.fechar
      ? '<i class="bx bx-lock-alt"></i> Fechar pasta'
      : '<i class="bx bx-lock-open-alt"></i> Reabrir pasta';
    return pasta;
  }

  function sincronizar() {
    var lote = loteAtual();
    var titulo = document.getElementById('notasTitulo');
    if (!lote) {
      if (titulo) titulo.innerHTML = '<i class="bx bx-list-ul"></i> Notas desta carreta';
      pintarPasta(null);
      renderNfes([]);
      return Promise.resolve();
    }
    if (titulo) titulo.innerHTML = '<i class="bx bx-list-ul"></i> ' + esc(lote.CODIGO || 'Carreta') + ' ' + badge(pastaDoLote(lote).t, pastaDoLote(lote).c);
    pintarPasta(lote);
    return api('/api/wms/recebimento/crossdock/lotes/' + encodeURIComponent(lote.CD_LOTE) + '/nfes', { headers: authHeaders() })
      .then(renderNfes);
  }

  function preencherSelect(manter) {
    var sel = document.getElementById('loteSelect');
    var atual = manter || sel.value;
    sel.innerHTML = '<option value="">Selecione...</option>';
    lotes.forEach(function (l) {
      var o = document.createElement('option');
      o.value = String(l.CD_LOTE);
      var carga = l.CD_CARGA != null && l.CD_CARGA !== '' ? ' · carga ' + l.CD_CARGA : '';
      o.textContent = (l.CODIGO || '') + ' — ' + pastaDoLote(l).t + ' (' + (l.Q_NFES || 0) + ' NF)' + carga;
      sel.appendChild(o);
    });
    if (atual && Array.prototype.some.call(sel.options, function (x) { return x.value === atual; })) sel.value = atual;
    var cargaSel = document.getElementById('cargaLote');
    if (cargaSel) {
      var atualCarga = cargaSel.value;
      cargaSel.innerHTML = '<option value="">Selecione...</option>';
      lotes.forEach(function (l) {
        var o = document.createElement('option');
        o.value = String(l.CD_LOTE);
        o.textContent = (l.CODIGO || '') + ' — ' + (l.NOME || rotuloFase(l.FASE));
        cargaSel.appendChild(o);
      });
      if (atualCarga && Array.prototype.some.call(cargaSel.options, function (x) { return x.value === atualCarga; })) cargaSel.value = atualCarga;
    }
  }

  var gridLotes = null;
  var gridsCdk = {};

  function carregarGridEditor() {
    if (typeof window.GridEditor !== 'undefined') return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = '/js/grid-editor.js';
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Não foi possível carregar o grid.')); };
      document.head.appendChild(s);
    });
  }

  function celula(v) {
    var t = esc(v == null ? '' : v);
    return '<span title="' + t + '">' + t + '</span>';
  }

  function localDestino(row) {
    var cidade = String((row && (row.XMUN_DEST || row.xmun_dest)) || '').trim();
    var uf = String((row && (row.UF_DEST || row.uf_dest)) || '').trim();
    if (uf && cidade) return uf + ' / ' + cidade;
    return uf || cidade;
  }

  function textoDestinatario(row) {
    var nome = String((row && (row.XNOME_DEST || row.xnome_dest)) || '').trim();
    var loc = localDestino(row);
    if (!nome && !loc) return '—';
    if (!nome) return loc;
    if (!loc) return nome;
    return nome + ' | ' + loc;
  }

  function celulaDestinatario(row) {
    var nome = String((row && (row.XNOME_DEST || row.xnome_dest)) || '').trim();
    var loc = localDestino(row);
    if (!nome && !loc) return celula('—');
    var html = '<span class="dest-celula" title="' + esc(textoDestinatario(row)) + '">';
    if (nome) html += '<span class="dest-nome">' + esc(nome) + '</span>';
    if (loc) html += '<span class="dest-cidade">' + (nome ? ' | ' : '') + esc(loc) + '</span>';
    html += '</span>';
    return html;
  }

  function fmtDataHora(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (Number.isNaN(d.getTime())) return '—';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function minutosNaCarreta(inclusao, inicio, fim) {
    if (!fim) return null;
    var fimMs = new Date(fim).getTime();
    if (!Number.isFinite(fimMs)) return null;
    var incMs = inclusao ? new Date(inclusao).getTime() : NaN;
    var iniMs = inicio ? new Date(inicio).getTime() : NaN;
    var comeco = Number.isFinite(iniMs) ? iniMs : null;
    if (Number.isFinite(incMs) && (comeco == null || incMs > comeco)) comeco = incMs;
    if (comeco == null || fimMs < comeco) return 0;
    return Math.round((fimMs - comeco) / 60000);
  }

  function fmtDuracao(min) {
    if (min == null || min === '') return '—';
    var n = Math.round(Number(min));
    if (!Number.isFinite(n) || n < 0) return '—';
    var h = Math.floor(n / 60);
    var m = n % 60;
    if (h && m) return h + ' h ' + m + ' min';
    if (h) return h + ' h';
    return m + ' min';
  }

  function minutosDaPessoa(row) {
    var lote = loteAtual();
    if (lote) {
      var rel = relogioLote(lote);
      return minutosNaCarreta(row.DH_INCLUSAO, rel.inicio, rel.fim);
    }
    return row && row.MINUTOS != null ? row.MINUTOS : null;
  }

  function comoVeio(v) {
    var t = String(v || '').toUpperCase();
    if (t === 'BATIDA' || t === 'ESTIVADA') return 'Batida / estivada';
    if (t === 'PALETIZADA') return 'Paletizada';
    return '—';
  }

  function textoMovimento(row) {
    var fluxo = String(row && row.TP_FLUXO || '').toUpperCase();
    var devSaida = Number(row && row.Q_DEV_SAIDA) || 0;
    if (fluxo === 'ENTRADA' || fluxo === 'SAIDA') {
      var base = fluxo === 'SAIDA' ? 'Saída' : 'Entrada';
      if (devSaida > 0) return base + ' · Devolução da saída ' + devSaida;
      return base;
    }
    var total = Number(row && row.Q_NFES) || 0;
    var entrada = Number(row && row.Q_ENTRADA) || 0;
    var saida = Number(row && row.Q_SAIDA) || 0;
    if (!total || (!entrada && !saida && !devSaida)) return '—';
    var partes = [];
    if (entrada) partes.push(entrada === total ? 'Entrada' : 'Entrada ' + entrada);
    if (saida) partes.push(saida === total ? 'Saída' : 'Saída ' + saida);
    if (devSaida) partes.push(devSaida === total ? 'Devolução da saída' : 'Devolução da saída ' + devSaida);
    return partes.join(' · ');
  }

  function evolucaoDescarga(row) {
    if (row && row.DH_FIM_DESCARGA) return { t: 'Descarregada', c: 'badge-ok' };
    if (row && row.DH_INICIO_DESCARGA) return { t: 'Descarregando', c: 'badge-info' };
    if (row && row.DT_CHEGADA) return { t: 'Chegou', c: 'badge-alerta' };
    return { t: '—', c: 'badge-mute' };
  }

  function rotuloMovimento(row) {
    return String(row && row.TP_FLUXO || '').toUpperCase() === 'SAIDA' ? 'Saída' : 'Entrada';
  }

  function rotuloStatusCarga(st) {
    var s = String(st || 'RECEBIDA').trim().toUpperCase();
    if (s === 'EM_CONFERENCIA') return 'Em conferência';
    if (s === 'CONFERIDA') return 'Conferida';
    if (s === 'EM_SEPARACAO') return 'Em separação';
    if (s === 'PARCIAL') return 'Parcial';
    if (s === 'EXPEDIDA') return 'Expedida';
    return 'Recebida';
  }

  function relogioLote(row) {
    var saida = String(row && row.TP_FLUXO || '').toUpperCase() === 'SAIDA';
    return {
      chegada: row && row.DT_CHEGADA,
      inicio: saida ? row && row.DH_INICIO_CARREGAMENTO : row && row.DH_INICIO_DESCARGA,
      fim: saida ? row && row.DH_FIM_CARREGAMENTO : row && row.DH_FIM_DESCARGA,
      saida: row && row.DH_SAIDA
    };
  }

  function colunasLotes() {
    return [
      { field: 'CD_LOTE', header: 'Id', editable: false, isId: true, hidden: true },
      { field: 'CODIGO', header: 'Código', editable: false, width: '13%', format: function (v) { return celula(v); } },
      { field: 'MOVIMENTO', header: 'Movimento', editable: false, width: '9%', format: function (_v, row) { return celula(rotuloMovimento(row)); } },
      { field: 'STATUS', header: 'Status', editable: false, width: '13%', format: function (_v, row) { return celula(rotuloStatusCarga(row.STATUS_CARGA)); } },
      { field: 'CHEGADA', header: 'Chegada', editable: false, width: '14%', format: function (_v, row) { return celula(fmtDataHora(relogioLote(row).chegada)); } },
      { field: 'INICIO', header: 'Início', editable: false, width: '13%', format: function (_v, row) { return celula(fmtDataHora(relogioLote(row).inicio)); } },
      { field: 'FIM', header: 'Fim', editable: false, width: '13%', format: function (_v, row) { return celula(fmtDataHora(relogioLote(row).fim)); } },
      { field: 'SAIDA', header: 'Saída', editable: false, width: '13%', format: function (_v, row) { return celula(fmtDataHora(relogioLote(row).saida)); } },
      { field: 'Q_NFES', header: 'NF', editable: false, width: '6%', align: 'right', type: 'number', decimal: 0 }
    ];
  }

  function linhasLotes() {
    return lotes.map(function (l) {
      return {
        CD_LOTE: l.CD_LOTE,
        CODIGO: l.CODIGO || '',
        FG_PASTA: l.FG_PASTA || 'A',
        Q_NFES: Number(l.Q_NFES) || 0,
        Q_NO_GALPAO: l.Q_NO_GALPAO != null ? Number(l.Q_NO_GALPAO) : Number(l.Q_NFES) || 0,
        Q_ENTRADA: l.Q_ENTRADA != null ? Number(l.Q_ENTRADA) : 0,
        Q_SAIDA: l.Q_SAIDA != null ? Number(l.Q_SAIDA) : 0,
        Q_DEV_SAIDA: l.Q_DEV_SAIDA != null ? Number(l.Q_DEV_SAIDA) : 0,
        TP_FLUXO: l.TP_FLUXO || 'ENTRADA',
        STATUS_CARGA: l.STATUS_CARGA || 'RECEBIDA',
        DT_CHEGADA: l.DT_CHEGADA || null,
        DH_INICIO_DESCARGA: l.DH_INICIO_DESCARGA || null,
        DH_FIM_DESCARGA: l.DH_FIM_DESCARGA || null,
        DH_INICIO_CARREGAMENTO: l.DH_INICIO_CARREGAMENTO || null,
        DH_FIM_CARREGAMENTO: l.DH_FIM_CARREGAMENTO || null,
        DH_SAIDA: l.DH_SAIDA || null,
        TP_ACONDICIONAMENTO: l.TP_ACONDICIONAMENTO || '',
      };
    });
  }

  function renderTabela() {
    var meta = document.getElementById('lotesMeta');
    var host = document.getElementById('lotesGrid');
    meta.textContent = lotes.length + ' lote(s).';
    if (!host) return Promise.resolve();
    if (!lotes.length) {
      host.innerHTML = '<p class="empty">Nenhum lote com esse filtro.</p>';
      return Promise.resolve();
    }
    return carregarGridEditor().then(function () {
      if (!gridLotes) {
        gridLotes = new window.GridEditor({
          container: '#lotesGrid',
          columns: colunasLotes(),
          actionsWidth: '10%',
          autoSave: false,
          editTitle: 'Abrir',
          canDeleteRow: function () { return false; },
          onBeforeEdit: function (id) {
            marcarLote(id);
            modoDados('lote');
            showTab('dados');
            sincronizar().catch(function (e) { showMessage(e.message, 'error'); });
            return false;
          }
        });
      }
      gridLotes.columns = colunasLotes();
      gridLotes.render(linhasLotes());
    });
  }

  function valorFiltro(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  function carregar() {
    var qs = [];
    function add(nome, id) {
      var v = valorFiltro(id);
      if (v) qs.push(nome + '=' + encodeURIComponent(v));
    }
    add('codigo', 'filtroCodigo');
    add('nome', 'filtroNome');
    add('nf', 'filtroNf');
    add('placa', 'filtroPlaca');
    add('fluxo', 'filtroFluxo');
    add('status', 'filtroStatus');
    add('pasta', 'filtroFase');
    add('modo', 'filtroModo');
    add('embarcador', 'filtroEmbarcador');
    add('chegadaDe', 'filtroChegadaDe');
    add('chegadaAte', 'filtroChegadaAte');
    var url = '/api/wms/recebimento/crossdock/lotes' + (qs.length ? '?' + qs.join('&') : '');
    return api(url, { headers: authHeaders() }).then(function (rows) {
      lotes = Array.isArray(rows) ? rows : [];
      preencherSelect();
      renderTabela();
      return sincronizar();
    });
  }

  function guardar(fn) {
    if (ocupado) return;
    ocupado = true;
    Promise.resolve()
      .then(fn)
      .catch(function (e) { showMessage((e && e.message) || 'Erro na operação.', 'error'); })
      .finally(function () { ocupado = false; hideLoading(); });
  }

  function refsNfe() {
    return Array.from(new Set(String(document.getElementById('nfesInput').value || '').split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean)));
  }

  document.querySelectorAll('.cdk-container .tab-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-tab');
      if (id === 'dados') {
        modoDados(loteAtual() ? 'lote' : 'novo');
        if (!loteAtual()) preencherCodigoAutomatico();
      }
      showTab(id);
      if (id !== 'carga' && id !== 'equipe') return;
      var lote = loteAtual();
      var linhaLote = document.getElementById('equipeLote');
      if (linhaLote) {
        linhaLote.textContent = lote
          ? (lote.CODIGO || '') + (lote.NOME ? ' — ' + lote.NOME : '')
          : 'Selecione a carga no grid.';
      }
      if (!lote) {
        pintarEquipe([]);
        return;
      }
      var sid = String(lote.CD_LOTE);
      var cargaSel = document.getElementById('cargaLote');
      if (cargaSel) cargaSel.value = sid;
      if (cargaAbertaId === sid) {
        if (id === 'equipe') pintarEquipe(equipeAtual);
        return;
      }
      guardar(function () {
        showLoading('Carga', 'Abrindo a carreta...', 'As notas entram paginadas.');
        return yieldPaint().then(abrirCarga);
      });
    });
  });

  document.getElementById('filtroForm').addEventListener('submit', function (e) {
    e.preventDefault();
    showLoading('Crossdocking', 'Filtrando lotes...', 'Aguarde.');
    yieldPaint().then(carregar).then(function () {
      showTab('grid');
    }).catch(function (err) {
      showMessage((err && err.message) || 'Erro ao filtrar.', 'error');
    }).finally(hideLoading);
  });

  document.getElementById('btnLimpar').addEventListener('click', function () {
    ['filtroCodigo', 'filtroNome', 'filtroNf', 'filtroPlaca', 'filtroFluxo', 'filtroStatus', 'filtroFase', 'filtroModo', 'filtroEmbarcador', 'filtroChegadaDe', 'filtroChegadaAte'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    showLoading('Crossdocking', 'Limpando filtro...', 'Aguarde.');
    yieldPaint().then(carregar).then(function () {
    }).catch(function (err) {
      showMessage((err && err.message) || 'Erro ao limpar.', 'error');
    }).finally(hideLoading);
  });

  document.getElementById('novoFluxo').addEventListener('change', function () {
    var rotulo = document.getElementById('lblNovoTipo');
    if (rotulo) rotulo.textContent = this.value === 'SAIDA' ? 'Como vai a carga' : 'Como veio a carga';
  });

  document.getElementById('btnNovo').addEventListener('click', function () {
    modoDados('novo');
    showTab('dados');
    preencherCodigoAutomatico();
    document.getElementById('novoNome').focus();
  });

  document.getElementById('loteSelect').addEventListener('change', function () {
    marcarLote(document.getElementById('loteSelect').value);
    renderTabela();
    sincronizar().catch(function (e) { showMessage(e.message, 'error'); });
  });

  document.getElementById('btnCriar').addEventListener('click', function () {
    var janela = document.getElementById('novoJanela');
    if (janela && janela.validity && janela.validity.badInput) {
      showMessage('Informe a data e a hora da previsão.', 'error');
      return;
    }
    guardar(function () {
      showLoading('Crossdocking', 'Criando lote...', 'Aguarde.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            nome: document.getElementById('novoNome').value.trim(),
            dhJanelaExpedicao: janela.value || null,
            observacao: document.getElementById('novoObs').value.trim(),
            fluxo: document.getElementById('novoFluxo').value,
            modoRecebimento: document.getElementById('novoModo').value,
            tpAcondicionamento: document.getElementById('novoTipo').value || null
          })
        });
      }).then(function (j) {
        document.getElementById('novoCodigo').value = '';
        document.getElementById('novoNome').value = '';
        document.getElementById('novoJanela').value = '';
        document.getElementById('novoObs').value = '';
        document.getElementById('novoFluxo').value = 'ENTRADA';
        document.getElementById('novoModo').value = 'POR_NF';
        document.getElementById('novoTipo').value = '';
        var rotuloTipo = document.getElementById('lblNovoTipo');
        if (rotuloTipo) rotuloTipo.textContent = 'Como veio a carga';
        var codigoCriado = j && j.lote && j.lote.CODIGO ? String(j.lote.CODIGO) : '';
        showMessage(codigoCriado ? ('Lote ' + codigoCriado + ' criado. O saldo não foi alterado.') : 'Lote criado. O saldo não foi alterado.', 'success');
        return carregar().then(function () {
          if (j && j.lote && j.lote.CD_LOTE != null) {
            marcarLote(j.lote.CD_LOTE);
            renderTabela();
            modoDados('lote');
            showTab('dados');
            return sincronizar();
          }
        });
      });
    });
  });

  document.getElementById('btnVincular').addEventListener('click', function () {
    var lote = loteAtual();
    var refs = refsNfe();
    if (!lote) return showMessage('Selecione o lote.', 'error');
    if (!refs.length) return showMessage('Informe a NF pelo código ou pela chave.', 'error');
    guardar(function () {
      showLoading('Crossdocking', 'Vinculando NF...', 'O saldo não será alterado.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/vincular-nfes', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdNfes: refs })
        });
      }).then(function (j) {
        document.getElementById('nfesInput').value = '';
        var entrou = j.vinculados || 0;
        var pedido = j.solicitados || 0;
        if (!entrou) {
          showMessage('Nenhuma NF entrou nesta carga. O saldo não mudou.', 'warning');
        } else {
          showMessage('NF vinculadas: ' + entrou + ' de ' + pedido + '. O saldo não mudou.', 'success');
        }
        return carregar();
      });
    });
  });

  document.getElementById('btnPasta').addEventListener('click', function () {
    var lote = loteAtual();
    if (!lote) return showMessage('Selecione a carreta.', 'error');
    var pasta = pastaDoLote(lote);
    if (pasta.encerrada) return;
    var fechar = pasta.fechar;
    guardar(function () {
      showLoading('Crossdocking', fechar ? 'Fechando a pasta...' : 'Reabrindo a pasta...', 'As notas que já estão nela seguem.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/pasta', {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ fechar: fechar })
        });
      }).then(function () {
        showMessage(fechar
          ? 'Pasta fechada. Não entra mais nota. O que ficou no galpão segue.'
          : 'Pasta aberta. Pode entrar nota de novo.', 'success');
        return carregar();
      });
    });
  });

  document.getElementById('nfesLista').addEventListener('click', function (ev) {
    var ver = ev.target.closest('.btn-ver-nota');
    if (ver) {
      ev.preventDefault();
      verNotaRecebimento(ver.getAttribute('data-cd'));
      return;
    }
    var btn = ev.target.closest('.btn-desvincular');
    if (!btn) return;
    var lote = loteAtual();
    if (!lote) return;
    guardar(function () {
      showLoading('Crossdocking', 'Desvinculando NF...', 'A NF e o saldo permanecem.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/desvincular-nfes', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdNfes: [btn.getAttribute('data-cd')] })
        });
      }).then(function () {
        showMessage('NF desvinculada. A nota não foi apagada e o saldo não mudou.', 'success');
        return carregar();
      });
    });
  });

  var paginaNotas = 1;

  function fmtDoc(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.length !== 14) return v || '—';
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }

  function fmtData(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleDateString('pt-BR');
  }

  function fmtQtd(v) {
    var n = Number(String(v == null ? '' : v).replace(',', '.'));
    if (!Number.isFinite(n)) return v || '—';
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
  }

  function fmtMoeda(v) {
    var n = Number(String(v == null ? '' : v).replace(',', '.'));
    if (!Number.isFinite(n)) return v || '—';
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fecharEspelhoNota() {
    var modal = document.getElementById('cdkNfModal');
    if (modal) modal.style.display = 'none';
  }

  function verNotaRecebimento(cd) {
    if (!cd) return;
    var modal = document.getElementById('cdkNfModal');
    var host = document.getElementById('cdkNfConteudo');
    if (!modal || !host) return;
    if (modal.parentNode !== document.body) document.body.appendChild(modal);
    modal.style.display = 'flex';
    host.innerHTML = '<p class="hint">Carregando…</p>';
    api('/api/wms/recebimento/documentos/' + encodeURIComponent(cd), { headers: authHeaders() }).then(function (doc) {
      var linhas = doc.LINHAS_JSON;
      if (typeof linhas === 'string') {
        try { linhas = JSON.parse(linhas); } catch (e) { linhas = []; }
      }
      if (!Array.isArray(linhas)) linhas = [];
      var dono = doc.CD_DONO ? ('Dono ' + doc.CD_DONO) : 'Sem dono';
      var html = '<div class="nf-head-compact">' +
        '<div class="nf-col"><h4>Nota</h4>' +
        '<div class="nf-line"><strong>Número:</strong> ' + esc(doc.NUMERO_NF || '—') + ' / ' + esc(doc.SERIE || '—') + '</div>' +
        '<div class="nf-line"><strong>Chave:</strong> ' + esc(doc.CHAVE_NFE || '—') + '</div>' +
        '<div class="nf-line"><strong>Emissão:</strong> ' + esc(fmtData(doc.DH_EMISSAO)) + '</div>' +
        '<div class="nf-line"><strong>Status:</strong> ' + esc(doc.ST_RECEBIMENTO || 'ABERTA') + '</div>' +
        '<div class="nf-line"><strong>Dono:</strong> ' + esc(dono) + '</div></div>' +
        '<div class="nf-col"><h4>Emitente</h4>' +
        '<div class="nf-line">' + esc(doc.XNOME_EMIT || '—') + '</div>' +
        '<div class="nf-line"><strong>CNPJ:</strong> ' + esc(fmtDoc(doc.CNPJ_EMITENTE)) + '</div></div>' +
        '<div class="nf-col"><h4>Destinatário</h4>' +
        '<div class="nf-line">' + esc(textoDestinatario(doc)) + '</div>' +
        '<div class="nf-line"><strong>CNPJ:</strong> ' + esc(fmtDoc(doc.CNPJ_DEST)) + '</div></div></div>';
      if (!linhas.length) {
        html += '<p class="hint">Sem itens nesta nota.</p>';
      } else {
        html += '<div class="nf-itens-scroll"><table class="wms-sep-table"><thead><tr><th class="td-right">Item</th><th>Código</th><th>Descrição</th><th>Un.</th><th class="td-right">Qtd.</th><th class="td-right">V. unit.</th></tr></thead><tbody>';
        linhas.forEach(function (it) {
          html += '<tr><td class="td-right">' + esc(it.nItem || '') + '</td><td>' + esc(it.cProd || '—') + '</td><td>' + esc(it.xProd || '—') + '</td><td>' + esc(it.uCom || '—') + '</td><td class="td-right">' + esc(fmtQtd(it.qCom)) + '</td><td class="td-right">' + esc(fmtMoeda(it.vUnCom)) + '</td></tr>';
        });
        html += '</tbody></table></div>';
      }
      host.innerHTML = html;
    }).catch(function (e) {
      host.innerHTML = '<p class="hint">' + esc(e.message || 'Não foi possível abrir a nota.') + '</p>';
    });
  }

  document.getElementById('btnFecharNfEspelho').addEventListener('click', fecharEspelhoNota);
  document.getElementById('cdkNfModal').addEventListener('click', function (ev) {
    if (ev.target.id === 'cdkNfModal') fecharEspelhoNota();
  });

  function cargaId() {
    var n = parseInt(document.getElementById('cargaLote').value, 10);
    return Number.isFinite(n) ? n : null;
  }

  function loteDaCarga() {
    var id = cargaId();
    for (var i = 0; i < lotes.length; i++) {
      if (parseInt(lotes[i].CD_LOTE, 10) === id) return lotes[i];
    }
    return null;
  }

  function localInput(v) {
    if (!v) return '';
    var d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function montarContadores(itens) {
    var html = '<div class="cdk-contadores cdk-contadores-' + itens.length + '">';
    itens.forEach(function (it) {
      var n = Number(it.n) || 0;
      var cls = 'cdk-contador' + (it.ativo ? ' ativo' : '');
      var inner = '<strong>' + n + '</strong><span>' + it.t + '</span>';
      html += it.btn
        ? '<button type="button" id="' + it.id + '" class="' + cls + '">' + inner + '</button>'
        : '<div class="' + cls + '">' + inner + '</div>';
    });
    return html + '</div>';
  }

  function pintarPainel(t) {
    painelCarga = t || null;
    var el = document.getElementById('cargaPainel');
    if (!t) { el.textContent = ''; return; }
    var saida = operacaoSaida(null);
    el.innerHTML = montarContadores([
      { n: t.importadas, t: 'Notas' },
      { n: t.fisicas, t: 'Conferidas' },
      { n: saida ? t.sairam : t.encerradas, t: saida ? 'Baixadas' : 'Encerradas' }
    ]);
  }

  function carregarNotas() {
    var id = cargaId();
    if (!id) return Promise.resolve();
    var url = '/api/wms/recebimento/crossdock/lotes/' + id + '/notas?page=' + paginaNotas + '&pageSize=50';
    return api(url, { headers: authHeaders() }).then(function (j) {
      pintarPainel(j.totais);
      var host = document.getElementById('cargaNotas');
      var rows = j.notas || [];
      if (!rows.length) {
        host.innerHTML = '<p class="hint">Nenhuma nota nesta página.</p>';
        return;
      }
      pintarGrid('cargaNotas', 'Nenhuma nota nesta página.', rows, function () {
        return new window.GridEditor({
          container: '#cargaNotas',
          showActions: false,
          autoSave: false,
          columns: [
            { field: 'CD_NFE', header: 'Id', editable: false, isId: true, hidden: true },
            { field: 'FG_FISICA', header: operacaoSaida(null) ? 'Conferida' : 'Na doca', editable: false, sortable: false, width: '7%', format: function (_v, row) {
              return '<input type="checkbox" class="nf-fisica" data-cd="' + esc(row.CD_NFE) + '"' + (row.FG_FISICA === 'S' ? ' checked' : '') + '>';
            } },
            { field: 'CD_NFE_VIS', header: 'Código', editable: false, width: '7%', align: 'right', format: function (_v, row) { return celula(row.CD_NFE); } },
            { field: 'NUMERO_NF', header: 'NF', editable: false, width: '7%', align: 'right', format: function (v, row) { return celula(v || row.CD_NFE); } },
            { field: 'SERIE', header: 'Série', editable: false, width: '5%', align: 'right', format: function (v) { return celula(v); } },
            { field: 'XNOME_DEST', header: 'Destinatário', editable: false, width: '46%', format: function (_v, row) { return celulaDestinatario(row); } },
            { field: 'valor', header: 'Valor', editable: false, width: '8%', align: 'right', format: function (v) { return celula(fmtMoeda(v)); } },
            { field: 'VER', header: 'Ver', editable: false, sortable: false, width: '8%', format: function (_v, row) {
              return '<button type="button" class="btn-filtro btn-filtro-aplicar btn-ver-nota" data-cd="' + esc(row.CD_NFE) + '">Ver nota</button>';
            } },
            { field: 'SITUACAO', header: 'Onde está', editable: false, width: '12%', format: function (v, row) {
              var sit = rotuloSituacao(v || row.ST_CROSS, operacaoSaida(null), row && row.ST_RECEBIMENTO, row && row.FG_FISICA);
              var extra = String(row.TP_ENTRADA || '').toUpperCase() === 'RETORNO' ? ' ' + badge('Retorno', 'badge-alerta') : '';
              return badge(sit.t, sit.c) + extra;
            } }
          ]
        });
      });
    });
  }

  function carregarSkus() {
    var id = cargaId();
    var host = document.getElementById('cargaSkus');
    if (!id) { host.innerHTML = ''; return Promise.resolve(); }
    return api('/api/wms/recebimento/crossdock/lotes/' + id + '/skus', { headers: authHeaders() }).then(function (j) {
      if (j.pulada) {
        host.innerHTML = '';
        return;
      }
      if (!j.itens.length) {
        host.innerHTML = '<p class="hint">Sem itens nas notas desta carga.</p>';
        return;
      }
      var itens = (j.itens || []).map(function (i, idx) {
        i._id = i.cProd || String(idx);
        return i;
      });
      pintarGrid('cargaSkus', 'Sem itens nas notas desta carga.', itens, function () {
        return new window.GridEditor({
          container: '#cargaSkus',
          showActions: false,
          autoSave: false,
          columns: [
            { field: '_id', header: 'Id', editable: false, isId: true, hidden: true },
            { field: 'cProd', header: 'Produto', editable: false, width: '16%', format: function (v) { return celula(v); } },
            { field: 'xProd', header: 'Descrição', editable: false, width: '34%', format: function (v) { return celula(v); } },
            { field: 'unidade', header: 'Un.', editable: false, width: '8%', format: function (v) { return celula(v); } },
            { field: 'qtdTotal', header: 'Total', editable: false, width: '12%', align: 'right', format: function (v) { return celula(v); } },
            { field: 'qtdConferida', header: 'Conferida', editable: false, sortable: false, width: '16%', align: 'right', format: function (v, row) {
              return '<input class="sku-conf form-control" data-cprod="' + esc(row.cProd) + '" value="' + esc(v) + '">';
            } },
            { field: 'diferenca', header: 'Diferença', editable: false, width: '14%', align: 'right', format: function (v) { return celula(v); } }
          ]
        });
      }).then(function () {
        if (!j.bate) host.insertAdjacentHTML('beforeend', '<p class="hint">Ainda há diferença. A separação não libera.</p>');
      });
    });
  }

  function operacaoSaida(lote) {
    var fluxo = lote && lote.TP_FLUXO;
    if (!fluxo) {
      var id = cargaId();
      var achado = lotes.find(function (l) { return String(l.CD_LOTE) === String(id); });
      fluxo = achado && achado.TP_FLUXO;
    }
    return String(fluxo || '').toUpperCase() === 'SAIDA';
  }

  function textoFicha(id, texto) {
    var el = document.getElementById(id);
    if (!el) return;
    var t = texto && String(texto).trim() && String(texto).trim() !== '—' ? String(texto).trim() : '—';
    el.textContent = t;
    el.classList.toggle('vazio', t === '—');
  }

  function pintarDadosLote(lote, saida) {
    var codigo = document.getElementById('loteFichaCodigo');
    var nome = document.getElementById('loteFichaNome');
    var chip = document.getElementById('loteFichaMov');
    if (codigo) codigo.textContent = lote.CODIGO || '—';
    if (nome) {
      nome.textContent = lote.NOME || '';
      nome.hidden = !lote.NOME;
    }
    if (chip) {
      chip.textContent = saida ? 'Saída' : 'Entrada';
      chip.classList.toggle('saida', !!saida);
    }
    textoFicha('loteFichaModo', fichaModo === 'BLOCADO_SKU' ? 'Blocada por SKU' : 'Separada por NF');
    textoFicha('loteFichaTipo', comoVeio(fichaTipo));
    textoFicha('loteFichaPrev', fmtDataHora(lote.DT_PREVISAO_SAIDA || lote.DH_JANELA_EXPEDICAO));
    textoFicha('loteFichaObs', lote.OBSERVACAO);
  }

  function aplicarFicha(saida) {
    var titulo = document.getElementById('cargaTitulo');
    var hint = document.getElementById('cargaFichaHint');
    var grupo = document.getElementById('cargaGrupoOperacao');
    var ini = document.getElementById('lblCargaInicio');
    var fim = document.getElementById('lblCargaFim');
    var tipo = document.getElementById('loteFichaTipoRotulo');
    var equipe = document.getElementById('cargaGrupoEquipe');
    if (titulo) titulo.textContent = saida ? 'Saída' : 'Entrada';
    if (hint) hint.textContent = saida
      ? 'O veículo chega, carrega e sai. Início e fim são o carregamento. O saldo entrou na entrada. Baixar saída tira do saldo a quantidade das notas conferidas.'
      : 'O veículo chega, descarrega e sai. Início e fim são a descarga. Encerrar notas grava o saldo das que chegaram.';
    var boxEnc = document.getElementById('boxEncerrarCarreta');
    if (boxEnc) boxEnc.hidden = !!saida;
    var boxEmb = document.getElementById('boxCargaEmbarcador');
    if (boxEmb) boxEmb.hidden = !!saida;
    var boxImp = document.getElementById('boxImportarNotas');
    if (boxImp) boxImp.hidden = !!saida;
    var btnBaixa = document.getElementById('btnBaixarSaida');
    if (btnBaixa) btnBaixa.hidden = !saida;
    var btnMarcar = document.getElementById('btnMarcarTodas');
    if (btnMarcar) {
      btnMarcar.innerHTML = saida
        ? '<i class="bx bx-check-square"></i> Conferir carregamento'
        : '<i class="bx bx-check-square"></i> Marcar todas na doca';
    }
    if (grupo) grupo.textContent = saida ? 'Carregamento' : 'Descarga';
    if (ini) ini.textContent = saida ? 'Início do carregamento' : 'Início da descarga';
    if (fim) fim.textContent = saida ? 'Fim do carregamento' : 'Fim da descarga';
    if (tipo) tipo.textContent = saida ? 'Como vai a carga' : 'Como veio a carga';
    if (equipe) equipe.textContent = saida ? 'Equipe do carregamento' : 'Equipe da descarga';
  }

  function abrirCarga() {
    var id = cargaId();
    if (!id) return Promise.resolve();
    paginaNotas = 1;
    return api('/api/wms/recebimento/crossdock/lotes/' + id + '/dados', { headers: authHeaders() }).then(function (j) {
      var lote = j.carga || {};
      fichaModo = lote.MODO_RECEBIMENTO || 'POR_NF';
      fichaTipo = lote.TP_ACONDICIONAMENTO || '';
      fichaPrevisao = localInput(lote.DT_PREVISAO_SAIDA || lote.DH_JANELA_EXPEDICAO);
      document.getElementById('cargaPlaca').value = lote.PLACA || '';
      document.getElementById('cargaMotorista').value = lote.MOTORISTA || '';
      document.getElementById('cargaChegada').value = localInput(lote.DT_CHEGADA);
      document.getElementById('cargaNotaTransporte').value = lote.NR_NOTA_TRANSPORTE || '';
      var saidaOp = operacaoSaida(lote);
      aplicarFicha(saidaOp);
      document.getElementById('cargaInicio').value = localInput(saidaOp ? lote.DH_INICIO_CARREGAMENTO : lote.DH_INICIO_DESCARGA);
      document.getElementById('cargaFim').value = localInput(saidaOp ? lote.DH_FIM_CARREGAMENTO : lote.DH_FIM_DESCARGA);
      var saida = document.getElementById('cargaSaida');
      if (saida) saida.value = localInput(lote.DH_SAIDA);
      pintarDadosLote(lote, saidaOp);
      var boxSku = document.getElementById('boxListagemSku');
      if (boxSku) boxSku.hidden = fichaModo !== 'BLOCADO_SKU';
      pintarEquipe(lote.EQUIPE || []);
      cargaAbertaId = String(id);
      var linhaLote = document.getElementById('equipeLote');
      if (linhaLote) linhaLote.textContent = (lote.CODIGO || '') + (lote.NOME ? ' — ' + lote.NOME : '');
      return Promise.all([carregarNotas(), carregarSkus(), carregarCombosChegada(lote)]);
    });
  }

  document.getElementById('cargaLote').addEventListener('change', function () {
    var id = cargaId();
    if (id) document.getElementById('loteSelect').value = String(id);
    cargaAbertaId = id ? String(id) : null;
    guardar(function () {
      showLoading('Carga', 'Abrindo a carreta...', 'As notas entram paginadas.');
      return yieldPaint().then(abrirCarga);
    });
  });

  document.getElementById('btnSalvarCarga').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return showMessage('Selecione a carga.', 'error');
    guardar(function () {
      showLoading('Carga', 'Gravando a carreta...', 'A conferência da NF não muda.');
      return yieldPaint().then(function () {
        var saidaOp = operacaoSaida(null);
        var ini = document.getElementById('cargaInicio').value || null;
        var fim = document.getElementById('cargaFim').value || null;
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/dados', {
          method: 'PUT', headers: authHeaders(),
          body: JSON.stringify({
            modoRecebimento: fichaModo,
            placa: document.getElementById('cargaPlaca').value,
            motorista: document.getElementById('cargaMotorista').value,
            dtChegada: document.getElementById('cargaChegada').value || null,
            dtPrevisaoSaida: fichaPrevisao || null,
            nrNotaTransporte: document.getElementById('cargaNotaTransporte').value,
            cdEmbarcador: saidaOp ? null : (document.getElementById('cargaEmbarcador').value || null),
            dhInicioDescarga: saidaOp ? null : ini,
            dhFimDescarga: saidaOp ? null : fim,
            dhInicioCarregamento: saidaOp ? ini : null,
            dhFimCarregamento: saidaOp ? fim : null,
            dhSaida: (document.getElementById('cargaSaida') || {}).value || null,
            tpAcondicionamento: fichaTipo || null
          })
        });
      }).then(function () {
        showMessage('Carga gravada.', 'success');
        return carregar().then(function () {
          document.getElementById('cargaLote').value = String(id);
          document.getElementById('loteSelect').value = String(id);
          cargaAbertaId = String(id);
          showTab('grid');
        });
      });
    });
  });

  function comboCadastro(sel, rows, valor, rotulo, atual) {
    sel.innerHTML = '';
    if (!rows.length) {
      var vazio = document.createElement('option');
      vazio.value = '';
      vazio.textContent = 'Sem dados - Cadastre um cliente';
      sel.appendChild(vazio);
      return;
    }
    var primeiro = document.createElement('option');
    primeiro.value = '';
    primeiro.textContent = 'Selecione...';
    sel.appendChild(primeiro);
    rows.forEach(function (row) {
      var o = document.createElement('option');
      o.value = String(row[valor]);
      o.textContent = rotulo(row);
      sel.appendChild(o);
    });
    if (atual && Array.prototype.some.call(sel.options, function (x) { return x.value === String(atual); })) sel.value = String(atual);
  }

  function pintarEquipe(rows) {
    equipeAtual = (rows || []).map(function (p) {
      return {
        CDCADASTRO: p.CDCADASTRO,
        RZSOCIAL: p.RZSOCIAL || '',
        DH_INCLUSAO: p.DH_INCLUSAO || null,
        MINUTOS: p.MINUTOS
      };
    });
    return pintarGrid('cargaEquipe', 'Nenhuma pessoa nesta equipe.', equipeAtual, function () {
      return new window.GridEditor({
        container: '#cargaEquipe',
        showEdit: false,
        deleteTitle: 'Tirar da equipe',
        actionsWidth: '10%',
        autoSave: false,
        onDelete: function (id) {
          var loteId = cargaId();
          if (!loteId || !id) return;
          api('/api/wms/recebimento/crossdock/lotes/' + loteId + '/equipe/' + encodeURIComponent(id), {
            method: 'DELETE', headers: authHeaders()
          }).then(function (j) { pintarEquipe(j.equipe || []); })
            .catch(function (e) { showMessage(e.message, 'error'); });
        },
        columns: [
          { field: 'CDCADASTRO', header: 'Id', editable: false, isId: true, hidden: true },
          { field: 'RZSOCIAL', header: 'Pessoa', editable: false, width: '46%', format: function (v, row) { return celula(v || row.CDCADASTRO); } },
          { field: 'DH_INCLUSAO', header: 'Incluída em', editable: false, width: '24%', format: function (v) { return celula(fmtDataHora(v)); } },
          { field: 'MINUTOS', header: 'Tempo', editable: false, width: '20%', align: 'right', format: function (_v, row) { return celula(fmtDuracao(minutosDaPessoa(row))); } }
        ]
      });
    });
  }

  function carregarCombosChegada(lote) {
    var headers = { headers: authHeaders() };
    var emb = api('/api/wms/recebimento/crossdock/embarcadores?q=', headers).then(function (j) {
      comboCadastro(document.getElementById('cargaEmbarcador'), j.embarcadores || [], 'CDCADASTRO', function (e) {
        return e.RZSOCIAL + (e.CGCCPF ? ' — ' + e.CGCCPF : '');
      }, lote && lote.CD_EMBARCADOR);
    }).catch(function () {
      comboCadastro(document.getElementById('cargaEmbarcador'), [], 'CDCADASTRO', function (e) { return e.RZSOCIAL; }, null);
    });
    var dono = api('/api/wms/donos-estoque?fgactive=S', headers).then(function (rows) {
      var lista = Array.isArray(rows) ? rows : [];
      comboCadastro(document.getElementById('cargaDono'), lista, 'CD_DONO', function (d) {
        return (d.CODIGO ? d.CODIGO + ' — ' : '') + (d.NOME || '');
      }, null);
    }).catch(function () {
      comboCadastro(document.getElementById('cargaDono'), [], 'CD_DONO', function (d) { return d.NOME; }, null);
    });
    var op = api('/api/wms/recebimento/crossdock/operadores', headers).then(function (j) {
      comboCadastro(document.getElementById('cargaOperador'), j.operadores || [], 'CDCADASTRO', function (e) {
        return e.RZSOCIAL || String(e.CDCADASTRO);
      }, null);
    }).catch(function () {
      comboCadastro(document.getElementById('cargaOperador'), [], 'CDCADASTRO', function (e) { return e.RZSOCIAL; }, null);
    });
    return Promise.all([emb, dono, op]);
  }

  document.getElementById('btnIncluirEquipe').addEventListener('click', function () {
    var id = cargaId();
    var cd = document.getElementById('cargaOperador').value;
    if (!id) return showMessage('Selecione a carga.', 'error');
    if (!cd) {
      var selOp = document.getElementById('cargaOperador');
      var semCadastro = selOp.options.length <= 1 && !(selOp.options[0] && selOp.options[0].value);
      return showMessage(semCadastro ? 'Sem dados - Cadastre um cliente' : 'Selecione a pessoa da equipe.', 'info');
    }
    api('/api/wms/recebimento/crossdock/lotes/' + id + '/equipe', {
      method: 'POST', headers: authHeaders(), body: JSON.stringify({ cdCadastro: cd })
    }).then(function (j) {
      pintarEquipe(j.equipe || []);
      showMessage('Pessoa incluída na equipe.', 'success');
    }).catch(function (e) { showMessage(e.message, 'error'); });
  });

  document.getElementById('btnMarcarTodas').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return showMessage('Selecione a carga.', 'error');
    guardar(function () {
      var saidaOp = operacaoSaida(null);
      showLoading('Carga', saidaOp ? 'Conferindo o carregamento...' : 'Marcando as notas na doca...', 'Vale para a carreta inteira, não só esta página.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/notas/marcar-todas', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify({ fisica: true })
        });
      }).then(function (j) {
        showMessage((j.marcadas || 0) + (saidaOp ? ' nota(s) conferidas no carregamento.' : ' nota(s) na doca.'), 'success');
        return carregarNotas();
      });
    });
  });

  document.getElementById('btnBaixarSaida').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return showMessage('Selecione a carga.', 'error');
    if (!operacaoSaida(null)) return showMessage('Baixar a saída vale para a carga de saída.', 'error');
    guardar(function () {
      showLoading('Carga', 'Baixando a saída...', 'A quantidade das notas conferidas sai do saldo.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/baixar-saida', {
          method: 'PUT', headers: authHeaders(), body: '{}'
        });
      }).then(function (j) {
        var n = j.baixadas || 0;
        var ja = j.jaBaixadas || 0;
        var msg = n
          ? (n + ' nota(s) baixada(s). A quantidade saiu do saldo.')
          : (ja + ' nota(s) já estavam baixadas.');
        showMessage(msg, 'success');
        return carregar().then(function () {
          var selCarga = document.getElementById('cargaLote');
          var selLote = document.getElementById('loteSelect');
          if (selCarga) selCarga.value = String(id);
          if (selLote) selLote.value = String(id);
          showTab('grid');
        });
      });
    });
  });

  document.getElementById('cargaNotas').addEventListener('click', function (ev) {
    var ver = ev.target.closest('.btn-ver-nota');
    if (!ver) return;
    ev.preventDefault();
    verNotaRecebimento(ver.getAttribute('data-cd'));
  });

  document.getElementById('cargaNotas').addEventListener('change', function (ev) {
    var box = ev.target.closest('.nf-fisica');
    if (!box) return;
    var id = cargaId();
    api('/api/wms/recebimento/crossdock/lotes/' + id + '/notas/' + box.getAttribute('data-cd') + '/fisica', {
      method: 'PUT', headers: authHeaders(), body: JSON.stringify({ fisica: box.checked })
    }).then(function () { return carregarNotas(); }).catch(function (e) {
      box.checked = !box.checked;
      showMessage(e.message, 'error');
    });
  });

  document.getElementById('btnNotasAnterior').addEventListener('click', function () {
    if (paginaNotas <= 1) return;
    paginaNotas -= 1;
    carregarNotas().catch(function (e) { showMessage(e.message, 'error'); });
  });
  document.getElementById('btnNotasProxima').addEventListener('click', function () {
    paginaNotas += 1;
    carregarNotas().then(function () {
      if (!document.querySelector('#cargaNotas table') && paginaNotas > 1) {
        paginaNotas -= 1;
        return carregarNotas();
      }
    }).catch(function (e) { showMessage(e.message, 'error'); });
  });

  var donoModalAoFechar = null;
  var btnFecharDonoModal = document.getElementById('btnFecharDonoModal');
  if (btnFecharDonoModal) {
    btnFecharDonoModal.addEventListener('click', function () {
      if (donoModalAoFechar) donoModalAoFechar();
    });
  }

  function digitosDoc(v) {
    return String(v || '').replace(/\D/g, '');
  }

  function formatarCnpj(v) {
    var d = digitosDoc(v);
    if (d.length !== 14) return d;
    return d.slice(0, 2) + '.' + d.slice(2, 5) + '.' + d.slice(5, 8) + '/' + d.slice(8, 12) + '-' + d.slice(12);
  }

  function cnpjValido(raw) {
    var cnpj = digitosDoc(raw);
    if (cnpj.length !== 14) return false;
    if (/^(\d)\1{13}$/.test(cnpj)) return false;
    function calc(base, factorStart) {
      var sum = 0;
      var factor = factorStart;
      for (var i = 0; i < base.length; i++) {
        sum += parseInt(base.charAt(i), 10) * factor;
        factor = factor === 2 ? 9 : factor - 1;
      }
      var mod = sum % 11;
      return mod < 2 ? 0 : 11 - mod;
    }
    var d1 = calc(cnpj.slice(0, 12), 5);
    var d2 = calc(cnpj.slice(0, 12) + String(d1), 6);
    return cnpj === cnpj.slice(0, 12) + String(d1) + String(d2);
  }

  function codigoDonoValido(v) {
    var s = String(v || '').trim();
    return !!s && s.length <= 32 && /^[A-Za-z0-9._-]+$/.test(s);
  }

  function tagTexto(xml, nome) {
    var re = new RegExp('<' + nome + '(?:\\s[^>]*)?>([^<]*)</' + nome + '>', 'i');
    var m = String(xml || '').match(re);
    return m ? m[1].trim() : '';
  }

  function blocoTag(xml, nome) {
    var src = String(xml || '');
    var open = new RegExp('<' + nome + '(?:\\s[^>]*)?>', 'i');
    var m = open.exec(src);
    if (!m) return '';
    var rest = src.slice(m.index + m[0].length);
    var close = new RegExp('</' + nome + '\\s*>', 'i');
    var f = close.exec(rest);
    if (!f) return '';
    return rest.slice(0, f.index);
  }

  function parteDaNota(xml) {
    var fin = tagTexto(xml, 'finNFe');
    var nat = tagTexto(xml, 'natOp');
    var devolucao = fin === '4' || nat.toUpperCase().indexOf('DEVOLU') >= 0;
    var bloco = blocoTag(xml, devolucao ? 'dest' : 'emit');
    var cnpj = digitosDoc(tagTexto(bloco, 'CNPJ'));
    var nome = tagTexto(bloco, 'xNome').slice(0, 160);
    return { devolucao: devolucao, cnpj: cnpj.length === 14 ? cnpj : '', nome: nome };
  }

  function lerTextoArquivo(file) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { resolve(''); };
      reader.readAsText(file, 'UTF-8');
    });
  }

  function donosDoCnpj(donos, cnpj) {
    return (donos || []).filter(function (d) { return digitosDoc(d.CGC) === cnpj; });
  }

  function recarregarDonos(selecionar) {
    return api('/api/wms/donos-estoque?fgactive=S', { headers: authHeaders() }).then(function (rows) {
      var lista = Array.isArray(rows) ? rows : [];
      comboCadastro(document.getElementById('cargaDono'), lista, 'CD_DONO', function (d) {
        return (d.CODIGO ? d.CODIGO + ' — ' : '') + (d.NOME || '');
      }, selecionar || null);
      return lista;
    });
  }

  function mostrarDonoModal() {
    var modal = document.getElementById('cdkDonoModal');
    if (!modal) return null;
    if (modal.parentNode !== document.body) document.body.appendChild(modal);
    modal.style.display = 'flex';
    return modal;
  }

  function perguntarDonoAusente(grupo, donos) {
    return new Promise(function (resolve) {
      var modal = mostrarDonoModal();
      var host = document.getElementById('cdkDonoConteudo');
      var titulo = document.getElementById('cdkDonoTitulo');
      if (!modal || !host) {
        resolve({ tipo: 'sem-dono' });
        return;
      }
      var fechado = false;
      function fechar(resultado) {
        if (fechado) return;
        fechado = true;
        donoModalAoFechar = null;
        modal.style.display = 'none';
        resolve(resultado);
      }
      donoModalAoFechar = function () { fechar({ tipo: 'cancelar' }); };
      var papel = grupo.devolucao ? 'destinatário' : 'emitente';
      var frase = grupo.devolucao
        ? 'O destinatário desta nota de devolução não está cadastrado como dono do estoque.'
        : 'O emitente não está cadastrado como dono do estoque.';

      function mostrarPergunta() {
        if (titulo) titulo.innerHTML = '<i class="bx bx-buildings"></i> Dono do estoque';
        host.innerHTML =
          '<p>' + esc(frase) + '</p>' +
          '<p><strong>' + esc(grupo.nome || 'Sem nome no XML') + '</strong><br>' + esc(formatarCnpj(grupo.cnpj)) + '</p>' +
          '<p class="hint">' + grupo.qtd + ' nota(s) deste envio usam este ' + papel + '.</p>' +
          '<p class="hint">Cadastrar grava o dono e segue a importação. Importar sem dono grava a nota com o titular em branco. Fechar cancela o envio inteiro.</p>' +
          '<div class="filtros-actions">' +
            '<button type="button" class="btn-filtro btn-filtro-novo" id="cdkDonoCadastrar"><i class="bx bx-plus"></i> Cadastrar</button>' +
            '<button type="button" class="btn-filtro btn-filtro-limpar" id="cdkDonoSem"><i class="bx bx-upload"></i> Importar sem dono</button>' +
          '</div>';
        document.getElementById('cdkDonoCadastrar').addEventListener('click', mostrarForm);
        document.getElementById('cdkDonoSem').addEventListener('click', function () { fechar({ tipo: 'sem-dono' }); });
      }

      function mostrarForm() {
        if (titulo) titulo.innerHTML = '<i class="bx bx-buildings"></i> Cadastrar dono do estoque';
        host.innerHTML =
          '<p class="hint">Ajuste e grave. Estas notas passam a usar este dono. Voltar retorna à pergunta sem gravar. Fechar cancela o envio inteiro. Validade e cobrança ficam no padrão. O ajuste fino continua no 5.1.Cadastros.</p>' +
          '<form id="cdkDonoForm">' +
            '<div class="filtros-grid">' +
              '<div><label for="cdkDonoCodigo">Código</label><input type="text" id="cdkDonoCodigo" class="form-control" maxlength="32" required /></div>' +
              '<div><label for="cdkDonoNome">Nome</label><input type="text" id="cdkDonoNome" class="form-control" maxlength="160" required /></div>' +
              '<div><label for="cdkDonoCnpj">CNPJ</label><input type="text" id="cdkDonoCnpj" class="form-control" maxlength="18" required /></div>' +
            '</div>' +
            '<p class="cdk-dono-erro" id="cdkDonoErro" hidden></p>' +
            '<div class="filtros-actions">' +
              '<button type="submit" class="btn-filtro btn-filtro-novo" id="cdkDonoGravar"><i class="bx bx-save"></i> Gravar</button>' +
              '<button type="button" class="btn-filtro btn-filtro-limpar" id="cdkDonoVoltar"><i class="bx bx-arrow-back"></i> Voltar</button>' +
            '</div>' +
          '</form>';
        document.getElementById('cdkDonoCodigo').value = grupo.cnpj;
        document.getElementById('cdkDonoNome').value = grupo.nome || '';
        document.getElementById('cdkDonoCnpj').value = formatarCnpj(grupo.cnpj);
        document.getElementById('cdkDonoCnpj').addEventListener('input', function () {
          this.value = formatarCnpj(this.value);
        });
        document.getElementById('cdkDonoVoltar').addEventListener('click', mostrarPergunta);
        var form = document.getElementById('cdkDonoForm');
        var gravando = false;
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (gravando) return;
          gravando = true;
          var btn = form.querySelector('button[type="submit"]');
          var label = btn ? btn.innerHTML : '';
          if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="bx bx-loader-alt bx-spin"></i> Salvando...';
          }
          function liberar() {
            gravando = false;
            if (btn) {
              btn.disabled = false;
              btn.innerHTML = label;
            }
          }
          function mostrarErro(texto) {
            var el = document.getElementById('cdkDonoErro');
            if (!el) return;
            el.hidden = !texto;
            el.textContent = texto || '';
          }
          var codigo = document.getElementById('cdkDonoCodigo').value.trim();
          var nome = document.getElementById('cdkDonoNome').value.trim().slice(0, 160);
          var cnpj = digitosDoc(document.getElementById('cdkDonoCnpj').value);
          if (!codigoDonoValido(codigo)) {
            mostrarErro('Código inválido. Use até 32 caracteres: letras, números, ponto, hífen ou sublinhado.');
            liberar();
            return;
          }
          if (!nome) {
            mostrarErro('Informe o nome.');
            liberar();
            return;
          }
          if (!cnpjValido(cnpj)) {
            mostrarErro('CNPJ inválido. Verifique o número informado.');
            liberar();
            return;
          }
          var ja = donosDoCnpj(donos, cnpj);
          if (ja.length > 1) {
            mostrarErro('Este CNPJ está em mais de um dono. Não vou criar outro. Volte e importe sem dono, ou escolha o dono na lista da carga.');
            liberar();
            return;
          }
          if (ja.length === 1) {
            fechar({ tipo: 'dono', cdDono: ja[0].CD_DONO, row: ja[0] });
            liberar();
            return;
          }
          mostrarErro('');
          api('/api/wms/donos-estoque', {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ CODIGO: codigo, NOME: nome, CGC: cnpj, FGACTIVE: 'S' })
          }).then(function (row) {
            donos.push(row);
            return recarregarDonos(row.CD_DONO).then(function () {
              fechar({ tipo: 'dono', cdDono: row.CD_DONO, row: row });
            });
          }).catch(function (err) {
            mostrarErro((err && err.message) || 'Erro ao gravar o dono.');
          }).finally(function () {
            setTimeout(liberar, 600);
          });
        });
      }

      mostrarPergunta();
    });
  }

  function perguntarDonoAmbiguo(grupo) {
    return new Promise(function (resolve) {
      var modal = mostrarDonoModal();
      var host = document.getElementById('cdkDonoConteudo');
      var titulo = document.getElementById('cdkDonoTitulo');
      if (!modal || !host) {
        resolve({ tipo: 'pular' });
        return;
      }
      var fechado = false;
      function fechar(resultado) {
        if (fechado) return;
        fechado = true;
        donoModalAoFechar = null;
        modal.style.display = 'none';
        resolve(resultado);
      }
      donoModalAoFechar = function () { fechar({ tipo: 'cancelar' }); };
      if (titulo) titulo.innerHTML = '<i class="bx bx-buildings"></i> Dono do estoque';
      var papel = grupo.devolucao ? 'destinatário' : 'emitente';
      var opcoes = grupo.hits.map(function (d, idx) {
        var rotulo = (d.CODIGO ? d.CODIGO + ' — ' : '') + (d.NOME || '');
        return '<label><input type="radio" name="cdkDonoEscolha" value="' + esc(d.CD_DONO) + '"' + (idx === 0 ? ' checked' : '') + '> ' + esc(rotulo) + '</label>';
      }).join('');
      host.innerHTML =
        '<p>Este CNPJ está em mais de um dono do estoque. Escolha qual usar nestas notas, ou deixe estas notas de fora. Fechar cancela o envio inteiro.</p>' +
        '<p><strong>' + esc(grupo.nome || 'Sem nome no XML') + '</strong><br>' + esc(formatarCnpj(grupo.cnpj)) + '</p>' +
        '<p class="hint">' + grupo.qtd + ' nota(s) deste envio usam este ' + papel + '.</p>' +
        '<div class="cdk-dono-opcoes">' + opcoes + '</div>' +
        '<p class="cdk-dono-erro" id="cdkDonoErro" hidden></p>' +
        '<div class="filtros-actions">' +
          '<button type="button" class="btn-filtro btn-filtro-novo" id="cdkDonoUsar"><i class="bx bx-check"></i> Usar este dono</button>' +
          '<button type="button" class="btn-filtro btn-filtro-limpar" id="cdkDonoPular"><i class="bx bx-x"></i> Não importar estas notas</button>' +
        '</div>';
      document.getElementById('cdkDonoPular').addEventListener('click', function () { fechar({ tipo: 'pular' }); });
      document.getElementById('cdkDonoUsar').addEventListener('click', function () {
        var marcado = host.querySelector('input[name="cdkDonoEscolha"]:checked');
        if (!marcado) {
          var el = document.getElementById('cdkDonoErro');
          if (el) {
            el.hidden = false;
            el.textContent = 'Escolha um dono.';
          }
          return;
        }
        var escolhido = null;
        for (var i = 0; i < grupo.hits.length; i++) {
          if (String(grupo.hits[i].CD_DONO) === String(marcado.value)) escolhido = grupo.hits[i];
        }
        fechar({ tipo: 'dono', cdDono: marcado.value, row: escolhido });
      });
    });
  }

  function gruposParaPerguntar(partes, donos) {
    var vistos = {};
    var grupos = [];
    partes.forEach(function (p) {
      if (!p.cnpj || vistos[p.cnpj]) return;
      var hits = donosDoCnpj(donos, p.cnpj);
      if (hits.length === 1) return;
      vistos[p.cnpj] = true;
      var qtd = 0;
      partes.forEach(function (x) { if (x.cnpj === p.cnpj) qtd += 1; });
      grupos.push({
        cnpj: p.cnpj,
        nome: p.nome,
        devolucao: p.devolucao,
        qtd: qtd,
        hits: hits
      });
    });
    return grupos;
  }

  function perguntarEmSerie(grupos, donos) {
    var decisoes = {};
    var i = 0;
    function passo() {
      if (i >= grupos.length) return Promise.resolve(decisoes);
      var grupo = grupos[i];
      var pergunta = grupo.hits.length > 1 ? perguntarDonoAmbiguo(grupo) : perguntarDonoAusente(grupo, donos);
      return pergunta.then(function (r) {
        if (!r || r.tipo === 'cancelar') return null;
        if (r.tipo === 'dono' && r.row && donosDoCnpj(donos, digitosDoc(r.row.CGC)).length === 0) donos.push(r.row);
        decisoes[grupo.cnpj] = r;
        i += 1;
        return passo();
      });
    }
    return passo();
  }

  function montarPlano(partes, donos, decisoes) {
    var infer = [];
    var porDono = {};
    var puladas = 0;
    partes.forEach(function (p) {
      var d = p.cnpj ? decisoes[p.cnpj] : null;
      if (d && d.tipo === 'pular') {
        puladas += 1;
        return;
      }
      if (d && d.tipo === 'dono') {
        var id = String(d.cdDono);
        if (!porDono[id]) porDono[id] = [];
        porDono[id].push(p.file);
        return;
      }
      var hits = p.cnpj ? donosDoCnpj(donos, p.cnpj) : [];
      if (hits.length > 1) {
        puladas += 1;
        return;
      }
      infer.push(p.file);
    });
    var envios = [];
    if (infer.length) envios.push({ files: infer, cdDono: null });
    Object.keys(porDono).forEach(function (id) {
      envios.push({ files: porDono[id], cdDono: id });
    });
    var ids = Object.keys(porDono);
    return {
      envios: envios,
      puladas: puladas,
      selecionar: ids.length === 1 && !infer.length ? ids[0] : null
    };
  }

  function normalizarResp(resp, qtd) {
    if (resp && resp.totalArquivos != null) return resp;
    return {
      totalArquivos: qtd,
      importados: resp ? 1 : 0,
      comErro: 0,
      sucessos: resp ? [resp] : [],
      erros: []
    };
  }

  function avisoEntradaObrigatoria(embSel, donoSel) {
    var embVazio = !String(embSel && embSel.value || '').trim();
    var donoVazio = !String(donoSel && donoSel.value || '').trim();
    if (!embVazio && !donoVazio) return null;
    function semCadastro(sel) {
      return !sel || (sel.options.length <= 1 && !(sel.options[0] && sel.options[0].value));
    }
    if (embVazio && donoVazio) {
      if (semCadastro(embSel) && semCadastro(donoSel)) {
        return 'Sem dados - Cadastre um cliente. A entrada precisa de embarcador e de dono do estoque antes de importar.';
      }
      return 'Informe o embarcador e o dono do estoque antes de importar as notas desta entrada.';
    }
    if (donoVazio) {
      return semCadastro(donoSel)
        ? 'Sem dados - Cadastre um cliente. A entrada precisa do dono do estoque antes de importar.'
        : 'Informe o dono do estoque antes de importar as notas desta entrada.';
    }
    return semCadastro(embSel)
      ? 'Sem dados - Cadastre um cliente. A entrada precisa do embarcador antes de importar.'
      : 'Informe o embarcador antes de importar as notas desta entrada.';
  }

  function enviarGrupoXml(files, cdDono, codigo, cdEmbarcador) {
    var fd = new FormData();
    files.forEach(function (f) { fd.append('arquivos', f); });
    fd.append('codigoCarga', codigo);
    if (cdDono) fd.append('CD_DONO', String(cdDono));
    if (cdEmbarcador) fd.append('cdEmbarcador', String(cdEmbarcador));
    var headers = authHeaders();
    delete headers['Content-Type'];
    return fetch('/api/wms/recebimento/importar-xml', { method: 'POST', headers: headers, body: fd })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        if (res.status < 200 || res.status >= 300) {
          var erro = (res.j && res.j.error) || 'Falha na importação.';
          return {
            totalArquivos: files.length,
            importados: 0,
            comErro: files.length,
            sucessos: [],
            erros: files.map(function (f) { return { arquivo: f.name, error: erro }; })
          };
        }
        return normalizarResp(res.j, files.length);
      });
  }

  function mensagemImportacao(resp, puladas) {
    var msg = 'Importação concluída: ' + (resp.importados || 0) + ' de ' + (resp.totalArquivos || 0) + ' XML(s).';
    var tipo = 'success';
    var ja = (resp.sucessos || []).filter(function (s) { return s.jaExistia; }).length;
    if (ja) msg += ' Já importadas e vinculadas nesta carga: ' + ja + '.';
    if (resp.comErro) {
      msg += ' Com erro: ' + resp.comErro + '.';
      if (resp.erros && resp.erros[0] && resp.erros[0].error) {
        msg += ' Exemplo: ' + resp.erros[0].arquivo + ' - ' + resp.erros[0].error;
      }
      tipo = 'warning';
    }
    var aviso = (resp.sucessos || []).map(function (s) { return s.avisoCarga; }).filter(Boolean)[0];
    if (aviso) {
      msg += ' ' + aviso;
      tipo = 'warning';
    }
    if (puladas) {
      msg += ' Fora deste envio, porque o CNPJ está em mais de um dono: ' + puladas + '.';
      tipo = 'warning';
    }
    if (!(resp.importados || 0) && !(resp.comErro || 0) && puladas) tipo = 'warning';
    return { msg: msg, tipo: tipo };
  }

  function concluirEnvios(envios, codigo, puladas, selecionar, cdEmbarcador) {
    var seq = Promise.resolve([]);
    envios.forEach(function (envio) {
      seq = seq.then(function (lista) {
        return enviarGrupoXml(envio.files, envio.cdDono, codigo, cdEmbarcador).then(function (resp) {
          lista.push(resp);
          return lista;
        });
      });
    });
    return seq.then(function (lista) {
      var junto = { totalArquivos: 0, importados: 0, comErro: 0, sucessos: [], erros: [] };
      lista.forEach(function (r) {
        junto.totalArquivos += r.totalArquivos || 0;
        junto.importados += r.importados || 0;
        junto.comErro += r.comErro || 0;
        junto.sucessos = junto.sucessos.concat(r.sucessos || []);
        junto.erros = junto.erros.concat(r.erros || []);
      });
      var aviso = mensagemImportacao(junto, puladas);
      showMessage(aviso.msg, aviso.tipo);
      preencherFiltroEmbarcador();
      var xml = document.getElementById('cargaXml');
      xml.value = '';
      xml.dispatchEvent(new Event('change', { bubbles: true }));
      return recarregarDonos(selecionar).catch(function () { return null; }).then(function () { return abrirCarga(); });
    });
  }

  document.getElementById('btnImportarCarga').addEventListener('click', function () {
    var lote = loteDaCarga();
    var files = Array.from(document.getElementById('cargaXml').files || []);
    if (!lote) return showMessage('Selecione a carga.', 'error');
    if (!files.length) return showMessage('Escolha os XML.', 'error');
    var donoSel = document.getElementById('cargaDono');
    var embSel = document.getElementById('cargaEmbarcador');
    var donoCombo = String(donoSel && donoSel.value || '').trim();
    var entrada = !operacaoSaida(null);
    if (entrada) {
      var avisoEntrada = avisoEntradaObrigatoria(embSel, donoSel);
      if (avisoEntrada) return showMessage(avisoEntrada, 'error');
    }
    var embCombo = entrada ? String(embSel && embSel.value || '').trim() : '';
    guardar(function () {
      if (entrada || donoCombo) {
        showLoading('Importando', 'Enviando XML(s)…', String(files.length) + ' arquivo(s) selecionado(s)');
        return yieldPaint().then(function () {
          return concluirEnvios([{ files: files, cdDono: donoCombo || null }], lote.CODIGO, 0, donoCombo || null, embCombo || null);
        });
      }
      showLoading('Importando', 'Lendo os XMLs…', String(files.length) + ' arquivo(s) selecionado(s)');
      return yieldPaint().then(function () {
        return Promise.all(files.map(function (file) {
          return lerTextoArquivo(file).then(function (texto) {
            var parte = parteDaNota(texto);
            parte.file = file;
            return parte;
          });
        }));
      }).then(function (partes) {
        return api('/api/wms/donos-estoque?fgactive=S', { headers: authHeaders() }).then(function (rows) {
          return Array.isArray(rows) ? rows.slice() : [];
        }).catch(function () {
          return null;
        }).then(function (donos) {
          if (!donos) {
            showLoading('Importando', 'Enviando XML(s)…', String(files.length) + ' arquivo(s) selecionado(s)');
            return yieldPaint().then(function () {
              return concluirEnvios([{ files: files, cdDono: null }], lote.CODIGO, 0, null);
            });
          }
          var grupos = gruposParaPerguntar(partes, donos);
          if (!grupos.length) {
            showLoading('Importando', 'Enviando XML(s)…', String(files.length) + ' arquivo(s) selecionado(s)');
            return yieldPaint().then(function () {
              return concluirEnvios([{ files: files, cdDono: null }], lote.CODIGO, 0, null);
            });
          }
          hideLoading();
          return perguntarEmSerie(grupos, donos).then(function (decisoes) {
            if (!decisoes) return;
            var plano = montarPlano(partes, donos, decisoes);
            if (!plano.envios.length) {
              showMessage('Nenhuma nota importada. ' + plano.puladas + ' ficaram de fora porque o CNPJ está em mais de um dono.', 'warning');
              return recarregarDonos(null);
            }
            showLoading('Importando', 'Enviando XML(s)…', String(files.length) + ' arquivo(s) selecionado(s)');
            return yieldPaint().then(function () {
              return concluirEnvios(plano.envios, lote.CODIGO, plano.puladas, null);
            });
          });
        });
      });
    });
  });

  document.getElementById('btnGravarSku').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return;
    var linhas = Array.from(document.querySelectorAll('.sku-conf')).map(function (el) {
      return { cProd: el.getAttribute('data-cprod'), qtdConferida: el.value };
    });
    guardar(function () {
      showLoading('Carga', 'Gravando a conferência geral...', 'O saldo oficial não muda.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/skus', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify({ linhas: linhas })
        });
      }).then(function () { showMessage('Conferência geral gravada.', 'success'); return carregarSkus(); });
    });
  });

  document.getElementById('btnEncerrarCarreta').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return showMessage('Selecione a carga.', 'error');
    var nome = String(document.getElementById('cargaConferente').value || '').trim();
    if (!nome) return showMessage('Informe o conferente.', 'error');
    if (!document.getElementById('cargaChegada').value) {
      return showMessage('Informe a chegada e grave a carga antes de encerrar as notas.', 'error');
    }
    var naDoca = Number(painelCarga && painelCarga.fisicas) || 0;
    var foraDoca = Number(painelCarga && painelCarga.faltantesFisicas) || 0;
    if (foraDoca > 0 && naDoca === 0) {
      return showMessage('Marque as notas na doca antes de encerrar. Nenhuma nota está conferida, então nenhuma seria encerrada.', 'error');
    }
    if (foraDoca > 0 && !window.confirm(foraDoca + ' nota(s) não estão marcadas na doca e vão ficar abertas. Encerrar só as que estão na doca?')) {
      return;
    }
    guardar(function () {
      showLoading('Carga', 'Encerrando as notas...', 'A quantidade é a do XML. A nota que não fechar continua no Recebimento.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/encerrar-notas', {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ nmConferente: nome })
        });
      }).then(function (j) {
        var partes = [];
        if (j.encerradas) partes.push(j.encerradas + ' nota(s) encerrada(s).');
        if (j.jaEncerradas) partes.push(j.jaEncerradas + ' já estavam encerradas.');
        if (j.entradaEncerrada) partes.push('Entrada encerrada. As notas podem ir para uma carga de saída.');
        var grupos = j.grupos || [];
        if (grupos.length) {
          partes.push(j.abertas + ' ficaram abertas: ' + grupos.map(function (g) {
            var amostra = (g.notas || []).join(', ');
            return g.motivo + ' (' + g.qtd + (amostra ? ': ' + amostra : '') + ')';
          }).join('. ') + '.');
        }
        if (!partes.length) partes.push('Nenhuma nota nesta carga.');
        var tipo = j.encerradas && !j.abertas ? 'success' : (j.encerradas ? 'warning' : 'info');
        showMessage(partes.join(' '), tipo);
        var painel = document.getElementById('cargaEncerramento');
        if (painel) painel.textContent = partes.join(' ');
        var fechouTudo = !j.abertas && (j.encerradas || j.jaEncerradas);
        if (!fechouTudo) return carregarNotas();
        return carregar().then(function () {
          var selCarga = document.getElementById('cargaLote');
          var selLote = document.getElementById('loteSelect');
          if (selCarga) selCarga.value = String(id);
          if (selLote) selLote.value = String(id);
          showTab('grid');
        });
      });
    });
  });

  document.getElementById('btnLiberar').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return;
    guardar(function () {
      showLoading('Carga', 'Liberando a separação...', 'Só libera se a conferência geral bater.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/liberar-separacao', { method: 'PUT', headers: authHeaders(), body: '{}' });
      }).then(function () { showMessage('Separação liberada.', 'success'); });
    });
  });

  function viasEtiqueta() {
    var n = parseInt(document.getElementById('etqVias').value, 10);
    if (!Number.isFinite(n) || n < 1) n = 1;
    if (n > 50) n = 50;
    document.getElementById('etqVias').value = String(n);
    return n;
  }

  document.getElementById('btnEtiquetasCarga').addEventListener('click', function () {
    var id = cargaId();
    var lote = loteDaCarga();
    if (!id || !lote) return;
    api('/api/wms/recebimento/crossdock/lotes/' + id + '/notas?page=1&pageSize=100', { headers: authHeaders() }).then(function (primeira) {
      var notas = (primeira.notas || []).slice();
      var total = (primeira.totais && primeira.totais.importadas) || notas.length;
      var paginas = Math.ceil(total / 100);
      var seq = Promise.resolve();
      for (var p = 2; p <= paginas; p++) {
        (function (pagina) {
          seq = seq.then(function () {
            return api('/api/wms/recebimento/crossdock/lotes/' + id + '/notas?page=' + pagina + '&pageSize=100', { headers: authHeaders() })
              .then(function (j) { notas = notas.concat(j.notas || []); });
          });
        })(p);
      }
      return seq.then(function () { return { notas: notas, totais: primeira.totais }; });
    }).then(function (j) {
      var notas = j.notas || [];
      var vias = viasEtiqueta();
      var w = window.open('', '_blank');
      if (!w) return showMessage('O navegador bloqueou a impressão.', 'error');
      var impressoEm = new Date().toLocaleString('pt-BR');
      var corpo = '<p><strong>Impresso em:</strong> ' + esc(impressoEm) + '</p>' + notas.map(function (n) {
        var uma = '';
        for (var v = 1; v <= vias; v++) {
          uma += '<div style="border:1px solid #000;padding:8px;margin:8px;width:80mm"><strong>NF ' + esc(n.NUMERO_NF) + '</strong>';
          if (vias > 1) uma += ' <span>via ' + v + '/' + vias + '</span>';
          uma += '<br>' + esc(textoDestinatario(n)) + '<br>Carga ' + esc(lote.CODIGO) + '<br>Romaneio ' + esc(n.CD_ROMANEIO || '—') + '</div>';
        }
        return uma;
      }).join('');
      corpo += '<div style="border:2px solid #000;padding:8px;margin:8px;width:80mm"><strong>CARGA ' + esc(lote.CODIGO) + '</strong><br>Placa ' +
        esc(document.getElementById('cargaPlaca').value || '') + '<br>' + esc((j.totais && j.totais.importadas) || notas.length) + ' nota(s)</div>';
      w.document.write('<html><body>' + corpo + '</body></html>');
      w.document.close();
      w.focus();
      w.print();
    }).catch(function (e) { showMessage(e.message, 'error'); });
  });

  function preencherFiltroEmbarcador() {
    return api('/api/wms/recebimento/crossdock/embarcadores?q=', { headers: authHeaders() }).then(function (j) {
      var sel = document.getElementById('filtroEmbarcador');
      if (!sel) return;
      var atual = sel.value;
      var rows = j.embarcadores || [];
      sel.innerHTML = '<option value="">Todos</option>';
      if (!rows.length) {
        var vazio = document.createElement('option');
        vazio.value = '';
        vazio.disabled = true;
        vazio.textContent = 'Sem dados - Cadastre um cliente';
        sel.appendChild(vazio);
        return;
      }
      rows.forEach(function (e) {
        var o = document.createElement('option');
        o.value = String(e.CDCADASTRO);
        o.textContent = e.RZSOCIAL + (e.CGCCPF ? ' — ' + e.CGCCPF : '');
        sel.appendChild(o);
      });
      if (atual && Array.prototype.some.call(sel.options, function (x) { return x.value === atual; })) sel.value = atual;
    }).catch(function () {});
  }
  preencherFiltroEmbarcador();
  carregar().catch(function () {});
})();
