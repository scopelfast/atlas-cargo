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
    var el = document.getElementById('message');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'message' + (text ? ' ' + (type || 'info') : '');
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

  function renderNfes(rows) {
    var host = document.getElementById('nfesLista');
    var lote = loteAtual();
    var lista = Array.isArray(rows) ? rows : [];
    if (!lote) {
      host.innerHTML = '<p class="hint">Selecione um lote para ver as NF.</p>';
      return;
    }
    if (!lista.length) {
      host.innerHTML = '<p class="hint">Nenhuma NF vinculada a este lote.</p>';
      return;
    }
    var bloqueado = faseBloqueia(lote.FASE);
    var html = '<table><thead><tr><th>NF</th><th>Chave</th><th>Status</th><th></th></tr></thead><tbody>';
    lista.forEach(function (n) {
      var cd = n.CD_NFE != null ? String(n.CD_NFE) : '';
      html += '<tr><td>' + esc(n.NUMERO_NF || cd) + '</td><td>' + esc(n.CHAVE_NFE || '') + '</td><td>' + esc(n.ST_RECEBIMENTO || '') + '</td><td>';
      if (bloqueado) {
        html += '<button type="button" class="btn-filtro btn-filtro-limpar" disabled title="Lote embarcado ou encerrado não permite desvincular.">Desvincular</button>';
      } else {
        html += '<button type="button" class="btn-filtro btn-filtro-limpar btn-desvincular" data-cd="' + esc(cd) + '"><i class="bx bx-unlink"></i> Desvincular</button>';
      }
      html += '</td></tr>';
    });
    html += '</tbody></table>';
    if (bloqueado) html += '<p class="hint">Não é possível desvincular NF de lote embarcado ou encerrado.</p>';
    host.innerHTML = html;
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
      o.textContent = (l.CODIGO || '') + ' — ' + (l.FASE || '') + ' (' + (l.Q_NFES || 0) + ' NF)' + carga;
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
        o.textContent = (l.CODIGO || '') + ' — ' + (l.NOME || l.FASE || '');
        cargaSel.appendChild(o);
      });
      if (atualCarga && Array.prototype.some.call(cargaSel.options, function (x) { return x.value === atualCarga; })) cargaSel.value = atualCarga;
    }
  }

  function renderTabela() {
    var body = document.getElementById('lotesBody');
    var meta = document.getElementById('lotesMeta');
    meta.textContent = lotes.length + ' lote(s).';
    if (!lotes.length) {
      body.innerHTML = '<tr><td colspan="6">Nenhum lote com esse filtro.</td></tr>';
      return;
    }
    var sel = document.getElementById('loteSelect').value;
    body.innerHTML = lotes.map(function (l) {
      var id = String(l.CD_LOTE);
      var seq = String(l.FG_EXIGIR_SEQUENCIA || '').trim().toUpperCase() === 'S' ? 'Sim' : 'Livre';
      var carga = l.CD_CARGA != null && l.CD_CARGA !== '' ? String(l.CD_CARGA) : '—';
      return '<tr class="' + (sel === id ? 'sel' : '') + '" data-id="' + esc(id) + '"><td>' + esc(l.CODIGO) + '</td><td>' + esc(l.FASE) + '</td><td>' + esc(l.Q_NFES || 0) + '</td><td>' + esc(carga) + '</td><td>' + seq + '</td><td><button type="button" class="btn-filtro btn-filtro-aplicar btn-abrir" data-id="' + esc(id) + '">Abrir</button></td></tr>';
    }).join('');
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
      showMessage('Filtro aplicado: ' + lotes.length + ' lote(s).', 'info');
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
      showMessage('Filtro limpo.', 'info');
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

  document.getElementById('lotesBody').addEventListener('click', function (ev) {
    var btn = ev.target.closest('.btn-abrir');
    if (!btn) return;
    document.getElementById('loteSelect').value = btn.getAttribute('data-id');
    renderTabela();
    showTab('dados');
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
      var html = '<table><thead><tr><th>Na doca</th><th>Código</th><th>NF</th><th>Série</th><th>Chave</th><th>Destinatário</th><th>Valor</th><th>Situação</th><th>Romaneio</th></tr></thead><tbody>';
      rows.forEach(function (n) {
        html += '<tr><td><input type="checkbox" class="nf-fisica" data-cd="' + esc(n.CD_NFE) + '"' + (n.FG_FISICA === 'S' ? ' checked' : '') + '></td><td>' + esc(n.CD_NFE) + '</td>';
        html += '<td>' + esc(n.NUMERO_NF || n.CD_NFE) + '</td><td>' + esc(n.SERIE || '') + '</td><td>' + esc(n.CHAVE_NFE || '') + '</td>';
        html += '<td>' + esc(n.XNOME_DEST || '') + '</td><td>' + esc(n.valor) + '</td><td>' + esc(n.ST_CROSS || '') + '</td><td>' + esc(n.CD_ROMANEIO || '') + '</td></tr>';
      });
      html += '</tbody></table>';
      host.innerHTML = html;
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
      var html = '<table><thead><tr><th>Produto</th><th>Descrição</th><th>Un.</th><th>Total</th><th>Conferida</th><th>Diferença</th></tr></thead><tbody>';
      j.itens.forEach(function (i) {
        html += '<tr><td>' + esc(i.cProd) + '</td><td>' + esc(i.xProd) + '</td><td>' + esc(i.unidade) + '</td><td>' + esc(i.qtdTotal) + '</td>';
        html += '<td><input class="sku-conf form-control" data-cprod="' + esc(i.cProd) + '" value="' + esc(i.qtdConferida) + '"></td>';
        html += '<td>' + esc(i.diferenca) + '</td></tr>';
      });
      html += '</tbody></table>';
      if (!j.bate) html += '<p class="hint">Ainda há diferença. A separação não libera.</p>';
      host.innerHTML = html;
    });
  }

  function carregarRomaneios() {
    var id = cargaId();
    var host = document.getElementById('cargaRomaneios');
    if (!id) { host.innerHTML = ''; return Promise.resolve(); }
    return api('/api/wms/recebimento/crossdock/lotes/' + id + '/romaneios', { headers: authHeaders() }).then(function (j) {
      var rows = j.romaneios || [];
      if (!rows.length) {
        host.innerHTML = '<p class="hint">Nenhum romaneio ainda.</p>';
        return;
      }
      var html = '<table><thead><tr><th></th><th>Romaneio</th><th>Destinatário</th><th>Notas</th><th>Origem</th><th></th></tr></thead><tbody>';
      rows.forEach(function (r) {
        html += '<tr><td><input type="checkbox" class="rom-marca" data-cd="' + esc(r.CD_ROMANEIO) + '"></td>';
        html += '<td>' + esc(r.CD_ROMANEIO) + '</td><td>' + esc(r.NOME_DEST || '') + '</td><td>' + esc(r.notas) + '</td><td>' + esc(r.ORIGEM) + '</td>';
        html += '<td><button type="button" class="btn-filtro btn-filtro-aplicar btn-imprimir-rom" data-cd="' + esc(r.CD_ROMANEIO) + '">Imprimir</button></td></tr>';
      });
      html += '</tbody></table>';
      html += '<div class="filtros-grid"><div><label>Produto na separação</label><input id="sepProd" class="form-control"></div><div><label>Quantidade</label><input id="sepQtd" class="form-control"></div><div><label>Romaneio</label><input id="sepRom" class="form-control"></div></div>';
      html += '<button type="button" id="btnSeparar" class="btn-filtro btn-filtro-aplicar">Lançar na separação</button>';
      host.innerHTML = html;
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
        document.getElementById('cargaXml').value = '';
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

  document.getElementById('cargaRomaneios').addEventListener('click', function (ev) {
    var btn = ev.target.closest('.btn-imprimir-rom');
    if (btn) imprimirRomaneio(btn.getAttribute('data-cd'));
    if (ev.target.id === 'btnSeparar') lancarSeparacao();
  });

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
