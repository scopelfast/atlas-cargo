(function () {
  var selecionado = null;
  var depositosLista = [];
  var lastRows = [];
  var grid = null;
  var jaFiltrou = false;
  var gridCarregando = false;
  var depSubmitting = false;
  var endSubmitting = false;
  var vincSubmitting = false;
  var massaSubmitting = false;
  var massaUltimo = null;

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
    var el = document.getElementById('message');
    if (typeof window.showMessage === 'function') {
      window.showMessage(text || '', type || 'success', false);
      if (el) {
        el.textContent = '';
        el.className = 'message';
        el.style.display = 'none';
      }
      return;
    }
    if (!el) return;
    el.textContent = text || '';
    el.className = 'message' + (text ? ' ' + (type || 'info') + ' show' : '');
    el.style.display = text ? '' : 'none';
  }

  function showLoading(titulo, texto) {
    var o = document.getElementById('loadingOverlay');
    if (!o) return;
    document.getElementById('loadingTitle').textContent = titulo || 'Carregando';
    document.getElementById('loadingText').textContent = texto || 'Aguarde...';
    document.getElementById('loadingDetalhe').textContent = 'Isso pode levar alguns segundos.';
    if (o.parentNode !== document.body) document.body.appendChild(o);
    o.style.display = 'flex';
  }

  function hideLoading() {
    var o = document.getElementById('loadingOverlay');
    if (!o) return;
    o.style.display = 'none';
    var box = document.querySelector('.end-container');
    if (o.parentNode === document.body && box) box.insertBefore(o, box.firstChild);
  }

  function yieldPaint() {
    return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
  }

  function pedirConfirmacao(titulo, mensagem) {
    if (typeof window.confirmPadrao === 'function') {
      return window.confirmPadrao(mensagem, {
        title: titulo,
        danger: true,
        confirmText: 'Excluir',
        cancelText: 'Cancelar',
      });
    }
    return Promise.resolve(window.confirm(titulo + '\n\n' + mensagem));
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function showTab(id) {
    document.querySelectorAll('.end-container .tab-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === id);
    });
    document.querySelectorAll('.end-container .tab-content').forEach(function (c) {
      c.classList.toggle('active', c.id === 'tab-' + id);
    });
    if (id === 'grid' && !jaFiltrou && !gridCarregando) {
      filtrar();
      return;
    }
    if (id === 'vinculo') prepararVinculo();
    if (id === 'massa') prepararMassa();
    if (id === 'visao3d') {
      var filtroDep = document.getElementById('filtroDeposito');
      var visaoDep = document.getElementById('visaoDeposito');
      if (filtroDep && filtroDep.value && (!visaoDep || visaoDep.value !== filtroDep.value)) visaoPronta = false;
      prepararVisao();
    }
  }

  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign(authHeaders(), opts.headers || {});
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) {
        if (!r.ok) throw new Error((b && b.error) || ('HTTP ' + r.status));
        return b;
      });
    });
  }

  function preencherSelect(id, rows, valKey, labelFn, atual) {
    var sel = document.getElementById(id);
    if (!sel) return;
    var v = atual != null ? String(atual) : sel.value;
    var primeiro = sel.options[0] ? sel.options[0].cloneNode(true) : null;
    sel.innerHTML = '';
    if (primeiro) sel.appendChild(primeiro);
    (rows || []).forEach(function (row) {
      var o = document.createElement('option');
      o.value = String(row[valKey]);
      o.textContent = labelFn(row);
      sel.appendChild(o);
    });
    if (v && Array.prototype.some.call(sel.options, function (o) { return o.value === v; })) sel.value = v;
  }

  function carregarCombos() {
    return Promise.all([
      api('/api/wms/depositos'),
      api('/api/wms/donos-estoque'),
    ]).then(function (res) {
      depositosLista = res[0] || [];
      preencherSelect('endDeposito', depositosLista, 'CD_DEPOSITO', function (d) { return d.CODIGO + ' — ' + d.NOME; });
      preencherAbreDeposito();
      preencherSelect('filtroDono', res[1], 'CD_DONO', function (d) { return (d.CODIGO || d.CD_DONO) + ' — ' + (d.NOME || ''); });
      preencherSelect('vincDono', res[1], 'CD_DONO', function (d) { return (d.CODIGO || d.CD_DONO) + ' — ' + (d.NOME || ''); });
      return carregarDepositosFiltro().then(function () { return carregarLocais(); });
    }).catch(function (e) {
      showMessage(e.message || 'Não foi possível carregar os combos.', 'error');
    });
  }

  function carregarDepositosFiltro() {
    return api('/api/wms/depositos').then(function (rows) {
      var sel = document.getElementById('filtroDeposito');
      var atual = sel.value;
      sel.innerHTML = '';
      var primeiro = document.createElement('option');
      primeiro.value = '';
      primeiro.textContent = 'Todos';
      sel.appendChild(primeiro);
      (rows || []).forEach(function (d) {
        var o = document.createElement('option');
        o.value = String(d.CD_DEPOSITO);
        o.textContent = d.CODIGO + ' — ' + d.NOME;
        sel.appendChild(o);
      });
      if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
      aplicarLocais();
    });
  }

  function queryFiltro() {
    var q = [];
    function add(nome, id) {
      var el = document.getElementById(id);
      var v = el ? String(el.value || '').trim() : '';
      if (v) q.push(nome + '=' + encodeURIComponent(v));
    }
    add('cdDeposito', 'filtroDeposito');
    add('codigo', 'filtroCodigo');
    add('fgActive', 'filtroSituacao');
    add('cdDono', 'filtroDono');
    add('setor', 'filtroArea');
    add('rua', 'filtroRua');
    add('modulo', 'filtroModulo');
    add('nivel', 'filtroNivel');
    add('produto', 'filtroProduto');
    add('lote', 'filtroLote');
    return q.length ? '?' + q.join('&') : '';
  }

  var locaisEndereco = [];
  function preencherLista(id, valores, todos) {
    var sel = document.getElementById(id);
    if (!sel) return;
    var atual = sel.value;
    sel.innerHTML = '';
    var primeiro = document.createElement('option');
    primeiro.value = '';
    primeiro.textContent = todos;
    sel.appendChild(primeiro);
    (valores || []).forEach(function (v) {
      var o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      sel.appendChild(o);
    });
    if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
  }

  function aplicarLocais() {
    var dep = document.getElementById('filtroDeposito').value;
    var base = locaisEndereco.filter(function (l) { return !dep || String(l.CD_DEPOSITO) === dep; });
    function unicos(lista, campo) {
      var mapa = {};
      lista.forEach(function (l) { if (l[campo]) mapa[l[campo]] = true; });
      return Object.keys(mapa).sort();
    }
    preencherLista('filtroArea', unicos(base, 'setor'), 'Todas');
    var area = document.getElementById('filtroArea').value;
    var porArea = base.filter(function (l) { return !area || l.setor === area; });
    preencherLista('filtroRua', unicos(porArea, 'rua'), 'Todas');
    var rua = document.getElementById('filtroRua').value;
    var porRua = porArea.filter(function (l) { return !rua || l.rua === rua; });
    preencherLista('filtroModulo', unicos(porRua, 'modulo'), 'Todos');
    var modulo = document.getElementById('filtroModulo').value;
    var porModulo = porRua.filter(function (l) { return !modulo || l.modulo === modulo; });
    preencherLista('filtroNivel', unicos(porModulo, 'nivel'), 'Todos');
  }

  function carregarLocais() {
    return api('/api/wms/enderecos/locais').then(function (rows) {
      locaisEndereco = rows || [];
      aplicarLocais();
    }).catch(function () {});
  }

  function textoQtd(v) {
    if (v == null || v === '') return '—';
    var n = Number(v);
    return Number.isFinite(n) ? String(Math.round(n)) : '—';
  }

  function textoOcupacao(r) {
    if (r.QTD_OCUPADA == null || r.QTD_OCUPADA === '') return '—';
    var qtd = textoQtd(r.QTD_OCUPADA);
    if (r.QTD_CAPACIDADE != null && r.QTD_CAPACIDADE !== '') return qtd + ' / ' + textoQtd(r.QTD_CAPACIDADE);
    return qtd;
  }

  function situacaoDaLinha(v, row) {
    var sit = String(v || 'LIVRE').toUpperCase();
    var qtd = Number(row && row.QTD_OCUPADA);
    if (sit === 'BLOQUEADO' || sit === 'INVENTARIO') return sit;
    if (qtd > 0) return 'OCUPADO';
    return sit === 'OCUPADO' ? 'LIVRE' : (sit || 'LIVRE');
  }

  function celulaLinha(v) {
    var t = esc(v || '');
    return '<span title="' + t + '">' + t + '</span>';
  }

  function colunasEndereco(comDestaque) {
    var cols = [
      { field: 'CD_ENDERECO', header: 'ID', editable: false, isId: true, width: comDestaque ? '4%' : '5%' },
      { field: 'DEPOSITO_CODIGO', header: 'Depósito', editable: false, width: comDestaque ? '6%' : '7%' },
      { field: 'CODIGO', header: 'Código', editable: false, width: comDestaque ? '13%' : '16%', format: function (v) { return celulaLinha(v); } },
    ];
    if (comDestaque) {
      cols.push({
        field: 'ENCONTRADO',
        header: 'Onde está',
        editable: false,
        width: '14%',
        format: function (v) { return celulaLinha(v); },
      });
    }
    cols.push(
      { field: 'TP_ENDERECO', header: 'Tipo', editable: false, width: comDestaque ? '8%' : '12%', format: function (v) { return celulaLinha(v || '—'); } },
      { field: 'SETOR', header: 'Área', editable: false, width: '5%', format: function (v) { return celulaLinha(v); } },
      { field: 'RUA', header: 'Rua', editable: false, width: '5%', format: function (v) { return celulaLinha(v); } },
      { field: 'MODULO', header: 'Bloco', editable: false, width: '6%', format: function (v) { return celulaLinha(v); } },
      { field: 'NIVEL', header: 'Nível', editable: false, width: '5%', format: function (v) { return celulaLinha(v); } },
      { field: 'POSICAO', header: 'Pos', editable: false, width: '5%', format: function (v) { return celulaLinha(v); } },
      { field: 'SITUACAO', header: 'Situação', editable: false, width: comDestaque ? '7%' : '10%', format: function (v, row) { return celulaLinha(situacaoDaLinha(v, row)); } },
      { field: 'QTD_OCUPADA', header: 'Ocupação', editable: false, width: comDestaque ? '8%' : '10%', align: 'right', format: function (_v, row) { return textoOcupacao(row || {}); } },
      { field: 'FGACTIVE', header: 'Ativo', editable: false, width: comDestaque ? '7%' : '8%', align: 'right', format: function (v) { return v === 'N' ? '✗ Inativo' : '✓ Ativo'; } },
    );
    return cols;
  }

  function gridEditorPronto() {
    return typeof window.GridEditor !== 'undefined';
  }

  function carregarGridEditor() {
    if (gridEditorPronto()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = '/js/grid-editor.js';
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Não foi possível carregar o grid.')); };
      document.head.appendChild(s);
    });
  }

  function temBuscaMercadoria() {
    return !!(document.getElementById('filtroDono').value
      || document.getElementById('filtroProduto').value.trim()
      || document.getElementById('filtroLote').value.trim());
  }

  function atualizarContagem(n) {
    var el = document.getElementById('endGridCountText');
    if (!el) return;
    if (temBuscaMercadoria() && n) el.textContent = String(n) + ' posição(ões) com esta mercadoria';
    else el.textContent = String(n) + ' registro(s) encontrado(s)';
  }

  function marcarDestaque() {
    var host = document.getElementById('endGrid');
    if (!host) return;
    host.querySelectorAll('tbody tr').forEach(function (tr) {
      var id = tr.getAttribute('data-grid-id');
      var row = lastRows.find(function (r) { return String(r.CD_ENDERECO) === String(id); });
      tr.classList.toggle('end-destaque', !!(row && row.DESTAQUE));
    });
  }

  function publicarDestaque(rows) {
    var mapa = null;
    (rows || []).forEach(function (r) {
      if (!r.DESTAQUE || !r.CODIGO) return;
      mapa = mapa || {};
      mapa[r.CODIGO] = true;
    });
    window.__atlasEnderecoDestaque = mapa;
    var btn = document.getElementById('btnVerGalpao');
    if (btn) btn.hidden = !mapa;
    if (window.AtlasVisao3d && window.AtlasVisao3d.filtrar) window.AtlasVisao3d.filtrar();
  }

  function garantirGrid() {
    if (!gridEditorPronto()) return null;
    if (grid) return grid;
    var host = document.getElementById('endGrid');
    if (!host) return null;
    host.innerHTML = '';
    grid = new window.GridEditor({
      container: '#endGrid',
      columns: colunasEndereco(),
      actionsWidth: '76px',
      apiEndpoint: '/api/wms/enderecos',
      buildFetchHeaders: authHeaders,
      autoSave: false,
      onBeforeEdit: function (id) {
        editar(Number(id), lastRows);
        return Promise.resolve(false);
      },
      onDelete: function (id) {
        return excluirPorId(id);
      },
      onAfterRender: function () { marcarDestaque(); },
    });
    return grid;
  }

  function pintarGrid(rows) {
    lastRows = rows || [];
    var comDestaque = lastRows.some(function (r) { return r.DESTAQUE; });
    atualizarContagem(lastRows.length);
    publicarDestaque(lastRows);
    return carregarGridEditor().then(function () {
      var g = garantirGrid();
      if (!g) return;
      g.columns = colunasEndereco(comDestaque);
      g.render(lastRows);
    });
  }

  function filtrar(opcoes) {
    opcoes = opcoes || {};
    if (gridCarregando) return Promise.resolve();
    gridCarregando = true;
    jaFiltrou = true;
    showLoading('Filtrando', 'Buscando endereços...');
    return yieldPaint().then(function () {
      return api('/api/wms/enderecos' + queryFiltro());
    }).then(function (rows) {
      return pintarGrid(rows);
    }).then(function () {
      showTab('grid');
      if (!opcoes.manterMensagem) showMessage('', '');
    }).catch(function (e) {
      jaFiltrou = false;
      showMessage(e.message || 'Erro ao filtrar.', 'error');
    }).finally(function () {
      gridCarregando = false;
      hideLoading();
    });
  }

  function limparFiltro() {
    document.getElementById('filtroForm').reset();
    carregarDepositosFiltro().catch(function () {});
    lastRows = [];
    jaFiltrou = false;
    publicarDestaque([]);
    var host = document.getElementById('endGrid');
    if (host) host.innerHTML = '<p class="empty">Aplicar filtros para carregar o grid.</p>';
    atualizarContagem(0);
    showMessage('', '');
    showTab('filtros');
  }

  function verNoGalpao() {
    if (!lastRows.length) return;
    var dep = document.getElementById('filtroDeposito').value || String(lastRows[0].CD_DEPOSITO || '');
    var sel = document.getElementById('visaoDeposito');
    if (dep && sel) sel.value = dep;
    visaoPronta = false;
    showTab('visao3d');
  }

  function mostrarOcupacao(r) {
    var el = document.getElementById('endOcupacao');
    if (!el) return;
    if (!r || r.QTD_OCUPADA == null) {
      el.textContent = 'A ocupação é a quantidade já distribuída neste endereço. A capacidade, quando preenchida, é o teto. Nenhuma das duas altera o saldo oficial.';
      return;
    }
    el.textContent = 'Ocupação atual: ' + textoOcupacao(r) + '. A capacidade é o teto quantitativo. Isso não altera o saldo oficial.';
  }

  function novo() {
    selecionado = null;
    document.getElementById('formEndereco').reset();
    document.getElementById('endId').value = '';
    document.getElementById('endAtivo').value = 'S';
    document.getElementById('endSituacao').value = 'LIVRE';
    document.getElementById('endTipo').value = '';
    document.getElementById('endMonoproduto').value = '';
    document.getElementById('endMonolote').value = '';
    mostrarOcupacao(null);
    showTab('dados');
  }

  function editar(id, rows) {
    var r = (rows || []).find(function (x) { return String(x.CD_ENDERECO) === String(id); });
    if (!r) return;
    selecionado = r;
    document.getElementById('endId').value = String(r.CD_ENDERECO);
    document.getElementById('endDeposito').value = String(r.CD_DEPOSITO);
    document.getElementById('endCodigo').value = r.CODIGO || '';
    document.getElementById('endSetor').value = r.SETOR || '';
    document.getElementById('endRua').value = r.RUA || '';
    document.getElementById('endModulo').value = r.MODULO || '';
    document.getElementById('endNivel').value = r.NIVEL || '';
    document.getElementById('endPosicao').value = r.POSICAO || '';
    document.getElementById('endTipo').value = r.TP_ENDERECO || '';
    document.getElementById('endSituacao').value = r.SITUACAO || 'LIVRE';
    document.getElementById('endCapacidade').value = r.QTD_CAPACIDADE != null ? String(r.QTD_CAPACIDADE) : '';
    document.getElementById('endMonoproduto').value = r.FG_MONOPRODUTO || '';
    document.getElementById('endMonolote').value = r.FG_MONOLOTE || '';
    document.getElementById('endBarras').value = r.CODIGO_BARRAS || '';
    document.getElementById('endAtivo').value = r.FGACTIVE === 'N' ? 'N' : 'S';
    document.getElementById('endObs').value = r.OBSERVACAO || '';
    mostrarOcupacao(r);
    showTab('dados');
  }

  function corpoEndereco() {
    return {
      CD_DEPOSITO: parseInt(document.getElementById('endDeposito').value, 10),
      CODIGO: document.getElementById('endCodigo').value.trim(),
      SETOR: document.getElementById('endSetor').value.trim(),
      RUA: document.getElementById('endRua').value.trim(),
      MODULO: document.getElementById('endModulo').value.trim(),
      NIVEL: document.getElementById('endNivel').value.trim(),
      POSICAO: document.getElementById('endPosicao').value.trim(),
      FGACTIVE: document.getElementById('endAtivo').value,
      OBSERVACAO: document.getElementById('endObs').value.trim(),
      TP_ENDERECO: document.getElementById('endTipo').value,
      SITUACAO: document.getElementById('endSituacao').value,
      QTD_CAPACIDADE: document.getElementById('endCapacidade').value.trim(),
      FG_MONOPRODUTO: document.getElementById('endMonoproduto').value,
      FG_MONOLOTE: document.getElementById('endMonolote').value,
      CODIGO_BARRAS: document.getElementById('endBarras').value.trim(),
    };
  }

  function preencherAbreDeposito() {
    var sel = document.getElementById('depAbrir');
    if (!sel) return;
    var atual = document.getElementById('depId').value;
    sel.innerHTML = '';
    var novo = document.createElement('option');
    novo.value = '';
    novo.textContent = 'Novo';
    sel.appendChild(novo);
    depositosLista.forEach(function (d) {
      var o = document.createElement('option');
      o.value = String(d.CD_DEPOSITO);
      o.textContent = d.CODIGO + ' — ' + d.NOME;
      sel.appendChild(o);
    });
    if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
    var btn = document.getElementById('btnExcluirDeposito');
    if (btn) btn.disabled = !atual;
  }

  function limparFormDeposito() {
    document.getElementById('formDeposito').reset();
    document.getElementById('depId').value = '';
    document.getElementById('depAtivo').value = 'S';
    document.getElementById('depAbrir').value = '';
    document.getElementById('btnExcluirDeposito').disabled = true;
  }

  function abrirDeposito(id) {
    if (!id) {
      limparFormDeposito();
      return;
    }
    var d = depositosLista.find(function (x) { return String(x.CD_DEPOSITO) === String(id); });
    if (!d) return;
    document.getElementById('depId').value = String(d.CD_DEPOSITO);
    document.getElementById('depCodigo').value = d.CODIGO || '';
    document.getElementById('depNome').value = d.NOME || '';
    document.getElementById('depAtivo').value = d.FGACTIVE === 'N' ? 'N' : 'S';
    document.getElementById('depObs').value = d.OBSERVACAO || '';
    document.getElementById('depAbrir').value = String(d.CD_DEPOSITO);
    document.getElementById('btnExcluirDeposito').disabled = false;
  }

  function salvarDeposito(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (depSubmitting) return;
    var btn = document.getElementById('btnSalvarDeposito');
    var label = btn.innerHTML;
    var codigo = document.getElementById('depCodigo').value.trim();
    var nome = document.getElementById('depNome').value.trim();
    if (!codigo || !nome) {
      showMessage('Informe código e nome do depósito.', 'error');
      return;
    }
    var id = document.getElementById('depId').value;
    depSubmitting = true;
    btn.disabled = true;
    btn.innerHTML = '<i class="bx bx-loader-alt bx-spin"></i> Salvando...';
    showLoading('Salvando', id ? 'Corrigindo o depósito...' : 'Gravando o depósito...');
    yieldPaint().then(function () {
      return api(id ? '/api/wms/depositos/' + encodeURIComponent(id) : '/api/wms/depositos', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({
          CODIGO: codigo,
          NOME: nome,
          FGACTIVE: document.getElementById('depAtivo').value,
          OBSERVACAO: document.getElementById('depObs').value.trim(),
        }),
      });
    }).then(function (salvo) {
      if (salvo && salvo.CD_DEPOSITO) document.getElementById('depId').value = String(salvo.CD_DEPOSITO);
      return carregarCombos();
    }).then(function () {
      showMessage('Salvo com sucesso.', 'success');
    }).catch(function (err) {
      showMessage(err.message || 'Erro ao gravar o depósito.', 'error');
    }).finally(function () {
      hideLoading();
      setTimeout(function () {
        depSubmitting = false;
        btn.disabled = false;
        btn.innerHTML = label;
      }, 600);
    });
  }

  function excluirDeposito() {
    var id = document.getElementById('depId').value;
    if (!id) {
      showMessage('Abra um depósito já gravado para excluir.', 'info');
      return;
    }
    pedirConfirmacao(
      'Excluir este depósito?',
      'Só é possível quando não há endereço neste depósito.'
    ).then(function (ok) {
      if (!ok) return;
      showLoading('Excluindo', 'Verificando endereços deste depósito...');
      return yieldPaint().then(function () {
        return api('/api/wms/depositos/' + encodeURIComponent(id), { method: 'DELETE' });
      }).then(function () {
        limparFormDeposito();
        showMessage('Depósito excluído.', 'success');
        return carregarCombos();
      }).catch(function (err) {
        showMessage(err.message || 'Não foi possível excluir o depósito.', 'error');
      }).finally(hideLoading);
    });
  }

  function salvarEndereco(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (endSubmitting) return;
    var btn = document.getElementById('btnSalvarEndereco');
    var label = btn.innerHTML;
    var body = corpoEndereco();
    if (!Number.isFinite(body.CD_DEPOSITO) || !body.CODIGO) {
      showMessage('Informe o depósito e o código do endereço.', 'error');
      return;
    }
    var id = document.getElementById('endId').value;
    endSubmitting = true;
    btn.disabled = true;
    btn.innerHTML = '<i class="bx bx-loader-alt bx-spin"></i> Salvando...';
    showLoading('Salvando', 'Gravando o endereço...');
    yieldPaint().then(function () {
      return api(id ? '/api/wms/enderecos/' + encodeURIComponent(id) : '/api/wms/enderecos', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
    }).then(function (salvo) {
      selecionado = salvo;
      if (salvo && salvo.CD_ENDERECO) document.getElementById('endId').value = String(salvo.CD_ENDERECO);
      showMessage('Salvo com sucesso.', 'success');
      return filtrar({ manterMensagem: true });
    }).catch(function (err) {
      showMessage(err.message || 'Erro ao gravar o endereço.', 'error');
    }).finally(function () {
      hideLoading();
      setTimeout(function () {
        endSubmitting = false;
        btn.disabled = false;
        btn.innerHTML = label;
      }, 600);
    });
  }

  function excluirPorId(id) {
    if (!id) {
      showMessage('Abra um endereço já gravado para excluir.', 'info');
      return Promise.resolve();
    }
    return pedirConfirmacao(
      'Excluir este endereço?',
      'Só é possível quando não há produto associado.'
    ).then(function (ok) {
      if (!ok) return;
      showLoading('Excluindo', 'Verificando associações...');
      return yieldPaint().then(function () {
        return api('/api/wms/enderecos/' + encodeURIComponent(id), { method: 'DELETE' });
      });
    }).then(function (apagou) {
      if (!apagou) return;
      if (selecionado && String(selecionado.CD_ENDERECO) === String(id)) {
        selecionado = null;
        document.getElementById('formEndereco').reset();
        document.getElementById('endId').value = '';
        document.getElementById('endAtivo').value = 'S';
        document.getElementById('endSituacao').value = 'LIVRE';
        mostrarOcupacao(null);
      }
      showMessage('Endereço excluído.', 'success');
      return filtrar({ manterMensagem: true });
    }).catch(function (err) {
      showMessage(err.message || 'Não foi possível excluir.', 'error');
    }).finally(hideLoading);
  }

  function excluirEndereco() {
    return excluirPorId(document.getElementById('endId').value);
  }

  function dataCurta(v) {
    if (!v) return '—';
    var s = String(v).slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : s;
  }

  function prepararVinculo() {
    var el = document.getElementById('vinculoTitulo');
    var box = document.getElementById('vinculoConteudo');
    if (!selecionado) {
      if (el) el.textContent = 'Escolha um endereço no Grid, no lápis, para ver a mercadoria que está nele.';
      if (box) box.hidden = true;
      return;
    }
    if (box) box.hidden = false;
    if (el) el.textContent = (selecionado.DEPOSITO_CODIGO ? selecionado.DEPOSITO_CODIGO + ' / ' : '') + (selecionado.CODIGO || selecionado.CD_ENDERECO);
    carregarOcupacao();
    carregarProdutos();
  }

  function carregarOcupacao() {
    if (!selecionado) return Promise.resolve();
    var body = document.getElementById('ocupacaoBody');
    return api('/api/wms/enderecos/' + selecionado.CD_ENDERECO + '/ocupacao').then(function (r) {
      var linhas = (r && r.linhas) || [];
      if (!body) return;
      if (!linhas.length) {
        body.innerHTML = '<tr><td colspan="5">Nenhuma mercadoria acondicionada neste endereço.</td></tr>';
        return;
      }
      body.innerHTML = linhas.map(function (p) {
        var dono = esc(p.DONO_CODIGO || p.CD_DONO) + (p.DONO_NOME ? ' — ' + esc(p.DONO_NOME) : '');
        var prod = esc(p.CODIGO_PRODUTO || p.CD_PRODUTO) + (p.NOME_PRODUTO ? ' · ' + esc(p.NOME_PRODUTO) : '');
        return '<tr><td>' + dono + '</td><td>' + prod + '</td><td>' + esc(p.LOTE || 'UNICO') + '</td><td>' + esc(dataCurta(p.VALIDADE)) + '</td><td style="text-align:right">' + esc(textoQtd(p.QTD)) + '</td></tr>';
      }).join('');
    }).catch(function (e) {
      if (body) body.innerHTML = '<tr><td colspan="5">' + esc(e.message || 'Não foi possível ler a ocupação.') + '</td></tr>';
    });
  }

  function abrirProdutos(id, rows) {
    selecionado = (rows || []).find(function (x) { return String(x.CD_ENDERECO) === String(id); }) || { CD_ENDERECO: id, CODIGO: String(id) };
    showTab('vinculo');
  }

  function carregarProdutos() {
    if (!selecionado) return Promise.resolve();
    return api('/api/wms/enderecos/' + selecionado.CD_ENDERECO + '/produtos').then(function (rows) {
      var body = document.getElementById('produtosBody');
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="4">Nenhum SKU associado no cadastro.</td></tr>';
        return;
      }
      body.innerHTML = rows.map(function (p) {
        return '<tr><td>' + esc(p.CD_DONO) + (p.NM_DONO ? ' — ' + esc(p.NM_DONO) : '') + '</td><td>' + esc(p.CODIGO) + '</td><td>' + esc(p.NOME) + '</td>' +
          '<td><button type="button" class="btn-filtro btn-filtro-danger" data-remover="' + esc(p.CD_PRODUTO) + '">Remover</button></td></tr>';
      }).join('');
      body.querySelectorAll('[data-remover]').forEach(function (btn) {
        btn.addEventListener('click', function () { removerProduto(Number(btn.getAttribute('data-remover'))); });
      });
    }).catch(function (e) {
      showMessage(e.message || 'Erro ao listar produtos.', 'error');
    });
  }

  function associar(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (vincSubmitting) return;
    if (!selecionado) {
      showMessage('Selecione um endereço.', 'error');
      return;
    }
    var btn = document.getElementById('btnAssociar');
    var label = btn.innerHTML;
    var cdDono = parseInt(document.getElementById('vincDono').value, 10);
    var codigo = document.getElementById('vincCodigo').value.trim();
    if (!Number.isFinite(cdDono) || !codigo) {
      showMessage('Informe o dono e o código do produto.', 'error');
      return;
    }
    vincSubmitting = true;
    btn.disabled = true;
    btn.innerHTML = '<i class="bx bx-loader-alt bx-spin"></i> Associando...';
    showLoading('Associando', 'Vinculando o produto ao endereço...');
    yieldPaint().then(function () {
      return api('/api/wms/enderecos/' + selecionado.CD_ENDERECO + '/produtos', {
        method: 'POST',
        body: JSON.stringify({ CD_DONO: cdDono, CODIGO: codigo }),
      });
    }).then(function () {
      document.getElementById('vincCodigo').value = '';
      showMessage('Produto associado.', 'success');
      return carregarProdutos();
    }).catch(function (err) {
      showMessage(err.message || 'Não foi possível associar.', 'error');
    }).finally(function () {
      hideLoading();
      setTimeout(function () {
        vincSubmitting = false;
        btn.disabled = false;
        btn.innerHTML = label;
      }, 600);
    });
  }

  function removerProduto(cdProduto) {
    if (!selecionado) return;
    showLoading('Removendo', 'Tirando o produto deste endereço...');
    yieldPaint().then(function () {
      return api('/api/wms/enderecos/' + selecionado.CD_ENDERECO + '/produtos/' + cdProduto, { method: 'DELETE' });
    }).then(function () {
      showMessage('Associação removida. O endereço continua cadastrado.', 'success');
      return carregarProdutos();
    }).catch(function (err) {
      showMessage(err.message || 'Erro ao remover.', 'error');
    }).finally(hideLoading);
  }

  function prepararMassa() {
    var sel = document.getElementById('massaDeposito');
    if (!sel) return;
    var atual = sel.value;
    sel.innerHTML = '';
    depositosLista.forEach(function (d) {
      var opt = document.createElement('option');
      opt.value = String(d.CD_DEPOSITO);
      opt.textContent = d.CODIGO + ' — ' + d.NOME;
      if (!atual && String(d.CODIGO || '').toUpperCase() === 'ATIV-DEP') opt.selected = true;
      sel.appendChild(opt);
    });
    if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
  }

  function corpoMassa() {
    return {
      CD_DEPOSITO: document.getElementById('massaDeposito').value,
      SETOR: document.getElementById('massaSetor').value,
      RUAS: document.getElementById('massaRuas').value,
      PREDIOS: document.getElementById('massaPredios').value,
      NIVEIS: document.getElementById('massaNiveis').value,
      POSICOES: document.getElementById('massaPosicoes').value,
      LARGURA_M: document.getElementById('massaLargura').value,
      PROFUNDIDADE_M: document.getElementById('massaProfundidade').value,
      ALTURA_M: document.getElementById('massaAltura').value,
      ALTURA_NIVEL_M: document.getElementById('massaAlturaNivel').value,
      LARGURA_CORREDOR_M: document.getElementById('massaCorredor').value,
      DISTANCIA_PREDIOS_M: document.getElementById('massaFolga').value,
      DISTANCIA_RUAS_M: document.getElementById('massaFolgaRua').value,
      FILTRO_RUA: document.getElementById('massaFiltroRua').value,
      FILTRO_LADO: document.getElementById('massaFiltroLado').value,
    };
  }

  function numeroMassa(id, padrao) {
    var el = document.getElementById(id);
    var n = Number(String(el && el.value || '').trim().replace(',', '.'));
    return Number.isFinite(n) ? n : padrao;
  }

  function metro(n) {
    return String(Math.round(n * 1000) / 1000).replace('.', ',');
  }

  function explicarGeometria() {
    var el = document.getElementById('massaGeometria');
    if (!el) return;
    var largura = numeroMassa('massaLargura', 1.2);
    var folga = numeroMassa('massaFolga', 0.15);
    var passo = largura + folga;
    var corredor = numeroMassa('massaCorredor', 2.8);
    var prof = numeroMassa('massaProfundidade', 1);
    var sobe = numeroMassa('massaAlturaNivel', 1.5);
    var gapRua = numeroMassa('massaFolgaRua', 2);
    var passoRua = corredor + (2 * prof) + gapRua;
    var predios = Math.max(0, Math.round(numeroMassa('massaPredios', 0)));
    var direito = Math.ceil(predios / 2);
    var esquerdo = Math.floor(predios / 2);
    el.textContent = 'Dentro da área, o par 01/02 nasce em X 0. O próximo par nasce a ' + metro(passo) + ' m (largura ' + metro(largura) + ' + folga ' + metro(folga) + '). O vão livre do corredor é ' + metro(corredor) + ' m. O nível 1 fica no chão e cada andar sobe ' + metro(sobe) + ' m. Entre o fundo de uma rua e o fundo da próxima sobram ' + metro(gapRua) + ' m; por isso o centro da rua seguinte fica a ' + metro(passoRua) + ' m, não a ' + metro(gapRua) + '. Com ' + predios + ' prédios, o lado direito fica com ' + direito + ' e o esquerdo com ' + esquerdo + '. Se o depósito já tem outra área, a prévia mostra em que X esta começa.';
  }

  function invalidarMassa() {
    massaUltimo = null;
    var btn = document.getElementById('btnMassaConfirmar');
    if (btn) btn.disabled = true;
  }

  function pintarPrevia(j) {
    document.getElementById('massaPreview').style.display = 'block';
    var onde = j.deslocamentoX > 0
      ? ' Esta área começa em X ' + String(j.deslocamentoX).replace('.', ',') + ' m, depois do que já existe neste depósito.'
      : '';
    document.getElementById('massaTotais').textContent = (j.aCriar === 0 && j.jaExistentes > 0
      ? 'Nada a criar. Os ' + j.jaExistentes + ' códigos desta grade já estão gravados neste depósito. Rodar de novo não duplica.'
      : ('Total da grade: ' + j.total + '. A criar: ' + j.aCriar + '. Já gravados neste depósito: ' + j.jaExistentes + '.')) + onde;
    var ruaSel = document.getElementById('massaFiltroRua');
    var ruaAtual = ruaSel.value;
    ruaSel.innerHTML = '<option value="">Todas</option>';
    (j.porRua || []).forEach(function (r) {
      var opt = document.createElement('option');
      opt.value = r.RUA;
      opt.textContent = r.RUA;
      ruaSel.appendChild(opt);
    });
    if (ruaAtual) ruaSel.value = ruaAtual;
    document.getElementById('massaCorpo').innerHTML = (j.amostra || []).map(function (linha) {
      return '<tr><td>' + esc(linha.CODIGO) + '</td><td>' + esc(linha.RUA) + '</td><td>' + esc(linha.MODULO) +
        '</td><td>' + esc(linha.NIVEL) + '</td><td>' + esc(linha.POSICAO) + '</td><td>' + esc(linha.LADO) +
        '</td><td>' + esc(linha.COORD_X) + '</td><td>' + esc(linha.COORD_Y) + '</td><td>' + esc(linha.COORD_Z) +
        '</td><td>' + esc(linha.ROTACAO_Y) + '</td><td>' + (linha.JA_EXISTE ? 'Gravado' : 'Novo') + '</td></tr>';
    }).join('');
    document.getElementById('massaAmostra').textContent =
      'Mostrando ' + (j.amostra || []).length + ' de ' + j.amostraTotal + ' do filtro. A gravação usa a grade inteira, não só estas linhas.';
    document.getElementById('btnMassaConfirmar').disabled = !(j.aCriar > 0);
    massaUltimo = corpoMassa();
  }

  function previaMassa() {
    var resumo = document.getElementById('massaResumo');
    if (resumo) resumo.style.display = 'none';
    prepararMassa();
    showLoading('Prévia', 'Montando a grade de endereços...');
    return yieldPaint().then(function () {
      return api('/api/wms/enderecos/gerar-massa/preview', {
        method: 'POST',
        body: JSON.stringify(corpoMassa()),
      });
    }).then(function (j) {
      pintarPrevia(j);
      showMessage('', '');
    }).catch(function (err) {
      invalidarMassa();
      showMessage(err.message || 'Não foi possível montar a prévia.', 'error');
    }).finally(hideLoading);
  }

  function confirmarMassa() {
    if (massaSubmitting || !massaUltimo) return;
    var atual = corpoMassa();
    if (atual.CD_DEPOSITO !== massaUltimo.CD_DEPOSITO || atual.SETOR !== massaUltimo.SETOR ||
        atual.RUAS !== massaUltimo.RUAS || atual.PREDIOS !== massaUltimo.PREDIOS ||
        atual.NIVEIS !== massaUltimo.NIVEIS || atual.POSICOES !== massaUltimo.POSICOES ||
        atual.LARGURA_M !== massaUltimo.LARGURA_M || atual.PROFUNDIDADE_M !== massaUltimo.PROFUNDIDADE_M ||
        atual.ALTURA_M !== massaUltimo.ALTURA_M || atual.ALTURA_NIVEL_M !== massaUltimo.ALTURA_NIVEL_M ||
        atual.LARGURA_CORREDOR_M !== massaUltimo.LARGURA_CORREDOR_M ||
        atual.DISTANCIA_PREDIOS_M !== massaUltimo.DISTANCIA_PREDIOS_M ||
        atual.DISTANCIA_RUAS_M !== massaUltimo.DISTANCIA_RUAS_M) {
      invalidarMassa();
      showMessage('Os parâmetros mudaram. Monte a prévia de novo.', 'warning');
      return;
    }
    massaSubmitting = true;
    var btn = document.getElementById('btnMassaConfirmar');
    btn.disabled = true;
    showLoading('Gerando', 'Gravando a grade inteira...');
    yieldPaint().then(function () {
      return api('/api/wms/enderecos/gerar-massa', { method: 'POST', body: JSON.stringify(atual) });
    }).then(function (j) {
      var linhas = (j.porRua || []).map(function (r) {
        return 'Rua ' + r.RUA + ' = ' + r.criados + ' criado(s)' + (r.jaExistentes ? ', ' + r.jaExistentes + ' já existente(s)' : '');
      }).join('. ');
      document.getElementById('massaResumo').style.display = 'block';
      document.getElementById('massaResumoTexto').textContent = j.criados > 0
        ? (j.criados + ' endereço(s) gravado(s) neste depósito. ' + linhas + '.')
        : ('Nenhum endereço novo. Estes códigos já estavam gravados neste depósito. ' + linhas + '.');
      document.getElementById('btnMassaVer').onclick = function () { return verGradeGerada(j, atual); };
      showMessage(j.criados > 0
        ? (j.criados + ' endereço(s) gravado(s). A lista abre no depósito e na área desta grade.')
        : 'Nenhum endereço novo. A lista abre os que já estão gravados neste depósito.', j.criados > 0 ? 'success' : 'warning');
      return verGradeGerada(j, atual);
    }).catch(function (err) {
      showMessage(err.message || 'A geração não foi salva.', 'error');
      return false;
    }).finally(function () {
      massaSubmitting = false;
      hideLoading();
    }).then(function (ok) {
      if (!ok) btn.disabled = false;
    });
  }

  function verGradeGerada(j, atual) {
    return carregarLocais().then(function () {
      var dep = document.getElementById('filtroDeposito');
      if (dep && j.cdDeposito != null) dep.value = String(j.cdDeposito);
      aplicarLocais();
      var area = document.getElementById('filtroArea');
      if (area && atual && atual.SETOR) area.value = String(atual.SETOR).toUpperCase();
      var cod = document.getElementById('filtroCodigo');
      if (cod) cod.value = j.prefixo || '';
      return filtrar({ manterMensagem: true });
    });
  }

  ['massaDeposito', 'massaSetor', 'massaRuas', 'massaPredios', 'massaNiveis', 'massaPosicoes',
    'massaLargura', 'massaProfundidade', 'massaAltura', 'massaAlturaNivel', 'massaCorredor', 'massaFolga', 'massaFolgaRua'].forEach(function (id) {
    document.getElementById(id).addEventListener('change', function () { invalidarMassa(); explicarGeometria(); });
    document.getElementById(id).addEventListener('input', function () { invalidarMassa(); explicarGeometria(); });
  });
  explicarGeometria();
  document.getElementById('btnGerarMassa').addEventListener('click', function () { showTab('massa'); });
  document.getElementById('btnMassaPrevia').addEventListener('click', previaMassa);
  document.getElementById('btnMassaConfirmar').addEventListener('click', confirmarMassa);
  document.getElementById('btnMassaVoltar').addEventListener('click', function () { showTab('grid'); });
  document.getElementById('massaFiltroRua').addEventListener('change', function () { if (massaUltimo) previaMassa(); });
  document.getElementById('massaFiltroLado').addEventListener('change', function () { if (massaUltimo) previaMassa(); });

  var visaoPronta = false;
  var visaoCena = null;

  function preencherOpcoesVisao(sel, valores, atual, rotuloTodas) {
    if (!sel) return;
    sel.innerHTML = '<option value="">' + rotuloTodas + '</option>';
    valores.forEach(function (valor) {
      var opt = document.createElement('option');
      opt.value = valor;
      opt.textContent = valor;
      sel.appendChild(opt);
    });
    if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
  }

  function preencherVisaoArea(cena, atual) {
    var mapa = {};
    (cena.enderecos || []).forEach(function (e) {
      if (!e.SETOR) return;
      var x = e.COORD_X == null ? 0 : Number(e.COORD_X);
      if (!mapa[e.SETOR] || x < mapa[e.SETOR]) mapa[e.SETOR] = x;
    });
    var nomes = Object.keys(mapa).sort(function (a, b) {
      return mapa[a] - mapa[b] || a.localeCompare(b);
    });
    preencherOpcoesVisao(document.getElementById('visaoArea'), nomes, atual, 'Todas');
  }

  function preencherVisaoRua(cena, area) {
    var ruaSel = document.getElementById('visaoRua');
    var atual = ruaSel.value;
    var ruas = {};
    (cena.enderecos || []).forEach(function (e) {
      if (!e.RUA) return;
      if (area && e.SETOR !== area) return;
      ruas[e.RUA] = true;
    });
    preencherOpcoesVisao(ruaSel, Object.keys(ruas).sort(), atual, 'Todas');
  }
  function prepararVisao() {
    var sel = document.getElementById('visaoDeposito');
    if (!sel) return;
    var atual = sel.value;
    sel.innerHTML = '';
    depositosLista.forEach(function (d) {
      var opt = document.createElement('option');
      opt.value = String(d.CD_DEPOSITO);
      opt.textContent = d.CODIGO + ' — ' + d.NOME;
      if (!atual && String(d.CODIGO || '').toUpperCase() === 'ATIV-DEP') opt.selected = true;
      sel.appendChild(opt);
    });
    var filtroDep = document.getElementById('filtroDeposito');
    if (!visaoPronta && filtroDep && filtroDep.value) atual = filtroDep.value;
    if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
    if (!visaoPronta) carregarVisao();
  }

  function carregarScript(src) {
    return new Promise(function (resolve, reject) {
      var ja = Array.prototype.some.call(document.scripts, function (s) { return (s.src || '').indexOf(src) >= 0; });
      if (src.indexOf('three.min.js') >= 0 && window.THREE) return resolve();
      if (src.indexOf('visao3d.js') >= 0 && window.__atlasVisaoVersao === '20261204-rua') return resolve();
      if (ja && src.indexOf('three.min.js') >= 0 && window.THREE) return resolve();
      var el = document.createElement('script');
      el.src = src;
      el.onload = function () { resolve(); };
      el.onerror = function () { reject(new Error('Não foi possível carregar ' + src)); };
      document.head.appendChild(el);
    });
  }

  function carregarVisao() {
    var id = document.getElementById('visaoDeposito').value;
    if (!id) return;
    showLoading('Visão 3D', 'Lendo as coordenadas do depósito...');
    yieldPaint().then(function () {
      return carregarScript('/js/three.min.js').then(function () {
        return carregarScript('/modulos/estoque-enderecos/js/visao3d.js?v=20261204-rua');
      }).then(function () {
        return api('/api/wms/enderecos/cena3d?cdDeposito=' + encodeURIComponent(id));
      });
    }).then(function (cena) {
      visaoCena = cena || {};
      var areaSel = document.getElementById('visaoArea');
      var areaAtual = areaSel.value;
      var filtroArea = document.getElementById('filtroArea');
      if (!areaAtual && filtroArea && filtroArea.value) areaAtual = filtroArea.value;
      preencherVisaoArea(visaoCena, areaAtual);
      preencherVisaoRua(visaoCena, areaSel.value);
      window.AtlasVisao3d.montar({
        cena: cena,
        canvas: document.getElementById('visaoCanvas'),
        mini: document.getElementById('visaoMini'),
        ficha: document.getElementById('visaoFicha'),
        area: function () { return document.getElementById('visaoArea').value; },
        rua: function () { return document.getElementById('visaoRua').value; },
        situacao: function () { return document.getElementById('visaoSituacao').value; },
      });
      if (areaSel.value && window.AtlasVisao3d.irParaArea) window.AtlasVisao3d.irParaArea();
      visaoPronta = true;
      var comCoord = (cena.enderecos || []).filter(function (e) { return e.COORD_X != null; }).length;
      showMessage(comCoord + ' endereço(s) com coordenada no galpão.', comCoord ? 'success' : 'warning');
    }).catch(function (err) {
      showMessage(err.message || 'Não foi possível abrir a visão 3D.', 'error');
    }).finally(hideLoading);
  }

  document.getElementById('btnVisaoCarregar').addEventListener('click', carregarVisao);
  document.getElementById('visaoRecarregar').addEventListener('click', function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    carregarVisao();
  });
  document.getElementById('visaoDeposito').addEventListener('change', function () { visaoPronta = false; carregarVisao(); });
  document.getElementById('visaoArea').addEventListener('change', function () {
    var area = document.getElementById('visaoArea').value;
    if (visaoCena) preencherVisaoRua(visaoCena, area);
    document.getElementById('visaoRua').value = '';
    if (window.AtlasVisao3d && window.AtlasVisao3d.irParaArea) window.AtlasVisao3d.irParaArea();
  });
  document.getElementById('visaoRua').addEventListener('change', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.filtrar(); });
  ['visaoDono', 'visaoProduto', 'visaoLote'].forEach(function (id) {
    document.getElementById(id).addEventListener('change', function () {
      if (window.AtlasVisao3d && window.AtlasVisao3d.opcoes) window.AtlasVisao3d.opcoes();
      if (window.AtlasVisao3d && window.AtlasVisao3d.filtrar) window.AtlasVisao3d.filtrar();
    });
  });
  document.getElementById('visaoSituacao').addEventListener('change', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.filtrar(); });
  document.getElementById('btnVisaoSubir').addEventListener('click', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.nivel(1); });
  document.getElementById('btnVisaoDescer').addEventListener('click', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.nivel(-1); });
  document.getElementById('btnVisaoRuaProx').addEventListener('click', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.rua(1); });
  document.getElementById('btnVisaoRuaAnt').addEventListener('click', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.rua(-1); });

  document.querySelectorAll('.end-container .tab-btn').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });
  document.getElementById('filtroForm').addEventListener('submit', function (e) {
    e.preventDefault();
    filtrar();
  });
  document.getElementById('filtroDeposito').addEventListener('change', aplicarLocais);
  document.getElementById('filtroArea').addEventListener('change', aplicarLocais);
  document.getElementById('filtroRua').addEventListener('change', aplicarLocais);
  document.getElementById('filtroModulo').addEventListener('change', aplicarLocais);
  document.getElementById('btnLimpar').addEventListener('click', limparFiltro);
  document.getElementById('btnVerGalpao').addEventListener('click', verNoGalpao);
  document.getElementById('btnNovo').addEventListener('click', novo);
  document.getElementById('btnNovoRegistroGrid').addEventListener('click', novo);
  document.getElementById('btnVoltarGrid').addEventListener('click', function () { showTab('filtros'); });
  document.getElementById('depAbrir').addEventListener('change', function () {
    abrirDeposito(document.getElementById('depAbrir').value);
  });
  document.getElementById('formDeposito').addEventListener('submit', salvarDeposito);
  document.getElementById('btnExcluirDeposito').addEventListener('click', excluirDeposito);
  document.getElementById('btnCancelarDeposito').addEventListener('click', function () {
    limparFormDeposito();
    showMessage('', '');
  });
  document.getElementById('formEndereco').addEventListener('submit', salvarEndereco);
  document.getElementById('btnCancelarEndereco').addEventListener('click', function () {
    showMessage('', '');
    showTab('grid');
  });
  document.getElementById('formVinculo').addEventListener('submit', associar);
  carregarCombos();
})();
