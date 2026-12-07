(function () {
  var lotes = [];
  var ocupado = false;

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

  function rotuloCross(st) {
    var f = String(st || '').toUpperCase();
    if (f === 'PENDENTE') return { t: 'Pendente', c: 'badge-mute' };
    if (f === 'ENTROU') return { t: 'Entrou', c: 'badge-info' };
    if (f === 'SAIU') return { t: 'Saiu', c: 'badge-ok' };
    return { t: st ? String(st) : '—', c: 'badge-mute' };
  }

  function rotuloOrigem(st) {
    var f = String(st || '').toUpperCase();
    if (f === 'AUTO') return { t: 'Automático', c: 'badge-info' };
    if (f === 'MANUAL') return { t: 'Manual', c: 'badge-alerta' };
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
    pintarGrid('nfesLista', 'Nenhuma NF vinculada a este lote.', lista, function () {
      return new window.GridEditor({
        container: '#nfesLista',
        actionsWidth: '10%',
        showEdit: false,
        deleteTitle: 'Desvincular',
        autoSave: false,
        onBeforeEdit: function () { return false; },
        canDeleteRow: function () {
          var atual = loteAtual();
          return !!(atual && !faseBloqueia(atual.FASE));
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
          { field: 'ST_RECEBIMENTO', header: 'Status', editable: false, width: '18%', format: function (v) {
            var st = rotuloStatusNf(v);
            return badge(st.t, st.c);
          } }
        ]
      });
    });
  }

  function sincronizar() {
    var lote = loteAtual();
    var info = document.getElementById('cargaInfo');
    var carga = document.getElementById('cargaInput');
    var fase = document.getElementById('faseSelect');
    var seq = document.getElementById('exigirSeq');
    if (!lote) {
      info.textContent = 'Lote sem carga programada.';
      carga.value = '';
      seq.checked = false;
      renderNfes([]);
      return Promise.resolve();
    }
    fase.value = lote.FASE || 'RECEBIMENTO';
    seq.checked = String(lote.FG_EXIGIR_SEQUENCIA || '').trim().toUpperCase() === 'S';
    carga.value = lote.CD_CARGA != null && lote.CD_CARGA !== '' ? String(lote.CD_CARGA) : '';
    info.textContent = lote.CD_CARGA != null && lote.CD_CARGA !== ''
      ? 'Carga ' + lote.CD_CARGA + (lote.CARGA_DESCRICAO ? ' — ' + lote.CARGA_DESCRICAO : '') + (lote.ST_CARGA ? ' (' + lote.ST_CARGA + ')' : '') + '. Associar não confirma a expedição.'
      : 'Lote sem carga programada.';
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
      o.textContent = (l.CODIGO || '') + ' — ' + rotuloFase(l.FASE) + ' (' + (l.Q_NFES || 0) + ' NF)' + carga;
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

  function colunasLotes() {
    return [
      { field: 'CD_LOTE', header: 'Id', editable: false, isId: true, hidden: true },
      { field: 'CODIGO', header: 'Código', editable: false, width: '34%', format: function (v) { return celula(v); } },
      { field: 'FASE', header: 'Fase', editable: false, width: '18%', format: function (v) {
        return '<span class="badge ' + classeFase(v) + '">' + esc(rotuloFase(v)) + '</span>';
      } },
      { field: 'Q_NFES', header: 'NF', editable: false, width: '10%', align: 'right', type: 'number', decimal: 0 },
      { field: 'CARGA_TXT', header: 'Carga', editable: false, width: '12%', align: 'right', format: function (v) { return celula(v); } },
      { field: 'SEQ', header: 'Sequência', editable: false, width: '16%', format: function (v) {
        return v === 'S'
          ? '<span class="badge badge-info">Exigida</span>'
          : '<span class="badge badge-mute">Livre</span>';
      } }
    ];
  }

  function linhasLotes() {
    return lotes.map(function (l) {
      return {
        CD_LOTE: l.CD_LOTE,
        CODIGO: l.CODIGO || '',
        FASE: l.FASE || '',
        Q_NFES: Number(l.Q_NFES) || 0,
        CARGA_TXT: l.CD_CARGA != null && l.CD_CARGA !== '' ? String(l.CD_CARGA) : '—',
        SEQ: String(l.FG_EXIGIR_SEQUENCIA || '').trim().toUpperCase() === 'S' ? 'S' : 'N'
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
            document.getElementById('loteSelect').value = String(id);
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

  function carregar() {
    var codigo = document.getElementById('filtroCodigo').value.trim();
    var fase = document.getElementById('filtroFase').value;
    var qs = [];
    if (codigo) qs.push('codigo=' + encodeURIComponent(codigo));
    if (fase) qs.push('fase=' + encodeURIComponent(fase));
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
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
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
    document.getElementById('filtroCodigo').value = '';
    document.getElementById('filtroFase').value = '';
    showLoading('Crossdocking', 'Limpando filtro...', 'Aguarde.');
    yieldPaint().then(carregar).then(function () {
    }).catch(function (err) {
      showMessage((err && err.message) || 'Erro ao limpar.', 'error');
    }).finally(hideLoading);
  });

  document.getElementById('btnNovo').addEventListener('click', function () {
    showTab('dados');
    document.getElementById('novoCodigo').focus();
  });

  document.getElementById('loteSelect').addEventListener('change', function () {
    renderTabela();
    sincronizar().catch(function (e) { showMessage(e.message, 'error'); });
  });

  document.getElementById('btnCriar').addEventListener('click', function () {
    var codigo = document.getElementById('novoCodigo').value.trim();
    if (!codigo) {
      showMessage('Informe o código do lote.', 'error');
      document.getElementById('novoCodigo').focus();
      return;
    }
    guardar(function () {
      showLoading('Crossdocking', 'Criando lote...', 'Aguarde.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            codigo: codigo,
            nome: document.getElementById('novoNome').value.trim(),
            dhJanelaExpedicao: document.getElementById('novoJanela').value || null,
            observacao: document.getElementById('novoObs').value.trim(),
            exigirSequencia: document.getElementById('novoSeq').checked
          })
        });
      }).then(function (j) {
        document.getElementById('novoCodigo').value = '';
        document.getElementById('novoNome').value = '';
        document.getElementById('novoJanela').value = '';
        document.getElementById('novoObs').value = '';
        document.getElementById('novoSeq').checked = false;
        showMessage('Lote criado. O saldo não foi alterado.', 'success');
        return carregar().then(function () {
          if (j && j.lote && j.lote.CD_LOTE != null) {
            document.getElementById('loteSelect').value = String(j.lote.CD_LOTE);
            renderTabela();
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
        showMessage('NF vinculadas: ' + (j.vinculados || 0) + ' de ' + (j.solicitados || 0) + '. O saldo não mudou.', 'success');
        return carregar();
      });
    });
  });

  document.getElementById('btnFase').addEventListener('click', function () {
    var lote = loteAtual();
    if (!lote) return showMessage('Selecione o lote.', 'error');
    var fase = document.getElementById('faseSelect').value;
    guardar(function () {
      showLoading('Crossdocking', 'Atualizando fase...', 'O saldo não será alterado.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/fase', {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ fase: fase, exigirSequencia: document.getElementById('exigirSeq').checked })
        });
      }).then(function () {
        showMessage('Fase atualizada para ' + fase + '. O saldo não mudou.', 'success');
        return carregar();
      });
    });
  });

  document.getElementById('btnCarga').addEventListener('click', function () {
    var lote = loteAtual();
    var cd = parseInt(document.getElementById('cargaInput').value, 10);
    if (!lote) return showMessage('Selecione o lote.', 'error');
    if (!Number.isFinite(cd) || cd <= 0) return showMessage('Informe o código de uma carga que já existe.', 'error');
    guardar(function () {
      showLoading('Crossdocking', 'Associando carga...', 'A expedição não será confirmada.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/carga', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdCarga: cd })
        });
      }).then(function () {
        showMessage('Carga ' + cd + ' associada. A expedição não foi confirmada.', 'success');
        return carregar();
      });
    });
  });

  document.getElementById('btnLimparCarga').addEventListener('click', function () {
    var lote = loteAtual();
    if (!lote) return showMessage('Selecione o lote.', 'error');
    guardar(function () {
      showLoading('Crossdocking', 'Removendo a carga do lote...', 'A carga em si não será alterada.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/carga', {
          method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdCarga: null })
        });
      }).then(function () {
        showMessage('Lote sem carga. A carga não foi excluída nem expedida.', 'success');
        return carregar();
      });
    });
  });

  document.getElementById('nfesLista').addEventListener('click', function (ev) {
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
  var soFaltam = false;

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

  function pintarPainel(t) {
    var el = document.getElementById('cargaPainel');
    if (!t) { el.textContent = ''; return; }
    el.innerHTML = 'Importadas ' + t.importadas + '. Conferidas na doca ' + t.fisicas + '. Sem conferência física ' + t.faltantesFisicas + '. Entraram ' + t.entraram + '. Saíram ' + t.sairam + '. <button type="button" id="btnFaltam" class="btn-filtro btn-filtro-limpar">Faltam ' + t.faltam + '</button>';
    var btn = document.getElementById('btnFaltam');
    if (btn) btn.addEventListener('click', function () {
      soFaltam = !soFaltam;
      paginaNotas = 1;
      carregarNotas();
    });
  }

  function carregarNotas() {
    var id = cargaId();
    if (!id) return Promise.resolve();
    var url = '/api/wms/recebimento/crossdock/lotes/' + id + '/notas?page=' + paginaNotas + '&pageSize=50' + (soFaltam ? '&faltam=1' : '');
    return api(url, { headers: authHeaders() }).then(function (j) {
      pintarPainel(j.totais);
      var host = document.getElementById('cargaNotas');
      var rows = j.notas || [];
      if (!rows.length) {
        host.innerHTML = '<p class="hint">' + (soFaltam ? 'Nenhuma nota entrou e ficou para sair.' : 'Nenhuma nota nesta página.') + '</p>';
        return;
      }
      pintarGrid('cargaNotas', soFaltam ? 'Nenhuma nota entrou e ficou para sair.' : 'Nenhuma nota nesta página.', rows, function () {
        return new window.GridEditor({
          container: '#cargaNotas',
          showActions: false,
          autoSave: false,
          columns: [
            { field: 'CD_NFE', header: 'Id', editable: false, isId: true, hidden: true },
            { field: 'FG_FISICA', header: 'Na doca', editable: false, sortable: false, width: '8%', format: function (_v, row) {
              return '<input type="checkbox" class="nf-fisica" data-cd="' + esc(row.CD_NFE) + '"' + (row.FG_FISICA === 'S' ? ' checked' : '') + '>';
            } },
            { field: 'CD_NFE_VIS', header: 'Código', editable: false, width: '8%', align: 'right', format: function (_v, row) { return celula(row.CD_NFE); } },
            { field: 'NUMERO_NF', header: 'NF', editable: false, width: '10%', align: 'right', format: function (v, row) { return celula(v || row.CD_NFE); } },
            { field: 'SERIE', header: 'Série', editable: false, width: '7%', format: function (v) { return celula(v); } },
            { field: 'CHAVE_NFE', header: 'Chave', editable: false, width: '24%', format: function (v) { return celula(v); } },
            { field: 'XNOME_DEST', header: 'Destinatário', editable: false, width: '16%', format: function (v) { return celula(v); } },
            { field: 'valor', header: 'Valor', editable: false, width: '10%', align: 'right', format: function (v) { return celula(v); } },
            { field: 'ST_CROSS', header: 'Situação', editable: false, width: '10%', format: function (v) { var sit = rotuloCross(v); return badge(sit.t, sit.c); } },
            { field: 'CD_ROMANEIO', header: 'Romaneio', editable: false, width: '7%', align: 'right', format: function (v) { return celula(v || '—'); } }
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
        host.innerHTML = '<p class="hint">Carga separada por NF. Não há listagem geral. Identifique a nota e gere o romaneio.</p>';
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

  function carregarRomaneios() {
    var id = cargaId();
    var host = document.getElementById('cargaRomaneios');
    if (!id) {
      host.innerHTML = '';
      var sepVazio = document.getElementById('romSep');
      if (sepVazio) sepVazio.hidden = true;
      return Promise.resolve();
    }
    return api('/api/wms/recebimento/crossdock/lotes/' + id + '/romaneios', { headers: authHeaders() }).then(function (j) {
      var rows = j.romaneios || [];
      var sep = document.getElementById('romSep');
      if (!rows.length) {
        host.innerHTML = '<p class="hint">Nenhum romaneio ainda.</p>';
        if (sep) sep.hidden = true;
        return;
      }
      if (sep) sep.hidden = false;
      pintarGrid('cargaRomaneios', 'Nenhum romaneio ainda.', rows, function () {
        return new window.GridEditor({
          container: '#cargaRomaneios',
          actionsWidth: '10%',
          showEdit: true,
          editTitle: 'Imprimir',
          canDeleteRow: function () { return false; },
          autoSave: false,
          onBeforeEdit: function (id) { imprimirRomaneio(id); return false; },
          columns: [
            { field: 'CD_ROMANEIO', header: 'Id', editable: false, isId: true, hidden: true },
            { field: 'MARCA', header: '', editable: false, sortable: false, width: '6%', format: function (_v, row) {
              return '<input type="checkbox" class="rom-marca" data-cd="' + esc(row.CD_ROMANEIO) + '">';
            } },
            { field: 'CD_ROMANEIO_VIS', header: 'Romaneio', editable: false, width: '12%', align: 'right', format: function (_v, row) { return celula(row.CD_ROMANEIO); } },
            { field: 'NOME_DEST', header: 'Destinatário', editable: false, width: '42%', format: function (v) { return celula(v); } },
            { field: 'notas', header: 'Notas', editable: false, width: '12%', align: 'right', format: function (v) { return celula(v); } },
            { field: 'ORIGEM', header: 'Origem', editable: false, width: '18%', format: function (v) { var origem = rotuloOrigem(v); return badge(origem.t, origem.c); } }
          ]
        });
      });
    });
  }

  function abrirCarga() {
    var id = cargaId();
    if (!id) return Promise.resolve();
    paginaNotas = 1;
    return api('/api/wms/recebimento/crossdock/lotes/' + id + '/dados', { headers: authHeaders() }).then(function (j) {
      var lote = j.carga || {};
      document.getElementById('cargaModo').value = lote.MODO_RECEBIMENTO || 'POR_NF';
      document.getElementById('cargaPlaca').value = lote.PLACA || '';
      document.getElementById('cargaMotorista').value = lote.MOTORISTA || '';
      document.getElementById('cargaChegada').value = localInput(lote.DT_CHEGADA);
      document.getElementById('cargaPrevisao').value = localInput(lote.DT_PREVISAO_SAIDA || lote.DH_JANELA_EXPEDICAO);
      document.getElementById('cargaNotaTransporte').value = lote.NR_NOTA_TRANSPORTE || '';
      var selEmb = document.getElementById('cargaEmbarcador');
      selEmb.innerHTML = '<option value="">Selecione...</option>';
      if (lote.CD_EMBARCADOR) {
        var opt = document.createElement('option');
        opt.value = String(lote.CD_EMBARCADOR);
        opt.textContent = lote.EMBARCADOR_NOME || ('Cadastro ' + lote.CD_EMBARCADOR);
        selEmb.appendChild(opt);
        selEmb.value = opt.value;
      }
      var travado = Number(lote.QTD_NOTAS) > 0;
      document.getElementById('cargaModo').disabled = travado;
      document.getElementById('cargaModoAviso').textContent = travado
        ? 'Esta carreta já tem notas. O modo permanece o que foi gravado.'
        : 'Uma carreta é um modo só. Com notas vinculadas, o modo não muda.';
      return Promise.all([carregarNotas(), carregarSkus(), carregarRomaneios()]);
    });
  }

  document.getElementById('cargaLote').addEventListener('change', function () {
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
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/dados', {
          method: 'PUT', headers: authHeaders(),
          body: JSON.stringify({
            modoRecebimento: document.getElementById('cargaModo').value,
            placa: document.getElementById('cargaPlaca').value,
            motorista: document.getElementById('cargaMotorista').value,
            dtChegada: document.getElementById('cargaChegada').value || null,
            dtPrevisaoSaida: document.getElementById('cargaPrevisao').value || null,
            nrNotaTransporte: document.getElementById('cargaNotaTransporte').value,
            cdEmbarcador: document.getElementById('cargaEmbarcador').value || null
          })
        });
      }).then(function () {
        showMessage('Carga gravada.', 'success');
        return carregar().then(function () {
          document.getElementById('cargaLote').value = String(id);
          return abrirCarga();
        });
      });
    });
  });

  document.getElementById('btnBuscarEmbarcador').addEventListener('click', function () {
    var q = document.getElementById('cargaEmbarcadorBusca').value.trim();
    api('/api/wms/recebimento/crossdock/embarcadores?q=' + encodeURIComponent(q), { headers: authHeaders() }).then(function (j) {
      var sel = document.getElementById('cargaEmbarcador');
      sel.innerHTML = '<option value="">Selecione...</option>';
      (j.embarcadores || []).forEach(function (e) {
        var o = document.createElement('option');
        o.value = String(e.CDCADASTRO);
        o.textContent = e.RZSOCIAL + (e.CGCCPF ? ' — ' + e.CGCCPF : '');
        sel.appendChild(o);
      });
      if (!(j.embarcadores || []).length) showMessage('Nenhum cadastro com a marca Embarcador.', 'info');
    }).catch(function (e) { showMessage(e.message, 'error'); });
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

  document.getElementById('btnImportarCarga').addEventListener('click', function () {
    var lote = loteDaCarga();
    var files = Array.from(document.getElementById('cargaXml').files || []);
    if (!lote) return showMessage('Selecione a carga.', 'error');
    if (!files.length) return showMessage('Escolha os XML.', 'error');
    var dono = document.getElementById('cargaDono').value.trim();
    guardar(function () {
      showLoading('Carga', 'Importando ' + files.length + ' XML...', 'Cada nota entra no recebimento e fica nesta carga.');
      return yieldPaint().then(function () {
        var i = 0;
        var ok = 0;
        function proxima() {
          if (i >= files.length) return Promise.resolve(ok);
          var fd = new FormData();
          fd.append('arquivo', files[i]);
          fd.append('codigoCarga', lote.CODIGO);
          if (dono) fd.append('CD_DONO', dono);
          i += 1;
          var headers = authHeaders();
          delete headers['Content-Type'];
          return fetch('/api/wms/recebimento/importar-xml', { method: 'POST', headers: headers, body: fd })
            .then(function (r) { return r.json().then(function (j) { return { status: r.status, j: j }; }); })
            .then(function (res) {
              if (res.status === 201) { ok += 1; return proxima(); }
              if (res.status === 409 && res.j && res.j.existing && res.j.existing.CD_NFE) {
                return api('/api/wms/recebimento/crossdock/lotes/' + lote.CD_LOTE + '/vincular-nfes', {
                  method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdNfes: [res.j.existing.CD_NFE] })
                }).then(function () { ok += 1; return proxima(); });
              }
              throw new Error((res.j && res.j.error) || 'Falha no XML ' + i);
            });
        }
        return proxima();
      }).then(function (ok) {
        showMessage(ok + ' nota(s) nesta carga.', 'success');
        var xml = document.getElementById('cargaXml');
        xml.value = '';
        xml.dispatchEvent(new Event('change', { bubbles: true }));
        return abrirCarga();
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

  document.getElementById('btnGerarRom').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return;
    guardar(function () {
      showLoading('Romaneio', 'Agrupando por destinatário...', 'Notas que já estão num romaneio ficam nele.');
      return yieldPaint().then(function () {
        return api('/api/wms/recebimento/crossdock/lotes/' + id + '/romaneios', { method: 'POST', headers: authHeaders(), body: '{}' });
      }).then(function (j) { showMessage((j.criados || 0) + ' romaneio(s) gerado(s).', 'success'); return carregarRomaneios(); });
    });
  });

  document.getElementById('btnRomManual').addEventListener('click', function () {
    var id = cargaId();
    if (!id) return;
    guardar(function () {
      return api('/api/wms/recebimento/crossdock/lotes/' + id + '/romaneio-manual', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ nomeDest: document.getElementById('romNome').value, cnpjDest: document.getElementById('romCnpj').value })
      }).then(function () { showMessage('Romaneio manual criado. Ligue as notas por ele na lista.', 'success'); return carregarRomaneios(); });
    });
  });

  document.getElementById('btnLigarNota').addEventListener('click', function () {
    var rom = document.getElementById('romLigar').value.trim();
    var nf = document.getElementById('romLigarNfe').value.trim();
    if (!rom || !nf) return showMessage('Informe o romaneio e o código interno da nota.', 'error');
    guardar(function () {
      return api('/api/wms/recebimento/crossdock/romaneios/' + rom + '/notas', {
        method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdNfes: [nf] })
      }).then(function (j) {
        showMessage((j.ligados || 0) + ' nota ligada. Uma nota fica em um romaneio só.', 'success');
        return Promise.all([carregarNotas(), carregarRomaneios()]);
      });
    });
  });

  var btnSeparar = document.getElementById('btnSeparar');
  if (btnSeparar) btnSeparar.addEventListener('click', lancarSeparacao);

  function imprimirRomaneio(cd) {
    api('/api/wms/recebimento/crossdock/romaneios/' + cd, { headers: authHeaders() }).then(function (j) {
      var w = window.open('', '_blank');
      if (!w) return showMessage('O navegador bloqueou a impressão.', 'error');
      var itens = (j.itens || []).map(function (i) {
        return '<tr><td>' + esc(i.CPROD) + '</td><td>' + esc(i.XPROD) + '</td><td>' + esc(i.UCOM) + '</td><td>' + esc(i.QTD) + '</td></tr>';
      }).join('');
      var notas = (j.notas || []).map(function (n) {
        return '<tr><td>' + esc(n.NUMERO_NF) + '</td><td>' + esc(n.SERIE) + '</td><td>' + esc(n.qtd) + '</td><td>' + esc(n.valor) + '</td></tr>';
      }).join('');
      var r = j.romaneio || {};
      var impressoEm = new Date().toLocaleString('pt-BR');
      w.document.write('<html><head><title>Romaneio ' + esc(cd) + '</title></head><body>' +
        '<p><strong>Impresso em:</strong> ' + esc(impressoEm) + '</p>' +
        '<h1>Carga ' + esc(r.codigo_carga || '') + ' · placa ' + esc(r.PLACA || '') + '</h1>' +
        '<p>Destinatário: ' + esc(r.NOME_DEST || '') + '</p>' +
        '<p>Embarcador: ' + esc(r.embarcador || 'Sem dados - Cadastre um cliente') + '</p>' +
        '<h2>Itens</h2><table border="1" cellpadding="4"><tr><th>Produto</th><th>Descrição</th><th>Un.</th><th>Qtd</th></tr>' + itens + '</table>' +
        '<h2>Notas</h2><table border="1" cellpadding="4"><tr><th>NF</th><th>Série</th><th>Qtd</th><th>Valor</th></tr>' + notas + '</table>' +
        '<p>Totais: ' + esc(j.totais.notas) + ' nota(s), quantidade ' + esc(j.totais.qtd) + ', valor ' + esc(j.totais.valor) + '.</p>' +
        '<p>Conferência manual: ______________________________</p>' +
        '<p>Impresso em ' + esc(impressoEm) + '</p></body></html>');
      w.document.close();
      w.focus();
      w.print();
    }).catch(function (e) { showMessage(e.message, 'error'); });
  }

  function lancarSeparacao() {
    var cd = document.getElementById('sepRom').value.trim();
    if (!cd) return showMessage('Informe o romaneio.', 'error');
    api('/api/wms/recebimento/crossdock/romaneios/' + cd + '/separacao', {
      method: 'PUT', headers: authHeaders(),
      body: JSON.stringify({ cProd: document.getElementById('sepProd').value, qtd: document.getElementById('sepQtd').value })
    }).then(function (j) {
      showMessage('Separado. Resta ' + j.restante + ' deste produto na carga.', 'success');
    }).catch(function (e) { showMessage(e.message, 'error'); });
  }

  document.getElementById('btnLigarSaida').addEventListener('click', function () {
    var cd = parseInt(document.getElementById('saidaCarga').value, 10);
    var ids = Array.from(document.querySelectorAll('.rom-marca:checked')).map(function (el) { return el.getAttribute('data-cd'); });
    if (!Number.isFinite(cd) || !ids.length) return showMessage('Informe a carga de saída e marque os romaneios.', 'error');
    guardar(function () {
      return api('/api/wms/recebimento/crossdock/saida/' + cd + '/romaneios', {
        method: 'PUT', headers: authHeaders(), body: JSON.stringify({ cdRomaneios: ids })
      }).then(function (j) {
        showMessage((j.ligados || 0) + ' romaneio(s) na carga de saída. A NF só fica SAIU quando a Expedição confirmar.', 'success');
      });
    });
  });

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
      var w = window.open('', '_blank');
      if (!w) return showMessage('O navegador bloqueou a impressão.', 'error');
      var impressoEm = new Date().toLocaleString('pt-BR');
      var corpo = '<p><strong>Impresso em:</strong> ' + esc(impressoEm) + '</p>' + notas.map(function (n) {
        return '<div style="border:1px solid #000;padding:8px;margin:8px;width:80mm"><strong>NF ' + esc(n.NUMERO_NF) + '</strong><br>' +
          esc(n.XNOME_DEST || '') + '<br>Carga ' + esc(lote.CODIGO) + '<br>Romaneio ' + esc(n.CD_ROMANEIO || '—') + '</div>';
      }).join('');
      corpo += '<div style="border:2px solid #000;padding:8px;margin:8px;width:80mm"><strong>CARGA ' + esc(lote.CODIGO) + '</strong><br>Placa ' +
        esc(document.getElementById('cargaPlaca').value || '') + '<br>' + esc((j.totais && j.totais.importadas) || notas.length) + ' nota(s)</div>';
      w.document.write('<html><body>' + corpo + '</body></html>');
      w.document.close();
      w.focus();
      w.print();
    }).catch(function (e) { showMessage(e.message, 'error'); });
  });

  carregar().catch(function () {});
})();
