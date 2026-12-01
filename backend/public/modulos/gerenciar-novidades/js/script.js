// backend/public/modulos/gerenciar-novidades/js/script.js
// Padrão: Gerenciar Usuários (Filtros / Grid / Dados + Limpar / Filtrar / Novo / Voltar)
(function () {
  let initOk = false;
  let gridTab = null;
  let lastRows = [];

  function apiUrl(path) {
    if (typeof window.corrigirUrl === 'function') return window.corrigirUrl(path);
    return path;
  }

  function authHeaders(extra) {
    const h = Object.assign({ 'Content-Type': 'application/json' }, extra || {});
    const token = localStorage.getItem('token');
    if (token) h.Authorization = 'Bearer ' + token;
    try {
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user && (user.login || user.SGUSUARIO)) {
        h['user-login'] = user.login || user.SGUSUARIO;
      }
    } catch (e) {}
    return h;
  }

  function showMsg(texto, ok) {
    const box = document.getElementById('msgBox');
    if (!box) return;
    box.className = 'msg-box ' + (ok ? 'ok' : 'err');
    box.textContent = texto;
    clearTimeout(showMsg._t);
    showMsg._t = setTimeout(function () {
      box.className = 'msg-box';
      box.textContent = '';
    }, 4500);
  }

  function showLoadingOverlay() {
    const o = document.getElementById('loadingOverlayNovidades');
    if (o) o.style.display = 'flex';
  }

  function hideLoadingOverlay() {
    const o = document.getElementById('loadingOverlayNovidades');
    if (o) o.style.display = 'none';
  }

  function yieldPaint() {
    return new Promise(function (r) {
      requestAnimationFrame(function () {
        requestAnimationFrame(r);
      });
    });
  }

  async function showTab(tabId) {
    const container = document.querySelector('.novidades-admin-container');
    if (!container) return;
    container.querySelectorAll('.tab-content').forEach(function (el) {
      el.classList.remove('active');
    });
    container.querySelectorAll('.tab-btn').forEach(function (el) {
      el.classList.remove('active');
    });
    const content = document.getElementById('tab-' + tabId);
    const btn = container.querySelector('.tab-btn[data-tab="' + tabId + '"]');
    if (content) content.classList.add('active');
    if (btn) btn.classList.add('active');

    if (tabId === 'grid') {
      await new Promise(function (r) {
        requestAnimationFrame(r);
      });
      await ensureGrid();
      if (gridTab) {
        try {
          gridTab.render(lastRows || []);
        } catch (e) {
          console.error('[Novidades] erro ao renderizar grid', e);
        }
      }
    }
  }

  function setGridCount(n) {
    const el = document.getElementById('novidadesGridCountText');
    if (!el) return;
    const q = Number(n) || 0;
    el.textContent = q + ' registro(s) encontrado(s)';
  }

  function mapApiToGrid(list) {
    return (list || []).map(function (n) {
      return {
        ID: n.id,
        DH: n.dh,
        TIPO: n.tipo,
        TITULO: n.titulo,
        CORPO: n.corpo,
        FG_PUBLICADO: n.publicado === 'N' ? 'N' : 'S',
      };
    });
  }

  function fmtDh(v) {
    if (!v) return '';
    try {
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) return String(v);
      return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    } catch (e) {
      return String(v);
    }
  }

  function loadGridEditorScript() {
    return new Promise(function (resolve, reject) {
      if (typeof window.GridEditor !== 'undefined') {
        resolve();
        return;
      }
      var src =
        typeof window.corrigirUrl === 'function'
          ? window.corrigirUrl('/js/grid-editor.js')
          : '/js/grid-editor.js';
      var existing = document.querySelector('script[src*="/js/grid-editor.js"]');
      if (existing) {
        var tries = 0;
        var wait = setInterval(function () {
          tries += 1;
          if (typeof window.GridEditor !== 'undefined') {
            clearInterval(wait);
            resolve();
          } else if (tries > 40) {
            clearInterval(wait);
            reject(new Error('GridEditor timeout'));
          }
        }, 50);
        return;
      }
      var script = document.createElement('script');
      script.src = src + (src.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
      script.onload = function () {
        if (typeof window.GridEditor !== 'undefined') resolve();
        else reject(new Error('GridEditor não inicializou'));
      };
      script.onerror = function () {
        reject(new Error('Falha ao carregar grid-editor.js'));
      };
      document.head.appendChild(script);
    });
  }

  async function ensureGrid() {
    if (gridTab && gridTab.container) return gridTab;
    gridTab = null;
    try {
      await loadGridEditorScript();
    } catch (e) {
      console.error('[Novidades] GridEditor não disponível', e);
      return null;
    }
    if (typeof window.GridEditor === 'undefined') {
      console.error('[Novidades] GridEditor não disponível');
      return null;
    }
    var host = document.getElementById('novidadesGrid');
    if (!host) {
      console.error('[Novidades] #novidadesGrid não encontrado');
      return null;
    }
    gridTab = new window.GridEditor({
      container: host,
      columns: [
        {
          field: 'ID',
          header: 'ID',
          editable: false,
          isId: true,
          width: '70px',
        },
        {
          field: 'DH',
          header: 'Data',
          editable: false,
          width: '140px',
          format: function (val) {
            return fmtDh(val);
          },
        },
        {
          field: 'TIPO',
          header: 'Tipo',
          editable: false,
          width: '110px',
          format: function (val) {
            const t = String(val || '').toUpperCase();
            if (t === 'CORRECAO') return 'Correção';
            if (t === 'INFRA') return 'Infra';
            return 'Novidade';
          },
        },
        { field: 'TITULO', header: 'Título', editable: false },
        {
          field: 'CORPO',
          header: 'Resumo',
          editable: false,
          format: function (val) {
            const s = String(val || '').replace(/\s+/g, ' ').trim();
            return s.length > 80 ? s.slice(0, 80) + '…' : s;
          },
        },
        {
          field: 'FG_PUBLICADO',
          header: 'Pub.',
          editable: true,
          type: 'select',
          width: '100px',
          options: [
            { value: 'S', label: 'Sim' },
            { value: 'N', label: 'Não' },
          ],
          format: function (val) {
            return String(val).toUpperCase() === 'S' ? 'Sim' : 'Não';
          },
        },
      ],
      apiEndpoint: null,
      onBeforeEdit: async function (id) {
        await abrirEditarPorId(id);
        return false;
      },
      onDelete: async function (id) {
        await excluir(id);
      },
      onAfterEdit: async function (id, field, value) {
        if (field !== 'FG_PUBLICADO') return;
        try {
          showLoadingOverlay();
          await yieldPaint();
          const res = await fetch(apiUrl('/api/sistema/novidades/' + encodeURIComponent(id) + '/publicado'), {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify({ publicado: value }),
          });
          const data = await res.json().catch(function () {
            return {};
          });
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          showMsg(value === 'S' ? 'Publicada.' : 'Despublicada.', true);
          await carregarLista(false);
        } catch (e) {
          showMsg(e.message || 'Falha ao alterar publicação.', false);
          await carregarLista(false);
        } finally {
          hideLoadingOverlay();
        }
      },
    });
    return gridTab;
  }

  function abrirNovo() {
    document.getElementById('editId').value = '';
    document.getElementById('campoTipo').value = 'NOVIDADE';
    document.getElementById('campoTitulo').value = '';
    document.getElementById('campoCorpo').value = '';
    document.getElementById('campoPub').value = 'S';
    document.getElementById('formTituloCard').textContent = 'Nova novidade';
    document.getElementById('btnExcluirForm').style.display = 'none';
    showTab('dados');
  }

  async function abrirEditarPorId(id) {
    const item = lastRows.find(function (x) {
      return String(x.ID) === String(id);
    });
    if (!item) {
      showMsg('Registro não encontrado na lista. Filtre novamente.', false);
      return;
    }
    document.getElementById('editId').value = String(item.ID);
    document.getElementById('campoTipo').value = item.TIPO || 'NOVIDADE';
    document.getElementById('campoTitulo').value = item.TITULO || '';
    document.getElementById('campoCorpo').value = item.CORPO || '';
    document.getElementById('campoPub').value = item.FG_PUBLICADO === 'N' ? 'N' : 'S';
    document.getElementById('formTituloCard').textContent = 'Editar #' + item.ID;
    document.getElementById('btnExcluirForm').style.display = '';
    showTab('dados');
  }

  async function carregarLista(irGrid) {
    const tipo = document.getElementById('filtroTipo').value;
    const publicado = document.getElementById('filtroPub').value;
    const q = document.getElementById('filtroQ').value.trim();
    const qs = new URLSearchParams();
    if (tipo) qs.set('tipo', tipo);
    if (publicado) qs.set('publicado', publicado);
    if (q) qs.set('q', q);
    qs.set('limit', '100');

    showLoadingOverlay();
    await yieldPaint();
    try {
      const res = await fetch(apiUrl('/api/sistema/novidades/admin?' + qs.toString()), {
        headers: authHeaders(),
      });
      const data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      lastRows = mapApiToGrid(data.novidades || []);
      setGridCount(lastRows.length);
      await ensureGrid();
      if (gridTab) gridTab.render(lastRows);
      if (irGrid !== false) showTab('grid');
    } catch (e) {
      console.warn('[gerenciar-novidades]', e);
      showMsg(e.message || 'Falha ao carregar.', false);
      lastRows = [];
      setGridCount(0);
      if (gridTab) {
        try {
          gridTab.render([]);
        } catch (e2) {}
      }
    } finally {
      hideLoadingOverlay();
    }
  }

  async function salvar(ev) {
    ev.preventDefault();
    const id = document.getElementById('editId').value.trim();
    const payload = {
      tipo: document.getElementById('campoTipo').value,
      titulo: document.getElementById('campoTitulo').value.trim(),
      corpo: document.getElementById('campoCorpo').value.trim(),
      publicado: document.getElementById('campoPub').value,
    };
    if (!payload.titulo || !payload.corpo) {
      showMsg('Preencha título e texto.', false);
      return;
    }
    showLoadingOverlay();
    await yieldPaint();
    try {
      const url = id
        ? apiUrl('/api/sistema/novidades/' + encodeURIComponent(id))
        : apiUrl('/api/sistema/novidades');
      const res = await fetch(url, {
        method: id ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      showMsg(id ? 'Novidade atualizada.' : 'Novidade criada.', true);
      await carregarLista(true);
    } catch (e) {
      showMsg(e.message || 'Falha ao salvar.', false);
    } finally {
      hideLoadingOverlay();
    }
  }

  async function excluir(id) {
    if (!id) return;
    let ok = false;
    if (typeof window.confirmPadrao === 'function') {
      ok = await window.confirmPadrao('Excluir esta novidade?', {
        title: 'Excluir',
        confirmText: 'Excluir',
        cancelText: 'Cancelar',
        danger: true,
      });
    } else {
      ok = window.confirm('Excluir esta novidade?');
    }
    if (!ok) return;
    showLoadingOverlay();
    await yieldPaint();
    try {
      const res = await fetch(apiUrl('/api/sistema/novidades/' + encodeURIComponent(id)), {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      showMsg('Excluída.', true);
      document.getElementById('editId').value = '';
      await carregarLista(true);
    } catch (e) {
      showMsg(e.message || 'Falha ao excluir.', false);
    } finally {
      hideLoadingOverlay();
    }
  }

  function bind() {
    document.querySelectorAll('.novidades-admin-container .tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        showTab(btn.getAttribute('data-tab'));
      });
    });
    document.getElementById('filtroForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      carregarLista(true);
    });
    document.getElementById('btnLimparFiltros').addEventListener('click', function () {
      document.getElementById('filtroTipo').value = '';
      document.getElementById('filtroPub').value = '';
      document.getElementById('filtroQ').value = '';
    });
    document.getElementById('btnNovoRegistro').addEventListener('click', abrirNovo);
    document.getElementById('btnNovoRegistroGrid').addEventListener('click', abrirNovo);
    document.getElementById('btnVoltarGrid').addEventListener('click', function () {
      showTab('filtros');
    });
    document.getElementById('dadosForm').addEventListener('submit', salvar);
    document.getElementById('btnCancelar').addEventListener('click', function () {
      showTab('grid');
    });
    document.getElementById('btnExcluirForm').addEventListener('click', function () {
      const id = document.getElementById('editId').value.trim();
      excluir(id);
    });
  }

  async function init() {
    if (initOk) return;
    initOk = true;
    bind();
    await carregarLista(true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
