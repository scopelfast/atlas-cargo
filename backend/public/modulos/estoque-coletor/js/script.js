(function () {
  var leituras = [];
  var seq = 0;
  var estado = { codigo: '', em: 0, emCurso: false };
  var donoCarregado = '';
  var donosLista = [];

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
    var box = document.querySelector('.col-container');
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

  function qtdTxt(n) {
    var v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 6 });
  }

  function showTab(id) {
    document.querySelectorAll('.col-container .tab-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === id);
    });
    document.querySelectorAll('.col-container .tab-content').forEach(function (c) {
      c.classList.toggle('active', c.id === 'tab-' + id);
    });
  }

  function selectDono() {
    return document.querySelector('.col-container #filtroDono');
  }

  function cdDonoAtual() {
    var sel = selectDono();
    if (!sel) return NaN;
    var opt = sel.options[sel.selectedIndex];
    if (!opt || opt.value === '') return NaN;
    var n = parseInt(opt.getAttribute('data-cd') || opt.value, 10);
    if (Number.isFinite(n) && n > 0) return n;
    var texto = String(opt.textContent || '').trim();
    for (var i = 0; i < donosLista.length; i++) {
      if (donosLista[i].rotulo === texto) return donosLista[i].id;
    }
    return NaN;
  }

  function limparResultado() {
    var confirma = document.getElementById('colConfirma');
    var fefo = document.getElementById('colFefo');
    if (confirma) {
      confirma.hidden = true;
      confirma.querySelectorAll('[data-k]').forEach(function (n) { n.textContent = ''; });
    }
    if (fefo) {
      fefo.hidden = true;
      fefo.innerHTML = '';
    }
    var onde = document.getElementById('colOnde');
    if (onde) {
      onde.hidden = true;
      onde.innerHTML = '';
    }
  }

  function nomeDono(onde) {
    if (!onde) return '—';
    var cod = onde.donoCodigo || '';
    var nome = onde.donoNome || '';
    if (cod && nome) return cod + ' — ' + nome;
    return nome || cod || '—';
  }

  function dataBr(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    return m[3] + '/' + m[2] + '/' + m[1];
  }

  function resumoOnde(onde) {
    if (!onde) return '—';
    if (onde.enderecoIndisponivel) return 'Posição indisponível';
    var n = (onde.posicoes || []).length;
    if (!n) return 'Sem posição';
    return n + (n === 1 ? ' posição' : ' posições');
  }

  function fraseOnde(onde, oficial) {
    if (!onde || onde.enderecoIndisponivel) {
      return 'Não foi possível ler as posições. O saldo oficial não foi alterado.';
    }
    var n = (onde.posicoes || []).length;
    var oficialTxt = 'Saldo oficial disponível: ' + qtdTxt(oficial) + '.';
    if (!n) return oficialTxt + ' Nenhuma posição do galpão guarda este produto.';
    var nas = ' Nas posições: ' + qtdTxt(onde.qtdEnderecada) + ' em ' + n + (n === 1 ? ' posição.' : ' posições.');
    var diff = Number(oficial) - Number(onde.qtdEnderecada);
    if (!Number.isFinite(Number(oficial))) return 'Nas posições: ' + qtdTxt(onde.qtdEnderecada) + '.';
    if (Math.abs(diff) < 1e-6) return oficialTxt + nas + ' As duas quantidades batem.';
    if (diff > 0) return oficialTxt + nas + ' Ficam ' + qtdTxt(diff) + ' sem posição no galpão.';
    return oficialTxt + nas + ' A soma nas posições passa o saldo oficial em ' + qtdTxt(-diff) + '.';
  }

  function gruposOnde(posicoes) {
    var map = {};
    var ordem = [];
    (posicoes || []).forEach(function (p) {
      var k = [p.depositoCodigo, p.setor, p.rua, p.modulo, p.posicao, p.lado].join('|');
      if (!map[k]) {
        map[k] = {
          depositoCodigo: p.depositoCodigo,
          depositoNome: p.depositoNome,
          setor: p.setor,
          rua: p.rua,
          modulo: p.modulo,
          posicao: p.posicao,
          lado: p.lado,
          niveis: [],
        };
        ordem.push(map[k]);
      }
      map[k].niveis.push(p);
    });
    ordem.forEach(function (g) {
      g.niveis.sort(function (a, b) { return (Number(b.nivel) || 0) - (Number(a.nivel) || 0); });
    });
    return ordem;
  }

  function mostrarOnde(onde, oficial) {
    var el = document.getElementById('colOnde');
    if (!el) return;
    if (!onde) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    var topo = '<p class="col-onde-topo">' + esc(fraseOnde(onde, oficial)) +
      (onde.cortado ? ' Mostrando as primeiras 80 posições.' : '') + '</p>';
    var grupos = gruposOnde(onde.posicoes).map(function (g) {
      var dep = (g.depositoCodigo || '—') + (g.depositoNome ? ' — ' + g.depositoNome : '');
      var caminho = ['Área ' + (g.setor || '—'), 'Rua ' + (g.rua || '—'), 'Prédio ' + (g.modulo || '—'), 'Posição ' + (g.posicao || '—')];
      if (g.lado) caminho.push('Lado ' + g.lado);
      var niveis = g.niveis.map(function (p) {
        var lote = p.lote ? ('Lote ' + p.lote) : 'Sem lote';
        var val = p.validade ? dataBr(p.validade) : 'Sem validade';
        return '<div class="col-nivel"><b>Nível ' + esc(p.nivel || '—') + '</b><span class="qtd">' + esc(qtdTxt(p.qtd)) +
          '</span><small>' + esc(lote + ' · ' + val) + '</small><code>' + esc(p.codigo || '') + '</code></div>';
      }).join('');
      return '<div class="col-onde-grupo"><h4>Depósito ' + esc(dep) + '</h4><p class="col-onde-caminho">' +
        esc(caminho.join(' · ')) + '</p><div class="col-pilha">' + niveis + '</div></div>';
    }).join('');
    el.innerHTML = topo + grupos;
    el.hidden = false;
  }

  function mostrarConfirmacao(leitura) {
    var el = document.getElementById('colConfirma');
    if (!el || !leitura) return;
    function por(k, v) {
      var n = el.querySelector('[data-k="' + k + '"]');
      if (n) n.textContent = v;
    }
    por('descricao', leitura.nome || '—');
    por('sku', leitura.codigoEstoque || '—');
    por('unidade', leitura.unidade || '—');
    por('qtd', qtdTxt(leitura.qtdDisponivel));
    por('dono', nomeDono(leitura.onde));
    el.hidden = false;
  }

  function mostrarFefo(body) {
    var el = document.getElementById('colFefo');
    if (!el) return;
    var lotes = body && Array.isArray(body.lotes) ? body.lotes : [];
    el.hidden = false;
    if (!body || body.confiavel !== true || !lotes.length) {
      el.innerHTML = '<p class="hint">' + esc((body && body.mensagem) || 'Não há sugestão FEFO confiável.') + '</p>';
      return;
    }
    var linhas = lotes.map(function (l) {
      var qtd = l && l.qtdDisponivel != null ? l.qtdDisponivel : l && l.qtdEstimada;
      var validade = l && l.semValidade ? 'Sem validade' : (l && (l.validadeBr || l.validade)) || '';
      return '<tr><td>' + esc(l && l.ordem) + '</td><td>' + esc(l && l.lote) + '</td><td>' + esc(validade) + '</td><td>' + esc(qtdTxt(qtd)) + '</td></tr>';
    }).join('');
    var intro = 'Sugestão de separação, da validade mais próxima para a mais distante.';
    if (body.qtdDisponivelSku != null && Number.isFinite(Number(body.qtdDisponivelSku))) {
      intro += ' Disponível do SKU: ' + qtdTxt(body.qtdDisponivelSku) + '.';
    }
    el.innerHTML =
      '<p>' + esc(intro) + '</p>' +
      '<table><thead><tr><th>Ordem</th><th>Lote</th><th>Validade</th><th>Qtd disponível</th></tr></thead><tbody>' +
      linhas + '</tbody></table>' +
      (body.aviso ? '<p class="hint">' + esc(body.aviso) + '</p>' : '');
  }

  function renderGrid() {
    var body = document.getElementById('leiturasBody');
    var meta = document.getElementById('leiturasMeta');
    if (!leituras.length) {
      if (meta) meta.textContent = 'Nenhuma leitura nesta sessão.';
      if (body) body.innerHTML = '';
      return;
    }
    if (meta) meta.textContent = leituras.length + ' leitura(s) deste dono, só nesta tela. Nada foi gravado.';
    body.innerHTML = leituras.map(function (r, i) {
      return '<tr data-i="' + i + '"><td>' + esc(r.hora) + '</td><td>' + esc(r.codigo) + '</td><td>' + esc(r.sku) + '</td><td>' + esc(r.descricao) + '</td><td>' + esc(r.unidade) + '</td><td>' + esc(r.disponivel) + '</td><td>' + esc(r.ondeResumo || '—') + '</td></tr>';
    }).join('');
  }

  function concluir(n) {
    if (n !== seq || !window.WmsColetorLeitura) return;
    estado = window.WmsColetorLeitura.concluirLeitura(estado, Date.now());
  }

  function lerCodigo(codigo) {
    var inp = document.getElementById('colCodigo');
    var cod = String(codigo || '').trim();
    if (!cod) return;
    var cdDono = cdDonoAtual();
    if (!Number.isFinite(cdDono)) {
      showMessage('Selecione o dono do estoque. Nada foi gravado.', 'error');
      showTab('filtros');
      return;
    }
    if (!window.WmsColetorLeitura) {
      showMessage('Leitura indisponível nesta tela. Nada foi gravado.', 'error');
      return;
    }
    var decisao = window.WmsColetorLeitura.avaliarLeituraRepetida(estado, cod, Date.now(), 600);
    if (!decisao.aceitar) {
      if (decisao.motivo === 'repetida' || decisao.motivo === 'em-curso') {
        showMessage('Leitura repetida ignorada. Nada foi gravado.', 'error');
      }
      return;
    }
    estado = decisao.estado;
    var n = ++seq;
    limparResultado();
    showMessage('Lendo código…', 'info');
    showLoading('Coletor', 'Lendo o código…', 'Nada será gravado.');
    yieldPaint().then(function () {
      return fetch(
        '/api/wms/recebimento/coletor-codigo?cdDono=' + encodeURIComponent(cdDono) + '&codigo=' + encodeURIComponent(cod),
        { headers: authHeaders() }
      );
    }).then(function (r) {
      return r.json().then(function (body) { return { ok: r.ok, body: body || {} }; });
    }).then(function (resp) {
      if (n !== seq) return null;
      if (!resp.ok) {
        showMessage((resp.body && resp.body.error) || 'Código não encontrado para este dono. Nada foi gravado.', 'error');
        return null;
      }
      mostrarConfirmacao(resp.body);
      var agora = new Date();
      leituras.unshift({
        id: n,
        hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        codigo: cod,
        sku: resp.body.codigoEstoque || '—',
        descricao: resp.body.nome || '—',
        unidade: resp.body.unidade || '—',
        qtdNumero: resp.body.qtdDisponivel,
        disponivel: qtdTxt(resp.body.qtdDisponivel),
        onde: resp.body.onde || null,
        ondeResumo: resumoOnde(resp.body.onde),
        fefo: null
      });
      mostrarOnde(resp.body.onde, resp.body.qtdDisponivel);
      renderGrid();
      showMessage('Produto localizado. A leitura não gravou estoque.', 'success');
      var cdProduto = parseInt(resp.body.cdProduto, 10);
      if (!Number.isFinite(cdProduto)) return null;
      return fetch(
        '/api/wms/separacao/opl/sugestao-fefo?cdDono=' + encodeURIComponent(cdDono) + '&cdProduto=' + encodeURIComponent(cdProduto),
        { headers: authHeaders() }
      ).then(function (r) { return r.json(); }).then(function (body) {
        if (n !== seq) return;
        for (var i = 0; i < leituras.length; i++) {
          if (leituras[i].id === n) leituras[i].fefo = body;
        }
        mostrarFefo(body);
      });
    }).catch(function () {
      if (n !== seq) return;
      showMessage('Não foi possível ler o código. Nada foi gravado.', 'error');
    }).then(function () {
      hideLoading();
      concluir(n);
      if (inp && n === seq) inp.select();
    });
  }

  function abrirLeitura() {
    var cdDono = cdDonoAtual();
    if (!Number.isFinite(cdDono)) {
      showMessage('Selecione o dono do estoque.', 'error');
      showTab('filtros');
      return;
    }
    if (String(cdDono) !== donoCarregado) {
      leituras = [];
      donoCarregado = String(cdDono);
      renderGrid();
      limparResultado();
    }
    showTab('dados');
    var inp = document.getElementById('colCodigo');
    if (inp) inp.focus();
  }

  function carregarDonos() {
    showLoading('Coletor', 'Carregando donos do estoque…', '');
    return yieldPaint().then(function () {
      return fetch('/api/wms/donos-estoque', { headers: authHeaders() });
    }).then(function (r) {
      return r.json().then(function (body) { return { ok: r.ok, body: body }; });
    }).then(function (resp) {
      var sel = selectDono();
      if (!sel) return;
      var atual = parseInt(sel.value, 10);
      var rows = Array.isArray(resp.body) ? resp.body : [];
      donosLista = [];
      sel.innerHTML = '';
      var ph = document.createElement('option');
      ph.value = '';
      ph.textContent = 'Selecione...';
      sel.appendChild(ph);
      rows.forEach(function (d) {
        var id = parseInt(d && (d.CD_DONO != null ? d.CD_DONO : d.cd_dono), 10);
        if (!Number.isFinite(id) || id <= 0) return;
        var cod = d.CODIGO != null ? String(d.CODIGO).trim() : '';
        var nome = d.NOME != null ? String(d.NOME).trim() : '';
        var rotulo = cod && nome ? cod + ' — ' + nome : (nome || cod || ('Dono ' + id));
        donosLista.push({ id: id, rotulo: rotulo });
        var opt = document.createElement('option');
        opt.value = String(id);
        opt.setAttribute('data-cd', String(id));
        opt.textContent = rotulo;
        sel.appendChild(opt);
      });
      if (Number.isFinite(atual) && atual > 0) sel.value = String(atual);
      if (!sel.value && donosLista.length === 1) sel.value = String(donosLista[0].id);
      if (Number.isFinite(cdDonoAtual())) showMessage('', '');
      if (!resp.ok) showMessage((resp.body && resp.body.error) || 'Não foi possível listar os donos.', 'error');
    }).catch(function () {
      showMessage('Não foi possível listar os donos. Nada foi gravado.', 'error');
    }).then(function () {
      hideLoading();
    });
  }

  document.querySelectorAll('.col-container .tab-btn').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });

  document.getElementById('filtroForm').addEventListener('submit', function (e) {
    e.preventDefault();
    abrirLeitura();
  });

  document.getElementById('btnLimpar').addEventListener('click', function () {
    var selDono = selectDono();
    if (selDono) selDono.value = '';
    document.getElementById('colCodigo').value = '';
    leituras = [];
    donoCarregado = '';
    limparResultado();
    renderGrid();
    showMessage('', '');
    showTab('filtros');
  });

  document.getElementById('btnNovo').addEventListener('click', function () {
    document.getElementById('colCodigo').value = '';
    limparResultado();
    showMessage('', '');
    abrirLeitura();
  });

  selectDono().addEventListener('change', function () {
    if (Number.isFinite(cdDonoAtual())) showMessage('', '');
    if (String(cdDonoAtual() || '') !== donoCarregado) {
      leituras = [];
      renderGrid();
      limparResultado();
    }
  });

  document.getElementById('colCodigo').addEventListener('keydown', function (ev) {
    if (ev.repeat) return;
    if (ev.key !== 'Enter' && ev.key !== 'NumpadEnter') return;
    ev.preventDefault();
    lerCodigo(ev.target.value);
  });

  document.getElementById('leiturasBody').addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr');
    if (!tr) return;
    var i = parseInt(tr.getAttribute('data-i'), 10);
    var row = leituras[i];
    if (!row) return;
    document.querySelectorAll('#leiturasBody tr.sel').forEach(function (el) { el.classList.remove('sel'); });
    tr.classList.add('sel');
    mostrarConfirmacao({
      nome: row.descricao,
      codigoEstoque: row.sku,
      unidade: row.unidade,
      qtdDisponivel: row.qtdNumero,
      onde: row.onde
    });
    mostrarOnde(row.onde, row.qtdNumero);
    if (row.fefo) mostrarFefo(row.fefo);
    showTab('dados');
  });

  renderGrid();
  carregarDonos();
})();
