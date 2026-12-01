// backend/public/modulos/gerenciar-novidades/js/script.js
(function () {
  let initOk = false;
  let listaCache = [];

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

  function showTab(tabId) {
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
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  function badgeTipo(tipo) {
    const t = String(tipo || '').toUpperCase();
    if (t === 'CORRECAO') return '<span class="badge-tipo badge-correcao">Correção</span>';
    if (t === 'INFRA') return '<span class="badge-tipo badge-infra">Infra</span>';
    return '<span class="badge-tipo badge-nova">Novidade</span>';
  }

  function badgePub(p) {
    return String(p).toUpperCase() === 'S'
      ? '<span class="badge-tipo badge-pub-s">Sim</span>'
      : '<span class="badge-tipo badge-pub-n">Não</span>';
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

  function abrirEditar(item) {
    if (!item) return;
    document.getElementById('editId').value = String(item.id);
    document.getElementById('campoTipo').value = item.tipo || 'NOVIDADE';
    document.getElementById('campoTitulo').value = item.titulo || '';
    document.getElementById('campoCorpo').value = item.corpo || '';
    document.getElementById('campoPub').value = item.publicado === 'N' ? 'N' : 'S';
    document.getElementById('formTituloCard').textContent = 'Editar #' + item.id;
    document.getElementById('btnExcluirForm').style.display = '';
    showTab('dados');
  }

  function atualizarStats(list) {
    const rows = list || [];
    let pub = 0;
    let draft = 0;
    let cor = 0;
    rows.forEach(function (n) {
      if (String(n.publicado || '').toUpperCase() === 'S') pub += 1;
      else draft += 1;
      if (String(n.tipo || '').toUpperCase() === 'CORRECAO') cor += 1;
    });
    const elT = document.getElementById('statTotal');
    const elP = document.getElementById('statPub');
    const elD = document.getElementById('statDraft');
    const elC = document.getElementById('statCor');
    const elG = document.getElementById('gridCountLabel');
    if (elT) elT.textContent = String(rows.length);
    if (elP) elP.textContent = String(pub);
    if (elD) elD.textContent = String(draft);
    if (elC) elC.textContent = String(cor);
    if (elG) elG.textContent = rows.length + ' registro(s)';
  }

  function renderLista(list) {
    listaCache = list || [];
    atualizarStats(listaCache);
    const tb = document.getElementById('novidadesTbody');
    if (!tb) return;
    if (!listaCache.length) {
      tb.innerHTML = '<tr><td colspan="6" class="empty-msg">Nenhum registro encontrado.</td></tr>';
      return;
    }
    tb.innerHTML = listaCache
      .map(function (n) {
        const pub = String(n.publicado || 'N').toUpperCase() === 'S';
        return (
          '<tr data-id="' +
          esc(n.id) +
          '">' +
          '<td>' +
          esc(fmtDh(n.dh)) +
          '</td>' +
          '<td>' +
          badgeTipo(n.tipo) +
          '</td>' +
          '<td class="titulo-cell">' +
          esc(n.titulo) +
          '</td>' +
          '<td><div class="corpo-preview">' +
          esc(n.corpo) +
          '</div></td>' +
          '<td>' +
          badgePub(n.publicado) +
          '</td>' +
          '<td><div class="row-actions">' +
          '<button type="button" class="btn-filtro btn-filtro-aplicar btn-sm" data-act="edit"><i class="bx bx-edit"></i> Editar</button>' +
          (pub
            ? '<button type="button" class="btn-filtro btn-filtro-limpar btn-sm" data-act="unpub"><i class="bx bx-hide"></i> Despublicar</button>'
            : '<button type="button" class="btn-filtro btn-filtro-novo btn-sm" data-act="pub"><i class="bx bx-check"></i> Publicar</button>') +
          '<button type="button" class="btn-filtro btn-filtro-danger btn-sm" data-act="del"><i class="bx bx-trash"></i> Excluir</button>' +
          '</div></td></tr>'
        );
      })
      .join('');
  }

  async function carregarLista() {
    const tipo = document.getElementById('filtroTipo').value;
    const publicado = document.getElementById('filtroPub').value;
    const q = document.getElementById('filtroQ').value.trim();
    const qs = new URLSearchParams();
    if (tipo) qs.set('tipo', tipo);
    if (publicado) qs.set('publicado', publicado);
    if (q) qs.set('q', q);
    qs.set('limit', '100');

    showLoadingOverlay();
    await new Promise(function (r) {
      requestAnimationFrame(function () {
        requestAnimationFrame(r);
      });
    });
    try {
      const res = await fetch(apiUrl('/api/sistema/novidades/admin?' + qs.toString()), {
        headers: authHeaders(),
      });
      const data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      renderLista(data.novidades || []);
      showTab('grid');
    } catch (e) {
      console.warn('[gerenciar-novidades]', e);
      showMsg(e.message || 'Falha ao carregar.', false);
      renderLista([]);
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
    await new Promise(function (r) {
      requestAnimationFrame(function () {
        requestAnimationFrame(r);
      });
    });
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
      await carregarLista();
    } catch (e) {
      showMsg(e.message || 'Falha ao salvar.', false);
    } finally {
      hideLoadingOverlay();
    }
  }

  async function setPublicado(id, publicado) {
    showLoadingOverlay();
    await new Promise(function (r) {
      requestAnimationFrame(function () {
        requestAnimationFrame(r);
      });
    });
    try {
      const res = await fetch(apiUrl('/api/sistema/novidades/' + encodeURIComponent(id) + '/publicado'), {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ publicado: publicado }),
      });
      const data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      showMsg(publicado === 'S' ? 'Publicada.' : 'Despublicada.', true);
      await carregarLista();
    } catch (e) {
      showMsg(e.message || 'Falha ao alterar publicação.', false);
      hideLoadingOverlay();
    }
  }

  async function excluir(id) {
    if (!id) return;
    if (!window.confirm('Excluir esta novidade? Quem ainda não leu deixará de vê-la.')) return;
    showLoadingOverlay();
    await new Promise(function (r) {
      requestAnimationFrame(function () {
        requestAnimationFrame(r);
      });
    });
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
      await carregarLista();
    } catch (e) {
      showMsg(e.message || 'Falha ao excluir.', false);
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
      carregarLista();
    });
    document.getElementById('btnLimpar').addEventListener('click', function () {
      document.getElementById('filtroTipo').value = '';
      document.getElementById('filtroPub').value = '';
      document.getElementById('filtroQ').value = '';
    });
    document.getElementById('btnNovo').addEventListener('click', abrirNovo);
    document.getElementById('btnNovoGrid').addEventListener('click', abrirNovo);
    document.getElementById('dadosForm').addEventListener('submit', salvar);
    document.getElementById('btnCancelar').addEventListener('click', function () {
      showTab('grid');
    });
    document.getElementById('btnExcluirForm').addEventListener('click', function () {
      const id = document.getElementById('editId').value.trim();
      excluir(id);
    });
    document.getElementById('novidadesTbody').addEventListener('click', function (ev) {
      const btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      const tr = btn.closest('tr[data-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-id');
      const item = listaCache.find(function (x) {
        return String(x.id) === String(id);
      });
      const act = btn.getAttribute('data-act');
      if (act === 'edit') abrirEditar(item);
      else if (act === 'pub') setPublicado(id, 'S');
      else if (act === 'unpub') setPublicado(id, 'N');
      else if (act === 'del') excluir(id);
    });
  }

  async function init() {
    if (initOk) return;
    initOk = true;
    bind();
    await carregarLista();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
