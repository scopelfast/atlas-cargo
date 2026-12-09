(function () {
  var linhas = [];
  var visiveis = [];
  var selecionada = null;
  var sugestoes = [];
  var posicaoEscolhida = null;
  var cdNfeFixo = null;
  var confirmando = false;
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  function authHeaders(json) {
    var headers = {};
    if (json) headers['Content-Type'] = 'application/json';
    var token = localStorage.getItem('token');
    if (token) headers.Authorization = 'Bearer ' + token;
    try {
      var user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user && (user.login || user.SGUSUARIO)) headers['user-login'] = user.login || user.SGUSUARIO;
    } catch (e) {}
    return headers;
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(texto, tipo) {
    var kind = tipo === 'ok' ? 'success' : tipo === 'erro' ? 'error' : 'info';
    if (typeof window.showMessage === 'function') {
      window.showMessage(texto || '', kind, false);
    }
  }

  function showLoading(titulo, texto) {
    var o = $('loadingOverlay');
    if (!o) return;
    $('loadingTitle').textContent = titulo || 'Carregando';
    $('loadingText').textContent = texto || 'Aguarde...';
    $('loadingDetalhe').textContent = 'Isso pode levar alguns segundos.';
    if (o.parentNode !== document.body) document.body.appendChild(o);
    o.style.display = 'flex';
  }

  function hideLoading() {
    var o = $('loadingOverlay');
    if (!o) return;
    o.style.display = 'none';
    var box = document.querySelector('.acond-container');
    if (o.parentNode === document.body && box) box.insertBefore(o, box.firstChild);
  }

  function yieldPaint() {
    return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
  }

  function qtdTxt(n) {
    var v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  }

  function dataBr(v) {
    if (!v) return '—';
    var s = String(v).slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    return s;
  }

  function chaveLinha(l) {
    return String(l.CD_NFE) + '|' + String(l.nItem);
  }

  function lerFiltroSessao() {
    try {
      var raw = sessionStorage.getItem('wmsAcondFiltro');
      if (!raw) return null;
      sessionStorage.removeItem('wmsAcondFiltro');
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  async function api(url, opts) {
    var res = await fetch(url, opts || { headers: authHeaders(false) });
    var body = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var err = new Error((body && body.error) || res.statusText || 'Erro na consulta');
      err.status = res.status;
      throw err;
    }
    return body;
  }

  function passaFiltro(l) {
    var nf = String($('filtroNf').value || '').trim().toLowerCase();
    var prod = String($('filtroProduto').value || '').trim().toLowerCase();
    var lote = String($('filtroLote').value || '').trim().toLowerCase();
    if (cdNfeFixo != null && Number(l.CD_NFE) !== cdNfeFixo) return false;
    if (nf) {
      var chave = String(l.CHAVE_NFE || '').toLowerCase();
      var numero = String(l.NUMERO_NF || '').toLowerCase();
      if (chave.indexOf(nf) < 0 && numero.indexOf(nf) < 0) return false;
    }
    if (prod) {
      var cod = String(l.codigoProduto || '').toLowerCase();
      var desc = String(l.descricao || '').toLowerCase();
      if (cod.indexOf(prod) < 0 && desc.indexOf(prod) < 0) return false;
    }
    if (lote) {
      var lx = String(l.loteExibicao || '').toLowerCase();
      if (lx.indexOf(lote) < 0) return false;
    }
    return true;
  }

  var gridPendentes = null;
  var gridPosicoes = null;
  var gridEtiquetas = null;

  function gridEditorPronto() {
    return typeof window.GridEditor !== 'undefined';
  }

  function carregarGridEditor() {
    if (gridEditorPronto()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = '/js/grid-editor.js?_=' + Date.now();
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('Não foi possível carregar o grid.')); };
      document.head.appendChild(s);
    });
  }

  function textoTipoEndereco(s) {
    if (s.TP_ENDERECO === 'PULMAO') return 'Pulmão';
    if (s.TP_ENDERECO === 'PICKING') return 'Picking';
    if (s.TP_ENDERECO === 'ARMAZENAGEM') return 'Armazenagem';
    return s.TP_ENDERECO || '—';
  }

  function textoOcupacaoEndereco(s) {
    var cad = String(s.SITUACAO || '').toUpperCase();
    if (cad === 'BLOQUEADO') return 'Bloqueada';
    if (cad === 'INVENTARIO') return 'Inventário';
    if (cad === 'AVARIA') return 'Avaria';
    if (s.MESMO_PRODUTO && s.OUTRO_PRODUTO) return 'Misto';
    if (s.MESMO_PRODUTO) return 'Este produto';
    if (s.OUTRO_PRODUTO) return 'Outro produto';
    if (Number(s.QTD_OCUPADA) > 0) return 'Ocupada';
    return 'Livre';
  }

  function garantirGridPendentes() {
    if (!gridEditorPronto()) return null;
    if (gridPendentes) return gridPendentes;
    var host = $('acondGrid');
    if (!host) return null;
    host.innerHTML = '';
    gridPendentes = new window.GridEditor({
      container: '#acondGrid',
      columns: [
        { field: '_id', header: 'ID', editable: false, isId: true, hidden: true },
        { field: 'NUMERO_NF', header: 'NF', editable: false, width: '11%' },
        { field: 'nItem', header: 'Item', editable: false, width: '7%' },
        {
          field: 'codigoProduto',
          header: 'Produto',
          editable: false,
          width: '32%',
          format: function (v, row) {
            var cod = v || '—';
            var desc = row && row.descricao ? String(row.descricao) : '';
            return '<span class="acond-prod-cod" title="' + esc(cod) + '">' + esc(cod) + '</span>' +
              (desc ? '<span class="acond-prod-desc" title="' + esc(desc) + '">' + esc(desc) + '</span>' : '');
          },
        },
        { field: 'loteExibicao', header: 'Lote', editable: false, width: '16%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
        { field: 'validade', header: 'Validade', editable: false, width: '13%', format: function (v) { return dataBr(v); } },
        { field: 'qtdPendente', header: 'Pendente', editable: false, width: '11%', align: 'right', format: function (v) { return qtdTxt(v); } },
      ],
      actionsWidth: '10%',
      apiEndpoint: '/api/wms/acondicionamento/pendentes',
      buildFetchHeaders: function () { return authHeaders(false); },
      autoSave: false,
      canDeleteRow: function () { return false; },
      onDelete: function () { return Promise.resolve(); },
      onBeforeEdit: function (id) {
        var linha = visiveis.filter(function (l) { return chaveLinha(l) === String(id); })[0];
        if (linha) {
          selecionar(linha);
          showTab('acondicionar');
        }
        return Promise.resolve(false);
      },
    });
    return gridPendentes;
  }

  function renderTabela() {
    visiveis = linhas.filter(passaFiltro);
    var cont = $('acondGridCountText');
    if (cont) cont.textContent = visiveis.length + ' registro(s) encontrado(s)';
    if (selecionada && !visiveis.some(function (l) { return chaveLinha(l) === chaveLinha(selecionada); })) {
      selecionar(null);
    }
    var rows = visiveis.map(function (l) {
      return {
        _id: chaveLinha(l),
        NUMERO_NF: l.NUMERO_NF || l.CD_NFE,
        nItem: l.nItem,
        codigoProduto: l.codigoProduto,
        descricao: l.descricao,
        loteExibicao: l.loteExibicao,
        validade: l.validade,
        qtdPendente: l.qtdPendente,
      };
    });
    return carregarGridEditor().then(function () {
      var g = garantirGridPendentes();
      if (g) g.render(rows);
    }).catch(function (e) {
      toast(e.message || 'Não foi possível carregar o grid.', 'erro');
    });
  }

  function renderFicha() {
    var painel = $('acondPainel');
    var vazio = $('acondVazio');
    if (!selecionada) {
      painel.hidden = true;
      vazio.hidden = false;
      return;
    }
    vazio.hidden = true;
    painel.hidden = false;
    var l = selecionada;
    $('acondFicha').innerHTML =
      '<div class="acond-ficha-largo"><span>Produto</span><strong>' + esc(l.codigoProduto) + '</strong>' +
      '<span class="acond-prod-desc">' + esc(l.descricao) + '</span></div>' +
      '<div><span>NF</span><strong>' + esc(l.NUMERO_NF || '') + ' · item ' + esc(l.nItem) + '</strong>' +
      '<span class="acond-chave">' + esc(l.CHAVE_NFE) + '</span></div>' +
      '<div><span>Qtd pendente</span><strong>' + esc(qtdTxt(l.qtdPendente)) + '</strong></div>' +
      '<div><span>Lote</span><strong>' + esc(l.loteExibicao) + '</strong></div>' +
      '<div><span>Validade</span><strong>' + esc(dataBr(l.validade)) + '</strong></div>' +
      '<div><span>Entrada no armazém</span><strong>' + esc(l.dtEntradaArmazem ? new Date(l.dtEntradaArmazem).toLocaleString('pt-BR') : '—') + '</strong></div>' +
      '<div><span>Conferente</span><strong>' + esc(l.conferente || '—') + '</strong></div>';
    var q = $('acondQtd');
    q.max = String(l.qtdPendente);
    q.value = String(l.qtdPendente);
  }

  function showTab(tabId) {
    document.querySelectorAll('.acond-container .tab-content').forEach(function (c) {
      c.classList.toggle('active', c.id === 'tab-' + tabId);
    });
    document.querySelectorAll('#acondAbas .tab-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabId);
    });
  }

  function garantirGridPosicoes() {
    if (!gridEditorPronto()) return null;
    if (gridPosicoes) return gridPosicoes;
    var host = $('acondPosGrid');
    if (!host) return null;
    host.innerHTML = '';
    gridPosicoes = new window.GridEditor({
      container: '#acondPosGrid',
      columns: [
        { field: 'CD_ENDERECO', header: 'ID', editable: false, isId: true, hidden: true },
        { field: 'CODIGO', header: 'Posição', editable: false, width: '20%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
        { field: 'MODULO', header: 'Módulo', editable: false, width: '7%' },
        { field: 'NIVEL', header: 'Nível', editable: false, width: '6%' },
        { field: 'POSICAO', header: 'Pos', editable: false, width: '6%' },
        { field: 'tipoTxt', header: 'Tipo', editable: false, width: '14%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
        { field: 'ocupacaoTxt', header: 'Ocupação', editable: false, width: '13%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
        { field: 'DONOS', header: 'Dono', editable: false, width: '18%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
        { field: 'QTD_OCUPADA', header: 'Qtd', editable: false, width: '8%', align: 'right', format: function (v) { return qtdTxt(v); } },
      ],
      actionsWidth: '8%',
      apiEndpoint: '/api/wms/ocupacao/sugestao',
      buildFetchHeaders: function () { return authHeaders(false); },
      autoSave: false,
      canDeleteRow: function () { return false; },
      onDelete: function () { return Promise.resolve(); },
      onBeforeEdit: function (id) {
        var s = sugestoes.filter(function (x) { return String(x.CD_ENDERECO) === String(id); })[0];
        if (s) escolherSugestao(s);
        return Promise.resolve(false);
      },
    });
    return gridPosicoes;
  }

  function renderSugestoes() {
    var rows = sugestoes.map(function (s) {
      return {
        CD_ENDERECO: s.CD_ENDERECO,
        CODIGO: s.CODIGO,
        MODULO: s.MODULO || '—',
        NIVEL: s.NIVEL || '—',
        POSICAO: s.POSICAO || '—',
        tipoTxt: textoTipoEndereco(s),
        ocupacaoTxt: textoOcupacaoEndereco(s),
        DONOS: s.DONOS || '—',
        QTD_OCUPADA: s.QTD_OCUPADA,
      };
    });
    return carregarGridEditor().then(function () {
      var g = garantirGridPosicoes();
      if (g) g.render(rows);
    }).catch(function (e) {
      toast(e.message || 'Não foi possível carregar o grid.', 'erro');
    });
  }

  function opcoesUnicas(lista, campo, aceita) {
    var visto = {};
    var out = [];
    lista.forEach(function (item) {
      if (aceita && !aceita(item)) return;
      var v = String(item[campo] || '').trim();
      if (!v || visto[v]) return;
      visto[v] = true;
      out.push(v);
    });
    out.sort(function (a, b) { return a.localeCompare(b, 'pt-BR', { numeric: true }); });
    return out;
  }

  function preencherSelectLocal(sel, valores, atual, placeholder) {
    var html = '<option value="">' + placeholder + '</option>';
    valores.forEach(function (v) {
      html += '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    });
    sel.innerHTML = html;
    sel.value = valores.indexOf(atual) >= 0 ? atual : '';
  }

  function aplicarLocais(locais) {
    var lista = Array.isArray(locais) ? locais : [];
    var setor = $('acondSetor').value;
    var rua = $('acondRua').value;
    var modulo = $('acondModulo').value;
    var nivel = $('acondNivel').value;
    var pos = $('acondPosFiltro').value;
    var setores = opcoesUnicas(lista, 'setor');
    var ruas = opcoesUnicas(lista, 'rua', function (item) {
      return !setor || item.setor === setor;
    });
    var modulos = opcoesUnicas(lista, 'modulo', function (item) {
      if (setor && item.setor !== setor) return false;
      if (rua && item.rua !== rua) return false;
      return true;
    });
    var niveis = opcoesUnicas(lista, 'nivel', function (item) {
      if (setor && item.setor !== setor) return false;
      if (rua && item.rua !== rua) return false;
      if (modulo && item.modulo !== modulo) return false;
      return true;
    });
    var poss = opcoesUnicas(lista, 'posicao', function (item) {
      if (setor && item.setor !== setor) return false;
      if (rua && item.rua !== rua) return false;
      if (modulo && item.modulo !== modulo) return false;
      if (nivel && item.nivel !== nivel) return false;
      return true;
    });
    preencherSelectLocal($('acondSetor'), setores, setor, 'Todas');
    preencherSelectLocal($('acondRua'), ruas, rua, 'Todas');
    preencherSelectLocal($('acondModulo'), modulos, modulo, 'Todos');
    preencherSelectLocal($('acondNivel'), niveis, nivel, 'Todos');
    preencherSelectLocal($('acondPosFiltro'), poss, pos, 'Todas');
    return $('acondSetor').value !== setor || $('acondRua').value !== rua ||
      $('acondModulo').value !== modulo || $('acondNivel').value !== nivel ||
      $('acondPosFiltro').value !== pos;
  }

  function textoLocal(body) {
    var n = (body && body.sugestoes && body.sugestoes.length) || 0;
    var total = body && body.total != null ? body.total : n;
    if (body && body.filtrado) {
      var corte = n < total ? ' Mostrando ' + n + ' de ' + total + '.' : '';
      return n + ' posição(ões) neste recorte.' + corte;
    }
    return 'Sem filtro, as 5 melhores para este item. Área, rua, módulo, nível, pos, tipo, ocupação e dono abrem a lista.';
  }

  async function carregarSugestoes() {
    if (!selecionada) {
      sugestoes = [];
      renderSugestoes();
      return;
    }
    var escolhida = posicaoEscolhida;
    var q = Number(String($('acondQtd').value || '').replace(',', '.'));
    if (!(q > 0)) q = Number(selecionada.qtdPendente);
    var url = '/api/wms/ocupacao/sugestao?cdDono=' + encodeURIComponent(selecionada.CD_DONO) +
      '&cdProduto=' + encodeURIComponent(selecionada.cdProduto) +
      '&qtd=' + encodeURIComponent(q) +
      '&lote=' + encodeURIComponent(selecionada.lote || '') +
      '&setor=' + encodeURIComponent($('acondSetor').value || '') +
      '&rua=' + encodeURIComponent($('acondRua').value || '') +
      '&modulo=' + encodeURIComponent($('acondModulo').value || '') +
      '&nivel=' + encodeURIComponent($('acondNivel').value || '') +
      '&posicao=' + encodeURIComponent($('acondPosFiltro').value || '') +
      '&tipo=' + encodeURIComponent($('acondTipo').value || '') +
      '&ocupacao=' + encodeURIComponent($('acondOcupacao').value || 'para') +
      '&donoOcupacao=' + encodeURIComponent($('acondDono').value || '');
    try {
      var body = await api(url);
      if (aplicarLocais(body && body.locais)) return carregarSugestoes();
      sugestoes = (body && body.sugestoes) || [];
      if ($('acondLocalInfo')) $('acondLocalInfo').textContent = textoLocal(body);
    } catch (e) {
      toast(e.message || 'Não foi possível sugerir posição.', 'erro');
      sugestoes = [];
    }
    if (escolhida) {
      var ainda = sugestoes.filter(function (s) { return s.CD_ENDERECO === escolhida.CD_ENDERECO; })[0];
      posicaoEscolhida = ainda || null;
      if (!ainda) $('acondPosicao').value = '';
    }
    renderSugestoes();
  }

  async function selecionar(linha) {
    esconderLiberacao();
    selecionada = linha;
    posicaoEscolhida = null;
    if ($('acondPosicao')) $('acondPosicao').value = '';
    renderTabela();
    renderFicha();
    if (linha) await carregarSugestoes();
    else {
      sugestoes = [];
      posicaoEscolhida = null;
      renderSugestoes();
    }
  }

  function escolherSugestao(s) {
    posicaoEscolhida = s;
    $('acondPosicao').value = s.CODIGO || '';
    renderSugestoes();
  }

  async function carregarPendentes(opcoes) {
    showLoading('Pendentes', 'Lendo NF encerradas ainda sem posição...');
    await yieldPaint();
    try {
      var q = new URLSearchParams();
      var dono = $('filtroDono').value;
      if (dono) q.set('cdDono', dono);
      if (cdNfeFixo != null) q.set('cdNfe', String(cdNfeFixo));
      var body = await api('/api/wms/acondicionamento/pendentes' + (q.toString() ? '?' + q.toString() : ''));
      linhas = Array.isArray(body) ? body : [];
      var manter = selecionada ? chaveLinha(selecionada) : '';
      selecionada = linhas.filter(function (l) { return chaveLinha(l) === manter; })[0] || null;
      await renderTabela();
      renderFicha();
      if (selecionada) await carregarSugestoes();
      if (opcoes && opcoes.irGrid) showTab('grid');
    } catch (e) {
      linhas = [];
      selecionada = null;
      renderTabela();
      renderFicha();
      toast(e.message || 'Erro ao listar pendentes.', 'erro');
    } finally {
      hideLoading();
    }
  }

  async function carregarDonos() {
    try {
      var rows = await api('/api/wms/donos-estoque');
      var sel = $('filtroDono');
      if (!Array.isArray(rows)) return;
      rows.forEach(function (d) {
        var o = document.createElement('option');
        o.value = String(d.CD_DONO);
        o.textContent = (d.CODIGO || '') + ' — ' + (d.NOME || '');
        sel.appendChild(o);
        var o2 = o.cloneNode(true);
        if ($('acondDono')) $('acondDono').appendChild(o2);
        var o3 = o.cloneNode(true);
        if ($('etqDono')) $('etqDono').appendChild(o3);
      });
    } catch (e) {}
  }

  async function aplicarBip(valor) {
    var c = String(valor || '').trim();
    if (!c) return;
    var dig = c.replace(/\D/g, '');
    if (dig.length === 44) {
      $('filtroNf').value = dig;
      $('filtroProduto').value = '';
    } else {
      $('filtroProduto').value = c;
    }
    await carregarPendentes();
    if (visiveis.length === 1) {
      selecionar(visiveis[0]);
      showTab('acondicionar');
    } else if (!visiveis.length) {
      toast('Nenhuma linha pendente para esta leitura.', 'erro');
      showTab('grid');
    } else {
      showTab('grid');
    }
    $('acondBip').value = '';
  }

  async function resolverPosicaoDigitada() {
    var c = String($('acondPosicao').value || '').trim();
    if (!c) {
      posicaoEscolhida = null;
      renderSugestoes();
      return;
    }
    var local = sugestoes.filter(function (s) {
      return String(s.CODIGO || '').toLowerCase() === c.toLowerCase() ||
        String(s.CODIGO_BARRAS || '').toLowerCase() === c.toLowerCase();
    });
    if (local.length === 1) {
      escolherSugestao(local[0]);
      return;
    }
    try {
      var body = await api('/api/wms/acondicionamento/endereco?codigo=' + encodeURIComponent(c));
      escolherSugestao(body);
    } catch (e) {
      posicaoEscolhida = null;
      renderSugestoes();
      toast(e.message || 'Posição não encontrada.', 'erro');
    }
  }

  function qtdValida() {
    if (!selecionada) return null;
    var q = Number(String($('acondQtd').value || '').replace(',', '.'));
    if (!(q > 0)) {
      toast('Informe a quantidade.', 'erro');
      return null;
    }
    if (q - Number(selecionada.qtdPendente) > 1e-6) {
      toast('A quantidade não pode passar do pendente (' + qtdTxt(selecionada.qtdPendente) + ').', 'erro');
      $('acondQtd').value = String(selecionada.qtdPendente);
      return null;
    }
    return Number(q.toFixed(6));
  }

  function esconderLiberacao() {
    var box = $('acondLiberacao');
    if (box) box.hidden = true;
  }

  function mostrarLiberacao() {
    var box = $('acondLiberacao');
    if (box) box.hidden = false;
  }

  async function confirmar(comAutorizacao) {
    if (confirmando) return;
    if (!selecionada) {
      toast('Selecione a linha da etiqueta.', 'erro');
      return;
    }
    if (!posicaoEscolhida || !posicaoEscolhida.CD_ENDERECO) {
      toast('Escolha ou bipe a posição.', 'erro');
      return;
    }
    var qtd = qtdValida();
    if (qtd == null) return;
    var l = selecionada;
    var loteChave = l.lote ? l.lote : 'UNICO';
    var chave = String(l.CD_NFE) + '_' + String(l.nItem) + '_' + String(posicaoEscolhida.CD_ENDERECO) + '_' + loteChave;
    var extra = {};
    if (comAutorizacao) {
      extra.justificativaMistura = String($('acondLibJust').value || '').trim();
      extra.autorizadoLogin = String($('acondLibLogin').value || '').trim();
      extra.autorizadoSenha = String($('acondLibSenha').value || '');
      if (!extra.justificativaMistura || !extra.autorizadoLogin || !extra.autorizadoSenha) {
        toast('Informe justificativa, usuário e senha do autorizador.', 'erro');
        return;
      }
    }
    confirmando = true;
    var btn = $('btnConfirmar');
    if (btn) btn.disabled = true;
    showLoading('Acondicionando', 'Gravando a posição...');
    await yieldPaint();
    try {
      var res = await fetch('/api/wms/ocupacao/alocar', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          CD_DONO: l.CD_DONO,
          CD_PRODUTO: l.cdProduto,
          CD_ENDERECO: posicaoEscolhida.CD_ENDERECO,
          QTD: qtd,
          LOTE: l.lote || null,
          VALIDADE: l.validade ? String(l.validade).slice(0, 10) : null,
          REF_CD_NFE: l.CD_NFE,
          IDEMPOTENCY_KEY: chave,
          justificativaMistura: extra.justificativaMistura || undefined,
          autorizadoLogin: extra.autorizadoLogin || undefined,
          autorizadoSenha: extra.autorizadoSenha || undefined,
        }),
      });
      var body = await res.json().catch(function () { return {}; });
      if (res.status === 409 && body && body.precisaAutorizacao) {
        mostrarLiberacao();
        toast(body.error || 'Peça autorização para colocar outro produto nesta posição.', 'erro');
        return;
      }
      if (!res.ok) throw new Error((body && body.error) || 'Não foi possível acondicionar.');
      var codigo = posicaoEscolhida.CODIGO;
      if (body && body.idempotente) {
        toast('Este acondicionamento já estava gravado em ' + codigo + '. A quantidade não foi somada.', 'erro');
      } else {
        toast('Acondicionado em ' + codigo + (body && body.CODIGO_PALETE ? '. Palete ' + body.CODIGO_PALETE : ''), 'ok');
      }
      if (l.NUMERO_NF && !$('etqNf').value.trim()) $('etqNf').value = String(l.NUMERO_NF);
      $('acondPosicao').value = '';
      $('acondBip').value = '';
      if ($('acondLibJust')) $('acondLibJust').value = '';
      if ($('acondLibSenha')) $('acondLibSenha').value = '';
      esconderLiberacao();
      posicaoEscolhida = null;
      await carregarPendentes();
      if (!selecionada) showTab('grid');
    } catch (e) {
      toast(e.message || 'Erro ao acondicionar.', 'erro');
    } finally {
      confirmando = false;
      if (btn) btn.disabled = false;
      hideLoading();
    }
  }

  $('acondBip').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      aplicarBip($('acondBip').value);
    }
  });

  $('acondPosicao').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      resolverPosicaoDigitada();
    }
  });

  $('acondQtd').addEventListener('change', function () {
    if (!selecionada) return;
    var q = qtdValida();
    if (q != null) carregarSugestoes();
  });
  ['acondSetor', 'acondRua', 'acondModulo', 'acondNivel', 'acondPosFiltro', 'acondTipo', 'acondOcupacao', 'acondDono'].forEach(function (id) {
    $(id).addEventListener('change', function () { carregarSugestoes(); });
  });
  document.querySelectorAll('#acondAbas .tab-btn').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });
  $('btnVoltarNota').addEventListener('click', function () { showTab('grid'); });
  $('btnVoltarGrid').addEventListener('click', function () { showTab('filtros'); });

  var etiquetasPalete = [];
  var candidatasEtq = [];

  function nfEtiqueta() {
    var v = String($('etqNf').value || '').trim();
    if (!v) v = String($('filtroNf').value || '').trim();
    if (v) $('etqNf').value = v;
    return v;
  }

  function garantirGridEtiquetas() {
    if (!gridEditorPronto()) return null;
    if (gridEtiquetas) return gridEtiquetas;
    var host = $('etqGrid');
    if (!host) return null;
    host.innerHTML = '';
    gridEtiquetas = new window.GridEditor({
      container: '#etqGrid',
      columns: [
        { field: 'CODIGO', header: 'ID', editable: false, isId: true, width: '11%' },
        { field: 'NUMERO_NF', header: 'NF', editable: false, width: '7%', format: function (v, row) { return (v || '') + (row && row.SERIE ? '/' + row.SERIE : ''); } },
        { field: 'dono', header: 'Dono', editable: false, width: '12%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
        { field: 'nItem', header: 'Item', editable: false, width: '5%', format: function (v) { return v == null || v === '' ? '—' : v; } },
        {
          field: 'codigoProduto',
          header: 'Produto',
          editable: false,
          width: '26%',
          format: function (v, row) {
            var cod = v || '';
            var desc = row && row.descricao ? String(row.descricao) : '';
            var t = cod && desc ? cod + ' · ' + desc : (cod || desc || '—');
            return '<span title="' + esc(t) + '">' + esc(t) + '</span>';
          },
        },
        { field: 'lote', header: 'Lote', editable: false, width: '12%', format: function (v) { return v || '—'; } },
        { field: 'validade', header: 'Validade', editable: false, width: '9%', format: function (v) { return dataBr(v); } },
        { field: 'qtd', header: 'Qtd', editable: false, width: '6%', align: 'right', format: function (v) { return qtdTxt(v); } },
        { field: 'posicao', header: 'Posição', editable: false, width: '24%', format: function (v) { var t = v || '—'; return '<span title="' + esc(t) + '">' + esc(t) + '</span>'; } },
      ],
      showActions: false,
      apiEndpoint: '/api/wms/acondicionamento/etiquetas-palete',
      buildFetchHeaders: function () { return authHeaders(false); },
      autoSave: false,
    });
    return gridEtiquetas;
  }

  function esconderCandidatas() {
    var box = $('etqCandidatas');
    if (!box) return;
    box.hidden = true;
    box.innerHTML = '';
  }

  function pintarCandidatas(pack) {
    var box = $('etqCandidatas');
    if (!box) return;
    var lista = (pack && pack.candidatas) || [];
    candidatasEtq = lista;
    box.innerHTML = lista.map(function (c, i) {
      var nf = (c.NUMERO_NF || '—') + (c.SERIE ? '/' + c.SERIE : '');
      var linha = [c.dono || 'Sem dono', c.emitente || '', c.emissao ? dataBr(c.emissao) : '', c.paletes + ' palete(s)'];
      return '<button type="button" class="etq-candidata" data-i="' + i + '"><strong>NF ' + esc(nf) + '</strong>' +
        '<span>' + esc(linha.filter(Boolean).join(' · ')) + '</span>' +
        '<span>Chave ' + esc(c.CHAVE_NFE) + '</span></button>';
    }).join('') + (pack && pack.cortado ? '<p class="acond-hint">Há mais notas. Informe a chave ou refine série e dono.</p>' : '');
    box.hidden = false;
    etiquetasPalete = [];
  }

  async function pintarEtiquetas(pack) {
    esconderCandidatas();
    var rows = (pack && pack.etiquetas) || [];
    etiquetasPalete = rows;
    var nf = (pack && pack.NUMERO_NF) ? pack.NUMERO_NF + (pack.SERIE ? '/' + pack.SERIE : '') : '';
    var extra = [pack && pack.donoNota, pack && pack.emitente, pack && pack.emissao ? dataBr(pack.emissao) : '', pack && pack.CHAVE_NFE ? 'chave ' + pack.CHAVE_NFE : ''].filter(Boolean);
    $('etqContagem').textContent = rows.length
      ? rows.length + ' palete(s) na NF ' + nf + (extra.length ? ' · ' + extra.join(' · ') : '') + '.'
      : (nf ? 'NF ' + nf + ' sem etiqueta.' : 'Nenhuma etiqueta.');
    await carregarGridEditor();
    var g = garantirGridEtiquetas();
    if (g) g.render(rows);
  }

  function htmlEtiquetaPalete(r) {
    var nf = (r.NUMERO_NF || '') + (r.SERIE ? '/' + r.SERIE : '');
    return '<article class="label">' +
      '<div class="kicker">Palete</div>' +
      '<div class="codigo">' + esc(r.CODIGO) + '</div>' +
      '<svg class="bc-svg" data-bc="' + esc(r.CODIGO) + '"></svg>' +
      '<div class="sku">' + esc(r.codigoProduto) + '</div>' +
      '<div class="desc">' + esc(r.descricao) + '</div>' +
      '<div class="grade">' +
      '<div><span>Qtd</span><strong>' + esc(qtdTxt(r.qtd)) + '</strong></div>' +
      '<div><span>Lote</span><strong>' + esc(r.lote || '—') + '</strong></div>' +
      '<div><span>Validade</span><strong>' + esc(dataBr(r.validade)) + '</strong></div>' +
      '<div><span>Posição</span><strong>' + esc(r.posicao || '—') + '</strong></div>' +
      '</div>' +
      '<div class="rodape">NF ' + esc(nf) + ' · item ' + esc(r.nItem == null ? '—' : r.nItem) +
      (r.dono ? ' · ' + esc(r.dono) : '') +
      (r.CHAVE_NFE ? '<br>Chave ' + esc(r.CHAVE_NFE) : '') + '</div></article>';
  }

  function abrirImpressaoPaletes(janela, rows, titulo) {
    if (!janela) {
      toast('O navegador bloqueou a janela de impressão.', 'erro');
      return;
    }
    var miolo = '';
    for (var i = 0; i < rows.length; i += 2) {
      miolo += '<div class="sheet">' + htmlEtiquetaPalete(rows[i]) +
        (rows[i + 1] ? htmlEtiquetaPalete(rows[i + 1]) : '') + '</div>';
    }
    var css = '@page{size:A4 portrait;margin:8mm}body{margin:0;font-family:system-ui,Segoe UI,sans-serif;color:#111}' +
      '.toolbar{position:fixed;bottom:0;left:0;right:0;padding:10px;background:#f1f5f9;border-top:1px solid #cbd5e1;text-align:center}' +
      '.toolbar button{font:600 15px system-ui;padding:10px 18px;border:0;border-radius:8px;background:#059669;color:#fff;cursor:pointer}' +
      '.sheet{display:flex;gap:8mm;page-break-after:always}.sheet:last-of-type{page-break-after:auto}' +
      '.label{flex:1;border:1px solid #111;border-radius:4px;padding:6mm;min-height:88mm;box-sizing:border-box}' +
      '.kicker{font-size:11pt;letter-spacing:.12em;text-transform:uppercase;color:#333}' +
      '.codigo{font-size:28pt;font-weight:800;letter-spacing:.04em;margin:1mm 0 2mm}' +
      '.sku{font-size:16pt;font-weight:700;margin-top:3mm}.desc{font-size:12pt;margin-top:1mm}' +
      '.grade{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:4mm}' +
      '.grade span{display:block;font-size:9pt;color:#444}.grade strong{font-size:14pt}' +
      '.rodape{margin-top:4mm;font-size:10pt}' +
      '@media print{.toolbar{display:none!important}}';
    janela.document.open();
    janela.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(titulo) +
      '</title><style>' + css + '</style></head><body>' + miolo +
      '<div class="toolbar"><button type="button" onclick="window.print()">Imprimir</button></div>' +
      '<script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script>' +
      '<script>setTimeout(function(){if(typeof JsBarcode!=="function")return;document.querySelectorAll("svg.bc-svg").forEach(function(el){try{JsBarcode(el,el.getAttribute("data-bc"),{format:"CODE128",displayValue:false,height:56,margin:0,width:1.8});}catch(e){}});},40);<\/script>' +
      '</body></html>');
    janela.document.close();
  }

  function corpoEtiqueta(nf) {
    return {
      nf: nf,
      serie: String($('etqSerie').value || '').trim(),
      cdDono: String($('etqDono').value || '').trim(),
    };
  }

  async function consultarEtiquetas(gerar) {
    var nf = nfEtiqueta();
    if (!nf) {
      toast('Informe o número, a chave da NF ou o código do palete.', 'erro');
      return;
    }
    var janela = null;
    if (gerar) {
      janela = window.open('', 'etiquetasPalete');
      if (!janela) {
        toast('O navegador bloqueou a janela de impressão.', 'erro');
        return;
      }
    }
    showLoading(gerar ? 'Gerando etiquetas' : 'Listando paletes', 'NF ' + nf);
    await yieldPaint();
    try {
      var filtro = corpoEtiqueta(nf);
      var qs = 'nf=' + encodeURIComponent(nf);
      if (filtro.serie) qs += '&serie=' + encodeURIComponent(filtro.serie);
      if (filtro.cdDono) qs += '&cdDono=' + encodeURIComponent(filtro.cdDono);
      var pack = gerar
        ? await api('/api/wms/acondicionamento/etiquetas-palete', {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify(filtro),
          })
        : await api('/api/wms/acondicionamento/etiquetas-palete?' + qs);
      if (pack && pack.ambiguo) {
        if (janela) janela.close();
        await pintarEtiquetas({ etiquetas: [] });
        pintarCandidatas(pack);
        $('etqContagem').textContent = pack.mensagem || 'Há mais de uma NF com esse número.';
        toast(pack.mensagem || 'Escolha a chave da nota.', 'erro');
        return;
      }
      await pintarEtiquetas(pack);
      if (!gerar) return;
      if (!pack.etiquetas || !pack.etiquetas.length) {
        if (janela) janela.close();
        toast('Esta nota ainda não tem palete. Confirme o acondicionamento antes.', 'erro');
        return;
      }
      abrirImpressaoPaletes(janela, pack.etiquetas, 'Etiquetas NF ' + (pack.NUMERO_NF || nf));
      toast((pack.novas ? pack.novas + ' palete(s) novo(s). ' : '') + 'Impressão aberta. O código não muda se gerar de novo.', 'ok');
    } catch (e) {
      if (janela) janela.close();
      toast(e.message || 'Não foi possível gerar as etiquetas.', 'erro');
    } finally {
      hideLoading();
    }
  }

  $('btnConfirmar').addEventListener('click', function () { confirmar(false); });
  $('btnConfirmarLiberacao').addEventListener('click', function () { confirmar(true); });
  $('btnListarEtq').addEventListener('click', function () { consultarEtiquetas(false); });
  $('btnGerarEtq').addEventListener('click', function () { consultarEtiquetas(true); });
  $('etqNf').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      consultarEtiquetas(false);
    }
  });
  $('etqCandidatas').addEventListener('click', function (ev) {
    var btn = ev.target.closest('.etq-candidata');
    if (!btn) return;
    var i = parseInt(btn.getAttribute('data-i'), 10);
    var c = candidatasEtq[i];
    if (!c || !c.CHAVE_NFE) return;
    $('etqNf').value = c.CHAVE_NFE;
    $('etqSerie').value = '';
    $('etqDono').value = '';
    consultarEtiquetas(false);
  });

  $('filtroForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    cdNfeFixo = null;
    carregarPendentes({ irGrid: true });
  });

  $('btnLimpar').addEventListener('click', function () {
    cdNfeFixo = null;
    $('filtroDono').value = '';
    $('filtroNf').value = '';
    $('filtroProduto').value = '';
    $('filtroLote').value = '';
    if ($('acondBip')) $('acondBip').value = '';
    linhas = [];
    visiveis = [];
    selecionada = null;
    renderFicha();
    var cont = $('acondGridCountText');
    if (cont) cont.textContent = '0 registro(s) encontrado(s)';
    var host = $('acondGrid');
    if (host) host.innerHTML = '<p class="empty">Aplicar filtros para carregar o grid.</p>';
    showTab('filtros');
  });

  var paleteAberto = null;
  var sobrasAbertas = [];
  var destinosMover = [];

  function linhaEtiqueta(p) {
    return {
      CODIGO: p.CODIGO,
      codigoProduto: p.codigoProduto,
      descricao: p.descricao,
      qtd: p.QTD,
      lote: p.LOTE,
      validade: p.VALIDADE,
      posicao: p.POSICAO || 'Sem posição',
      NUMERO_NF: p.NUMERO_NF,
      nItem: p.nItem,
      dono: p.DONO,
    };
  }

  function imprimirPalete(p, titulo) {
    if (!p || !p.CODIGO) return;
    var janela = window.open('', 'etiquetaPalete');
    abrirImpressaoPaletes(janela, [linhaEtiqueta(p)], titulo || ('Palete ' + p.CODIGO));
  }

  function chavePalete(prefixo) {
    return prefixo + '|' + Date.now() + '|' + Math.random().toString(36).slice(2, 8);
  }

  function fichaPalete(p) {
    if (!p) return '';
    return '<div><span>Palete</span><strong>' + esc(p.CODIGO) + '</strong></div>' +
      '<div><span>Situação</span><strong>' + esc(p.ST_UNIDADE) + '</strong></div>' +
      '<div><span>Produto</span><strong>' + esc(p.codigoProduto) + '</strong>' +
      '<span class="acond-prod-desc">' + esc(p.descricao) + '</span></div>' +
      '<div><span>Quantidade</span><strong>' + esc(qtdTxt(p.QTD)) + '</strong></div>' +
      '<div><span>Posição</span><strong>' + esc(p.POSICAO || 'Sem posição') + '</strong></div>' +
      '<div><span>Lote</span><strong>' + esc(p.LOTE || '—') + '</strong></div>';
  }

  async function resolverPosicao(codigo, host) {
    var cod = String(codigo || '').trim();
    if (!cod) throw new Error('Informe a posição.');
    var rows = await api('/api/wms/enderecos?codigo=' + encodeURIComponent(cod) + '&fgActive=S');
    var lista = Array.isArray(rows) ? rows : [];
    var exatos = lista.filter(function (r) {
      return String(r.CODIGO || '').trim().toLowerCase() === cod.toLowerCase();
    });
    if (!exatos.length) throw new Error('Posição não encontrada.');
    if (exatos.length === 1) {
      if (host) host.hidden = true;
      return exatos[0];
    }
    if (host) {
      host.hidden = false;
      host.innerHTML = exatos.map(function (r, i) {
        return '<button type="button" class="etq-candidata" data-end="' + esc(r.CD_ENDERECO) + '" data-cod="' + esc(r.CODIGO) + '">' +
          '<strong>' + esc(r.CODIGO) + '</strong><span>' + esc(r.DEPOSITO_CODIGO || '') + '</span></button>';
      }).join('');
    }
    throw new Error('Há mais de uma posição com esse código. Escolha na lista.');
  }

  async function localizarPalete() {
    var cod = String($('moverCodigo').value || '').trim();
    if (!cod) {
      toast('Informe o código do palete.', 'erro');
      return;
    }
    showLoading('Localizando palete', cod);
    try {
      paleteAberto = await api('/api/wms/paletes/' + encodeURIComponent(cod));
      $('moverFicha').innerHTML = fichaPalete(paleteAberto);
    } catch (e) {
      paleteAberto = null;
      $('moverFicha').innerHTML = '';
      toast(e.message || 'Palete não encontrado.', 'erro');
    } finally {
      hideLoading();
    }
  }

  async function confirmarMover(cdEndereco) {
    if (!paleteAberto) {
      toast('Localize o palete antes de mover.', 'erro');
      return;
    }
    showLoading('Movendo palete', paleteAberto.CODIGO);
    try {
      var destino = cdEndereco ? { CD_ENDERECO: cdEndereco } : await resolverPosicao($('moverDestino').value, $('moverCandidatas'));
      var body = await api('/api/wms/paletes/mover', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          codigo: paleteAberto.CODIGO,
          cdEndereco: destino.CD_ENDERECO,
          IDEMPOTENCY_KEY: chavePalete('MOVER'),
        }),
      });
      paleteAberto = body.palete || body;
      $('moverFicha').innerHTML = fichaPalete(paleteAberto);
      $('moverCandidatas').hidden = true;
      toast('Palete ' + (paleteAberto.CODIGO || '') + ' está em ' + (paleteAberto.POSICAO || 'a nova posição') + '.', 'ok');
    } catch (e) {
      toast(e.message || 'Não foi possível mover o palete.', 'erro');
    } finally {
      hideLoading();
    }
  }

  async function listarSobras() {
    showLoading('Sobras', 'Paletes sem posição');
    try {
      var rows = await api('/api/wms/paletes?situacao=ABERTA');
      var lista = Array.isArray(rows) ? rows : [];
      sobrasAbertas = lista;
      var host = $('sobraLista');
      host.innerHTML = lista.length ? lista.map(function (p) {
        return '<div class="sobra-linha"><button type="button" class="etq-candidata" data-sobra="' + esc(p.CODIGO) + '">' +
          '<strong>' + esc(p.CODIGO) + '</strong>' +
          '<span>' + esc(p.codigoProduto) + ' · ' + esc(qtdTxt(p.QTD)) + (p.LOTE ? ' · lote ' + esc(p.LOTE) : '') + '</span></button>' +
          '<button type="button" class="btn-filtro btn-filtro-limpar" data-imprimir="' + esc(p.CODIGO) + '"><i class="bx bx-printer"></i> Etiqueta</button></div>';
      }).join('') : '<p class="acond-hint">Nenhuma sobra aguardando posição.</p>';
    } catch (e) {
      toast(e.message || 'Não foi possível listar as sobras.', 'erro');
    } finally {
      hideLoading();
    }
  }

  async function guardarSobra() {
    var cod = String($('sobraCodigo').value || '').trim();
    if (!cod) {
      toast('Escolha a sobra na lista.', 'erro');
      return;
    }
    showLoading('Guardando sobra', cod);
    try {
      var destino = await resolverPosicao($('sobraDestino').value, null);
      var body = await api('/api/wms/paletes/reacondicionar', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          codigo: cod,
          cdEndereco: destino.CD_ENDERECO,
          IDEMPOTENCY_KEY: chavePalete('SOBRA'),
        }),
      });
      var p = body.palete || body;
      $('sobraPainel').hidden = true;
      toast('Sobra ' + (p.CODIGO || cod) + ' guardada em ' + (p.POSICAO || 'a posição') + '.', 'ok');
      await listarSobras();
    } catch (e) {
      toast(e.message || 'Não foi possível guardar a sobra.', 'erro');
    } finally {
      hideLoading();
    }
  }

  $('btnMoverLocalizar').addEventListener('click', localizarPalete);
  $('btnMoverConfirmar').addEventListener('click', function () { confirmarMover(null); });
  $('moverCodigo').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') { ev.preventDefault(); localizarPalete(); }
  });
  $('moverCandidatas').addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-end]');
    if (!btn) return;
    $('moverDestino').value = btn.getAttribute('data-cod') || '';
    confirmarMover(parseInt(btn.getAttribute('data-end'), 10));
  });
  $('btnListarSobras').addEventListener('click', listarSobras);
  $('sobraLista').addEventListener('click', function (ev) {
    var imp = ev.target.closest('[data-imprimir]');
    if (imp) {
      var codImp = imp.getAttribute('data-imprimir') || '';
      var alvo = sobrasAbertas.filter(function (p) { return p.CODIGO === codImp; })[0];
      if (alvo) imprimirPalete(alvo, 'Sobra ' + alvo.CODIGO);
      return;
    }
    var btn = ev.target.closest('[data-sobra]');
    if (!btn) return;
    $('sobraCodigo').value = btn.getAttribute('data-sobra') || '';
    $('sobraPainel').hidden = false;
  });
  $('btnGuardarSobra').addEventListener('click', guardarSobra);

  var sessao = lerFiltroSessao();
  carregarDonos().then(function () {
    if (sessao) {
      if (sessao.cdDono != null && $('filtroDono').querySelector('option[value="' + String(sessao.cdDono) + '"]')) {
        $('filtroDono').value = String(sessao.cdDono);
      }
      if (sessao.cdNfe != null) cdNfeFixo = parseInt(sessao.cdNfe, 10);
      if (sessao.chave) $('filtroNf').value = String(sessao.chave);
    }
    if (sessao) return carregarPendentes({ irGrid: true });
  });
})();
