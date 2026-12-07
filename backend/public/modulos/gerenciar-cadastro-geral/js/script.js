// backend/public/modulos/gerenciar-cadastro-geral/js/script.js
// Gerenciar Cadastro Geral - Frontend
// Versão: 1.1 - Com Classes de Frota
// Atlas Cargo
// Data: 2026-04-05
// i18n: helper t() e chaves web.modulos.cadastroGeral
// Tudo dentro do IIFE para evitar "Identifier 't' has already been declared" ao trocar de módulo

(function() {
  console.log('[CadastroGeral] script.js IIFE iniciado');
  const t = (k) => (typeof window.tWeb === 'function' ? window.tWeb(k) : k);

  // Elementos
  const tabs = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');
  const filtroForm = document.getElementById('filtroForm');
  const cadastroForm = document.getElementById('cadastroForm');
  const list = document.getElementById('cadastrosList');
  const message = document.getElementById('message');
  const modal = document.getElementById('confirmModal');
  
  let estadosCarregados = false;
  let cidades = [];
  let gridTab = null;
  let lastCadastros = null;
  let sqlExecutado = false;
  let initExecutado = false;
  let contextoCadastro = { pais: 'BR', tipoDocFisica: 'CPF', tipoDocJuridica: 'CNPJ' };
  /** Último GET /api/cadastros-gerais/:id (para reexibir anexos ao marcar Motorista de novo). */
  let ultimoCadastroCarregado = null;

  /** Abas Classes Frota, Validades e Locais preferidos: M, T, Agente/Parceiro (A) ou Grupo (G). */
  function temAbasFrotaValidadesLocaisNoForm() {
    const chkM = document.getElementById('chkM');
    const chkT = document.getElementById('chkT');
    const chkA = document.getElementById('chkA');
    const chkG = document.getElementById('chkG');
    return !!((chkM && chkM.checked) || (chkT && chkT.checked) || (chkA && chkA.checked) || (chkG && chkG.checked));
  }
  function temTipoCompativelEnvio(cadastroOrFlags) {
    if (!cadastroOrFlags) return false;
    const m = cadastroOrFlags.FGMOTORISTA === true || cadastroOrFlags.FGMOTORISTA === 'S';
    const t = cadastroOrFlags.FGTRANSPORTADOR === true || cadastroOrFlags.FGTRANSPORTADOR === 'S';
    const a = cadastroOrFlags.FGAGENTE === true || cadastroOrFlags.FGAGENTE === 'S';
    const g = cadastroOrFlags.FGGRUPO === true || cadastroOrFlags.FGGRUPO === 'S';
    return m || t || a || g;
  }
  const ABAS_FROTA_VALIDADES_LOCAIS = ['classes', 'validades', 'locais-preferidos'];
  const ABA_ANEXOS_MOTORISTA = 'anexos-motorista';
  const ABA_VEICULOS_MOTORISTA = 'veiculos-motorista';
  /** Aba "Endereços de entrega": Cliente, pessoa jurídica, cadastro já salvo. */
  function atualizarVisibilidadeEnderecosEntrega() {
    const tab = document.getElementById('tabBtnEnderecosEntrega');
    if (!tab) return;
    const tp = document.getElementById('cadastroTipoPessoa')?.value;
    const id = document.getElementById('cadastroId')?.value?.trim();
    const cliente = document.getElementById('chkE')?.checked;
    const mostrar = tp === 'J' && !!id && !!cliente;
    tab.style.display = mostrar ? 'inline-flex' : 'none';
    if (!mostrar) {
      const activeBtn = document.querySelector('.cadastro-geral-container .tab-btn.active');
      const tid = activeBtn && activeBtn.getAttribute('data-tab');
      if (tid === 'enderecos-entrega') {
        showTab('dados').catch(() => {});
      }
    }
  }
  function atualizarVisibilidadeLocaisPreferidos() {
    const mostrarAbas = temAbasFrotaValidadesLocaisNoForm();
    const display = mostrarAbas ? 'inline-flex' : 'none';
    const tabClasses = document.getElementById('tabBtnClassesFrota');
    const tabVal = document.getElementById('tabBtnValidades');
    const tabLocais = document.getElementById('tabBtnLocaisPreferidos');
    const tabAnexos = document.getElementById('tabBtnAnexosMotorista');
    const tabVeiculos = document.getElementById('tabBtnVeiculosMotorista');
    const chkMVis = document.getElementById('chkM');
    if (tabClasses) tabClasses.style.display = display;
    if (tabVal) tabVal.style.display = display;
    if (tabLocais) tabLocais.style.display = display;
    const mostrarMotoristaApp = chkMVis && chkMVis.checked ? 'inline-flex' : 'none';
    if (tabAnexos) tabAnexos.style.display = mostrarMotoristaApp;
    if (tabVeiculos) tabVeiculos.style.display = mostrarMotoristaApp;
    const btnClasses = document.getElementById('btnGerenciarClasses');
    const idSalvo = document.getElementById('cadastroId')?.value?.trim();
    if (btnClasses) btnClasses.style.display = mostrarAbas && idSalvo ? 'inline-flex' : 'none';

    const divDestinoPreferido = document.getElementById('divDestinoPreferido');
    if (divDestinoPreferido) divDestinoPreferido.style.display = 'none';

    if (!mostrarAbas) {
      const activeBtn = document.querySelector('.cadastro-geral-container .tab-btn.active');
      const tid = activeBtn && activeBtn.getAttribute('data-tab');
      if (tid && ABAS_FROTA_VALIDADES_LOCAIS.includes(tid)) {
        showTab('dados').catch(() => {});
      }
    }
    if (!chkMVis || !chkMVis.checked) {
      const activeBtn2 = document.querySelector('.cadastro-geral-container .tab-btn.active');
      const tid2 = activeBtn2 && activeBtn2.getAttribute('data-tab');
      if (tid2 === ABA_ANEXOS_MOTORISTA || tid2 === ABA_VEICULOS_MOTORISTA) {
        showTab('dados').catch(() => {});
      }
    }
    atualizarVisibilidadeEnderecosEntrega();
  }

  /** Bloco rastreado: M, T, Agente ou Grupo (divulgação). Classificação TAC/ETC: só M ou T. */
  function atualizarTextosBlocoRastreado() {
    const chkM = document.getElementById('chkM');
    const chkT = document.getElementById('chkT');
    const chkA = document.getElementById('chkA');
    const chkG = document.getElementById('chkG');
    const mt = !!(chkM && chkM.checked) || !!(chkT && chkT.checked);
    const ag = !!(chkA && chkA.checked) || !!(chkG && chkG.checked);
    const hintIntro = document.getElementById('hintBlocoRastreadoIntro');
    const lb = document.getElementById('labelCadastroRastreado');
    const hint = document.getElementById('hintCadastroRastreado');
    if (hintIntro) {
      hintIntro.innerHTML =
        'Estes campos aparecem quando você marca <strong>Motorista</strong>, <strong>Transportador</strong>, <strong>Agente / Parceiro</strong> e/ou <strong>Grupo de Divulgação</strong>. ' +
        'A <strong>classificação TAC/ETC</strong> (Brasil) só aparece para Motorista e/ou Transportador.';
    }
    if (lb) {
      if (mt) {
        lb.textContent = 'Possui Veículo Rastreado *';
      } else if (ag) {
        lb.textContent = 'Atende cargas com exigência de veículo rastreado *';
      } else {
        lb.textContent = 'Possui Veículo Rastreado *';
      }
    }
    if (hint) {
      if (mt) {
        hint.textContent =
          'Obrigatório para os tipos acima. Para motorista/transportador indica veículo rastreado; também usado nas regras de divulgação.';
      } else if (ag) {
        hint.textContent =
          'Obrigatório para Agente/Parceiro e Grupo de Divulgação: usado nas regras de divulgação quando a carga exige veículo rastreado (Sim = elegível; Não = fora desse filtro).';
      } else {
        hint.textContent = '';
      }
    }
  }

  function atualizarVisibilidadeTipoTransporteBr(opts) {
    const clearWhenHidden = opts && opts.clearWhenHidden;
    const chkM = document.getElementById('chkM');
    const chkT = document.getElementById('chkT');
    const chkA = document.getElementById('chkA');
    const chkG = document.getElementById('chkG');
    const bloco = document.getElementById('divBlocoTipoTransporteBr');
    const divClassif = document.getElementById('divClassificacaoTransporteBr');
    const sel = document.getElementById('cadastroTipoTransporteBr');
    const selRast = document.getElementById('cadastroRastreado');
    const mostrarBloco = !!((chkM && chkM.checked) || (chkT && chkT.checked) || (chkA && chkA.checked) || (chkG && chkG.checked));
    const mostrarClassif = !!((chkM && chkM.checked) || (chkT && chkT.checked));
    if (bloco) bloco.style.display = mostrarBloco ? 'block' : 'none';
    if (divClassif) divClassif.style.display = mostrarClassif ? 'block' : 'none';
    if (selRast) {
      if (mostrarBloco) {
        selRast.setAttribute('required', 'required');
      } else {
        selRast.removeAttribute('required');
        if (clearWhenHidden) selRast.value = '';
      }
    }
    if (!mostrarClassif && sel && clearWhenHidden) sel.value = '';
    if (!mostrarBloco && sel && clearWhenHidden) sel.value = '';
    atualizarTextosBlocoRastreado();
  }

  async function loadContextoCadastro() {
    try {
      const r = await fetch('/api/contexto');
      const d = await r.json();
      contextoCadastro = d;
      if (d && d.timezone && typeof window.syncAtlasTimezoneInstalacao === 'function') {
        window.syncAtlasTimezoneInstalacao(d.timezone);
      }
      updateLabelDocumento();
    } catch (e) {
      console.warn('[Cadastro Geral] Erro ao carregar contexto:', e);
    }
  }
  function updateLabelDocumento() {
    const lb = document.getElementById('labelCadastroCGCCPF');
    if (lb) lb.textContent = (contextoCadastro.tipoDocFisica || 'CPF') + ' / ' + (contextoCadastro.tipoDocJuridica || 'CNPJ') + ' *';
  }

  /**
   * Headers de autenticação para APIs que exigem usuário (SGUSER / user-login).
   * Evita 401 ao salvar cadastro, classes de frota, excluir, etc.
   */
  function getAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const token = localStorage.getItem('token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
    try {
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user && (user.login || user.SGUSUARIO)) headers['user-login'] = user.login || user.SGUSUARIO;
    } catch (e) {}
    return headers;
  }

  // Função para carregar e executar o arquivo init.sql
  async function executarInitSQL() {
    if (sqlExecutado) return;
    sqlExecutado = true;
    
    // Usar função padrão global se disponível
    if (typeof window.executarInitSQLPadrao === 'function') {
      await window.executarInitSQLPadrao('/modulos/gerenciar-cadastro-geral/sql/init.sql', '/api/cadastros-gerais/executar-init-sql', 'cadastro-geral');
      return;
    }
    
    // Fallback: aguardar um pouco e tentar novamente (pode estar carregando)
    await new Promise(resolve => setTimeout(resolve, 500));
    if (typeof window.executarInitSQLPadrao === 'function') {
      await window.executarInitSQLPadrao('/modulos/gerenciar-cadastro-geral/sql/init.sql', '/api/cadastros-gerais/executar-init-sql', 'cadastro-geral');
      return;
    }
    
    // Se ainda não estiver disponível, log de aviso
    console.warn('[Cadastro Geral] executarInitSQLPadrao não disponível. Verifique se init-overlay-helper.js está carregado.');
  }

  // Funções para controlar overlay de carregamento (mesmo estilo do Gerenciar Roteiros)
  function showLoadingOverlay(titulo = 'Carregando Cadastros', texto = 'Por favor, aguarde enquanto carregamos os cadastros...') {
    const overlay = document.getElementById('loadingOverlay');
    const loadingTitle = document.getElementById('loadingTitle');
    const loadingText = document.getElementById('loadingText');
    
    if (overlay && loadingTitle && loadingText) {
      loadingTitle.textContent = titulo;
      loadingText.textContent = texto;
      overlay.style.display = 'flex';
    }
  }

  function hideLoadingOverlay() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
      overlay.style.display = 'none';
    }
  }

  // Função auxiliar para garantir que filtroEstado está preenchido
  async function garantirFiltroEstadoPreenchido() {
    const tabFiltros = document.getElementById('tab-filtros');
    if (!tabFiltros) {
      // Se a aba não existe, aguardar e tentar novamente
      await new Promise(resolve => setTimeout(resolve, 300));
      return;
    }
    
    // Garantir que a aba está visível
    tabFiltros.style.display = 'block';
    tabFiltros.classList.add('active');
    
    // Aguardar renderização múltiplas vezes
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => requestAnimationFrame(resolve));
    await new Promise(resolve => setTimeout(resolve, 300));
    
    // Tentar encontrar o elemento várias vezes
    let filtroEstado = null;
    for (let i = 0; i < 5; i++) {
      filtroEstado = tabFiltros.querySelector('#filtroEstado');
      if (!filtroEstado) {
        filtroEstado = document.getElementById('filtroEstado');
      }
      if (filtroEstado) break;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    
    // Se encontrou e está vazio, preencher
    if (filtroEstado) {
      if (filtroEstado.options.length <= 1) {
        estadosCarregados = false;
        await loadEstados();
        
        // Aguardar e verificar novamente
        await new Promise(resolve => setTimeout(resolve, 400));
        await new Promise(resolve => requestAnimationFrame(resolve));
        
        const check = tabFiltros.querySelector('#filtroEstado') || document.getElementById('filtroEstado');
        if (check && check.options.length <= 1) {
          estadosCarregados = false;
          await loadEstados();
        }
      }
    } else {
      // Se não encontrou o elemento, tentar carregar mesmo assim
      estadosCarregados = false;
      await loadEstados();
    }
  }


  function escPainelVeiculo(t) {
    return String(t == null ? '' : t)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function urlPublicaUploadMotorista(relPath) {
    const p = String(relPath || '').trim();
    if (!p) return '';
    if (/^https?:\/\//i.test(p)) return p;
    const path = p.startsWith('/') ? p : '/' + p;
    return typeof window.corrigirUrl === 'function' ? window.corrigirUrl(path) : path;
  }

  function formatarValidadeCnhUi(val) {
    if (val == null || val === '') return '';
    const s = String(val).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    return s;
  }

  /** Miniaturas / links: CNH e comprovante de endereço (torre). */
  function atualizarAnexosMotoristaTorre(cadastro) {
    const wrap = document.getElementById('divAnexosMotoristaAppTorre');
    if (!wrap) return;
    const idCad = (document.getElementById('cadastroId') && document.getElementById('cadastroId').value)
      ? String(document.getElementById('cadastroId').value).trim() : '';
    const ehM = !!(cadastro && (cadastro.FGMOTORISTA === true || cadastro.FGMOTORISTA === 'S'));
    if (!ehM || !idCad) {
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = 'block';

    const fotoCnh = cadastro.FOTOCNH || cadastro.fotocnh || '';
    const fotoCnhVerso = cadastro.FOTOCNH_VERSO || cadastro.foto_cnh_verso || '';
    const fotoComp = cadastro.FOTO_COMPROVANTE_ENDERECO || cadastro.foto_comprovante_endereco || '';
    const blocoCnh = document.getElementById('torreBlocoFotoCnh');
    const blocoCnhV = document.getElementById('torreBlocoFotoCnhVerso');
    const blocoComp = document.getElementById('torreBlocoComprovante');
    const linkCnh = document.getElementById('torreLinkFotoCnh');
    const linkCnhV = document.getElementById('torreLinkFotoCnhVerso');
    const linkComp = document.getElementById('torreLinkComprovante');
    const imgCnh = document.getElementById('torreImgFotoCnh');
    const imgCnhV = document.getElementById('torreImgFotoCnhVerso');
    const imgComp = document.getElementById('torreImgComprovante');
    const hintSem = document.getElementById('torreHintSemComprovante');
    const resumo = document.getElementById('torreDadosCnhResumo');

    if (blocoCnh) blocoCnh.style.display = 'block';
    if (blocoCnhV) blocoCnhV.style.display = 'block';
    if (blocoComp) blocoComp.style.display = 'block';

    if (resumo) {
      const bits = [];
      const nr = cadastro.NRCNH != null && String(cadastro.NRCNH).trim() ? String(cadastro.NRCNH).trim() : '';
      const cat = cadastro.CATEGORIACNH != null && String(cadastro.CATEGORIACNH).trim() ? String(cadastro.CATEGORIACNH).trim() : '';
      const val = cadastro.VALIDADECNH != null && String(cadastro.VALIDADECNH).trim() ? String(cadastro.VALIDADECNH).trim() : '';
      if (nr) bits.push((t('web.modulos.cadastroGeral.cnhRegistro') || 'Registro') + ': ' + nr);
      if (cat) bits.push((t('web.modulos.cadastroGeral.cnhCategoria') || 'Categoria') + ': ' + cat);
      if (val) bits.push((t('web.modulos.cadastroGeral.cnhValidade') || 'Validade') + ': ' + formatarValidadeCnhUi(val));
      resumo.textContent = bits.join(' · ');
      resumo.style.display = bits.length ? 'block' : 'none';
    }

    function bindThumb(link, img, url) {
      if (!link || !img) return;
      link.style.display = url ? 'inline' : 'none';
      if (url) {
        link.href = url;
        img.src = url;
        img.style.display = '';
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        img.loading = 'lazy';
        img.onclick = function () { window.open(url, '_blank', 'noopener,noreferrer'); };
      } else {
        link.removeAttribute('href');
        img.removeAttribute('src');
        img.style.display = 'none';
        img.onclick = null;
      }
    }

    if (fotoCnh && linkCnh && imgCnh) {
      bindThumb(linkCnh, imgCnh, urlPublicaUploadMotorista(fotoCnh));
    } else if (linkCnh && imgCnh) {
      bindThumb(linkCnh, imgCnh, '');
    }

    if (fotoCnhVerso && linkCnhV && imgCnhV) {
      bindThumb(linkCnhV, imgCnhV, urlPublicaUploadMotorista(fotoCnhVerso));
    } else if (linkCnhV && imgCnhV) {
      bindThumb(linkCnhV, imgCnhV, '');
    }

    if (fotoComp && linkComp && imgComp) {
      bindThumb(linkComp, imgComp, urlPublicaUploadMotorista(fotoComp));
      if (hintSem) hintSem.style.display = 'none';
    } else if (linkComp && imgComp) {
      bindThumb(linkComp, imgComp, '');
      if (hintSem) {
        hintSem.textContent = t('web.modulos.cadastroGeral.semComprovanteCadastrado')
          || 'Não há comprovante de endereço cadastrado (cadastro antigo ou ainda não enviado).';
        hintSem.style.display = 'block';
      }
    }

    ['cnh-frente', 'cnh-verso', 'comprovante-endereco'].forEach(function (tipo) {
      const btnEx = document.querySelector('.btn-torre-anexo-excl[data-anexo-tipo="' + tipo + '"]');
      if (btnEx) {
        const tem =
          (tipo === 'cnh-frente' && !!fotoCnh) ||
          (tipo === 'cnh-verso' && !!fotoCnhVerso) ||
          (tipo === 'comprovante-endereco' && !!fotoComp);
        btnEx.disabled = !tem;
      }
    });
  }

  async function torreExcluirAnexoMotorista(tipo) {
    const msg =
      t('web.modulos.cadastroGeral.anexoConfirmaExcluir') || 'Remover este arquivo do cadastro?';
    const confirmado = await confirmarAcaoPadrao(msg, { danger: true, confirmText: 'OK' });
    if (!confirmado) return;
    const idCad = document.getElementById('cadastroId')?.value?.trim();
    if (!idCad || !tipo) return;
    const base =
      typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
        return u;
      };
    try {
      const r = await fetch(
        base('/api/cadastros-gerais/' + encodeURIComponent(idCad) + '/anexos/' + encodeURIComponent(tipo)),
        { method: 'DELETE', headers: getAuthHeaders() }
      );
      const data = await r.json().catch(function () {
        return {};
      });
      if (!r.ok) {
        showMessage(data.error || t('web.modulos.cadastroGeral.anexoErroExcluir') || 'Erro ao remover.', 'error');
        return;
      }
      showMessage(data.message || t('web.modulos.cadastroGeral.anexoExcluido') || 'Removido.', 'success');
      const r2 = await fetch(base('/api/cadastros-gerais/' + encodeURIComponent(idCad)), { headers: getAuthHeaders() });
      if (r2.ok) atualizarAnexosMotoristaTorre(await r2.json());
    } catch (_e) {
      showMessage(t('web.modulos.cadastroGeral.erroConexao') || 'Erro de conexão.', 'error');
    }
  }

  async function torreUploadAnexoMotorista(tipo, file) {
    const idCad = document.getElementById('cadastroId')?.value?.trim();
    if (!idCad || !tipo || !file) return;
    const base =
      typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
        return u;
      };
    const fd = new FormData();
    fd.append('arquivo', file);
    fd.append('tipo', tipo);
    try {
      const r = await fetch(base('/api/cadastros-gerais/' + encodeURIComponent(idCad) + '/anexos'), {
        method: 'POST',
        headers: getAuthHeaders(),
        body: fd,
      });
      const data = await r.json().catch(function () {
        return {};
      });
      if (!r.ok) {
        showMessage(data.error || t('web.modulos.cadastroGeral.anexoErroUpload') || 'Erro ao enviar.', 'error');
        return;
      }
      showMessage(data.message || t('web.modulos.cadastroGeral.anexoEnviado') || 'Arquivo atualizado.', 'success');
      const r2 = await fetch(base('/api/cadastros-gerais/' + encodeURIComponent(idCad)), { headers: getAuthHeaders() });
      if (r2.ok) atualizarAnexosMotoristaTorre(await r2.json());
    } catch (_e) {
      showMessage(t('web.modulos.cadastroGeral.erroConexao') || 'Erro de conexão.', 'error');
    }
  }

  function limparVeiculosMotoristaAppTorre() {
    const wrap = document.getElementById('divVeiculosMotoristaAppTorre');
    const tbody = document.getElementById('torreTbodyVeiculosMotoristaApp');
    const vazio = document.getElementById('torreVeiculosMotoristaAppVazio');
    if (wrap) wrap.style.display = 'none';
    if (tbody) tbody.innerHTML = '';
    if (vazio) {
      vazio.style.display = 'none';
      vazio.textContent = '';
    }
    const at = document.getElementById('divTorreAtrelarEquipamentoFrota');
    if (at) at.style.display = 'none';
    const sel = document.getElementById('torreSelectEquipFrota');
    if (sel) {
      sel.innerHTML =
        '<option value="">' +
        escPainelVeiculo(t('web.modulos.cadastroGeral.atrelarEquipPlaceholder') || 'Selecione…') +
        '</option>';
    }
    const papelEl = document.getElementById('torrePapelEquipFrota');
    if (papelEl) papelEl.value = '';
    const msgAt = document.getElementById('msgTorreVincularEquipFrota');
    if (msgAt) {
      msgAt.textContent = '';
      msgAt.style.display = 'none';
      msgAt.className = 'message';
    }
  }

  /** CRLV ou foto do veículo por linha (torre): miniatura + Ver + ícones — mesma API de Gerenciar Equipamentos. */
  function torreMvDocCellHtml(idv, tipo, relPath) {
    const has = !!(relPath && String(relPath).trim());
    const u = has ? urlPublicaUploadMotorista(relPath) : '';
    const idvStr = escPainelVeiculo(String(idv));
    const tipoEsc = escPainelVeiculo(String(tipo || '').trim());
    const verLab = t('web.modulos.cadastroGeral.veiculosMvVerArquivo') || 'Ver';
    const sem = t('web.modulos.cadastroGeral.veiculosMvSemArquivo') || 'Sem arquivo.';
    const subst = t('web.modulos.cadastroGeral.anexoSubstituir') || 'Substituir';
    const rem = t('web.modulos.cadastroGeral.anexoExcluir') || 'Remover';
    const statusHtml = has
      ? '<span class="torre-mv-doc-preview">' +
        '<img class="torre-mv-doc-mini" src="' +
        escPainelVeiculo(u) +
        '" alt="" loading="lazy" role="presentation" />' +
        '<a href="' +
        escPainelVeiculo(u) +
        '" class="torre-mv-doc-link" target="_blank" rel="noopener noreferrer">' +
        escPainelVeiculo(verLab) +
        '</a></span>'
      : '<span class="torre-mv-doc-empty" title="' + escPainelVeiculo(sem) + '">—</span>';
    return (
      '<div class="torre-mv-doc-cell">' +
      '<div class="torre-mv-doc-toolbar">' +
      '<div class="torre-mv-doc-status">' +
      statusHtml +
      '</div>' +
      '<div class="torre-mv-doc-btns">' +
      '<input type="file" class="torre-mv-anexo-file" data-idv="' +
      idvStr +
      '" data-tipo="' +
      tipoEsc +
      '" accept="image/jpeg,image/png,image/webp" style="display:none" />' +
      '<button type="button" class="torre-mv-btn torre-mv-btn-sub torre-mv-anexo-subst" data-idv="' +
      idvStr +
      '" data-tipo="' +
      tipoEsc +
      '" title="' +
      escPainelVeiculo(subst) +
      '">' +
      '<i class="bx bx-upload" aria-hidden="true"></i>' +
      '</button>' +
      '<button type="button" class="torre-mv-btn torre-mv-btn-del torre-mv-anexo-del" data-idv="' +
      idvStr +
      '" data-tipo="' +
      tipoEsc +
      '"' +
      (has ? '' : ' disabled') +
      ' title="' +
      escPainelVeiculo(rem) +
      '">' +
      '<i class="bx bx-trash" aria-hidden="true"></i>' +
      '</button>' +
      '</div></div></div>'
    );
  }

  async function carregarComboEquipamentosFrotaTorre() {
    const sel = document.getElementById('torreSelectEquipFrota');
    if (!sel) return;
    const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) { return u; };
    const cur = sel.value;
    try {
      const r = await fetch(base('/api/cadastros-gerais/equipamentos-frota-combo'), { headers: getAuthHeaders() });
      if (!r.ok) return;
      const rows = await r.json();
      sel.innerHTML =
        '<option value="">' +
        escPainelVeiculo(t('web.modulos.cadastroGeral.atrelarEquipPlaceholder') || 'Selecione…') +
        '</option>';
      (rows || []).forEach(function (eq) {
        const id = eq.IDEQUIPAMENTO != null ? eq.IDEQUIPAMENTO : eq.idequipamento;
        const ref = eq.REFEQUIPAMENTO != null ? String(eq.REFEQUIPAMENTO) : String(eq.refequipamento || '');
        const ds = eq.DSEQUIPAMENTO != null ? String(eq.DSEQUIPAMENTO) : String(eq.dsequipamento || '');
        const lab = String(id) + ' — ' + ref.trim() + (ds ? ' (' + ds.trim().slice(0, 48) + ')' : '');
        const o = document.createElement('option');
        o.value = String(id);
        o.textContent = lab;
        sel.appendChild(o);
      });
      if (cur && Array.from(sel.options).some(function (op) { return op.value === cur; })) sel.value = cur;
    } catch (_e) {}
  }

  async function atualizarPainelAtrelarEquipamentoTorre() {
    const at = document.getElementById('divTorreAtrelarEquipamentoFrota');
    if (!at) return;
    at.style.display = 'block';
    await carregarComboEquipamentosFrotaTorre();
  }

  async function carregarVeiculosMotoristaAppTorre(cadastroId) {
    const wrap = document.getElementById('divVeiculosMotoristaAppTorre');
    const tbody = document.getElementById('torreTbodyVeiculosMotoristaApp');
    const vazio = document.getElementById('torreVeiculosMotoristaAppVazio');
    if (!wrap || !tbody) return;
    const idCad = cadastroId != null && String(cadastroId).trim() !== '' ? String(cadastroId).trim() : '';
    const chkM = document.getElementById('chkM');
    const ehM = !!(chkM && chkM.checked);
    if (!ehM || !idCad) {
      limparVeiculosMotoristaAppTorre();
      return;
    }
    const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) { return u; };
    let mostrarAtrelar = false;
    try {
      const r = await fetch(base('/api/cadastros-gerais/' + encodeURIComponent(idCad) + '/motorista-veiculos'), { headers: getAuthHeaders() });
      if (r.status === 404) {
        limparVeiculosMotoristaAppTorre();
        return;
      }
      wrap.style.display = 'block';
      mostrarAtrelar = true;
      if (!r.ok) {
        tbody.innerHTML = '';
        if (vazio) {
          vazio.textContent = t('web.modulos.cadastroGeral.veiculosAppErroCarregar') || 'Não foi possível carregar os veículos.';
          vazio.style.display = 'block';
        }
      } else {
        const rows = await r.json();
        if (!Array.isArray(rows) || rows.length === 0) {
          tbody.innerHTML = '';
          if (vazio) {
            vazio.textContent = t('web.modulos.cadastroGeral.veiculosAppNenhum') || 'Nenhum veículo ativo neste cadastro.';
            vazio.style.display = 'block';
          }
        } else {
          if (vazio) vazio.style.display = 'none';

          function statusLabel(s) {
            const x = String(s == null ? 'P' : s).trim().toUpperCase();
            if (x === 'A') return t('web.modulos.cadastroGeral.veiculoStatusAprovado') || 'Aprovado';
            if (x === 'R') return t('web.modulos.cadastroGeral.veiculoStatusRejeitado') || 'Rejeitado';
            return t('web.modulos.cadastroGeral.veiculoStatusPendente') || 'Pendente';
          }

          tbody.innerHTML = rows
        .map(function (row) {
          const pl = row.PLACA || row.placa || '';
          const papel = row.PAPEL_CONJUNTO || row.papel_conjunto || '—';
          const cl =
            row.ds_classe_frota ||
            row.DSCLASSEFROTA ||
            row.dsclassefrota ||
            (row.CDCLASSEFROTA != null ? String(row.CDCLASSEFROTA) : row.cdclassefrota != null ? String(row.cdclassefrota) : '') ||
            '—';
          const st = row.STATUSAPROVACAO || row.statusaprovacao || 'P';
          const renavam = row.RENAVAM != null && String(row.RENAVAM).trim() !== '' ? String(row.RENAVAM).trim() : (row.renavam != null ? String(row.renavam).trim() : '') || '—';
          const fotoCrlv = row.FOTOCRLV || row.fotocrlv || '';
          const fotoVeiculo = row.FOTOVEICULO || row.fotoveiculo || '';
          const idv = row.IDVEICULOMOTORISTA != null ? row.IDVEICULOMOTORISTA : row.idveiculomotorista;
          const crlvCell = torreMvDocCellHtml(idv, 'crlv', fotoCrlv);
          const fotoVeiculoCell = torreMvDocCellHtml(idv, 'foto-veiculo', fotoVeiculo);
          const cdeq = row.CDEQUIPAMENTO != null ? String(row.CDEQUIPAMENTO) : row.cdequipamento != null ? String(row.cdequipamento) : '';
          const eqCell = cdeq ? escPainelVeiculo(cdeq) : '—';
          const titDes =
            t('web.modulos.cadastroGeral.veiculosConfirmInativar') ||
            'Remove esta placa da lista deste motorista.';
          const labDes =
            t('web.modulos.cadastroGeral.veiculosBtnDesvincularUi') || 'Desvincular';
          const titFrota = t('web.modulos.cadastroGeral.veiculosBtnFrotaTitle') || 'Gerenciar Equipamentos';
          const btnEq =
            cdeq && typeof window.loadModuleContent === 'function'
              ? '<button type="button" class="btn btn-sm btn-outline-secondary btn-torre-mv-acao btn-torre-mv-acao-icon btn-abrir-equip-mv" data-ideq="' +
                escPainelVeiculo(String(cdeq)) +
                '" title="' +
                escPainelVeiculo(titFrota) +
                '" aria-label="' +
                escPainelVeiculo(titFrota) +
                '"><i class="bx bx-car" aria-hidden="true"></i></button>'
              : '';
          const btnIn =
            '<button type="button" class="btn btn-sm btn-outline-danger btn-torre-mv-acao btn-torre-mv-acao-icon btn-inativar-mv-vinculo" data-idv="' +
            escPainelVeiculo(String(idv)) +
            '" title="' +
            escPainelVeiculo(titDes) +
            '" aria-label="' +
            escPainelVeiculo(labDes) +
            '"><i class="bx bx-unlink" aria-hidden="true"></i></button>';
          return (
            '<tr>' +
            '<td class="torre-mv-col-placa"><strong>' +
            escPainelVeiculo(pl) +
            '</strong></td>' +
            '<td class="torre-mv-col-papel">' +
            escPainelVeiculo(papel) +
            '</td>' +
            '<td class="torre-mv-col-classe">' +
            escPainelVeiculo(cl) +
            '</td>' +
            '<td>' +
            escPainelVeiculo(statusLabel(st)) +
            '</td>' +
            '<td class="torre-mv-col-ren">' +
            escPainelVeiculo(renavam) +
            '</td>' +
            '<td class="torre-mv-doc-td">' +
            crlvCell +
            '</td>' +
            '<td class="torre-mv-doc-td">' +
            fotoVeiculoCell +
            '</td>' +
            '<td class="torre-mv-col-eq">' +
            eqCell +
            '</td>' +
            '<td class="torre-mv-acoes-td"><div class="torre-mv-acoes-wrap">' +
            btnEq +
            btnIn +
            '</div></td>' +
            '</tr>'
          );
        })
            .join('');
        }
      }
      if (mostrarAtrelar) {
        await atualizarPainelAtrelarEquipamentoTorre();
      }
    } catch (_e) {
      limparVeiculosMotoristaAppTorre();
    }
  }

  document.addEventListener('cadastro-geral-motorista-veiculos-updated', function () {
    const cid = document.getElementById('cadastroId') && document.getElementById('cadastroId').value
      ? String(document.getElementById('cadastroId').value).trim() : '';
    if (cid && document.getElementById('chkM') && document.getElementById('chkM').checked) {
      carregarVeiculosMotoristaAppTorre(cid).catch(function () {});
    }
  });

  async function carregarPainelVeiculosMotoristaApp() {
    const host = document.getElementById('painelVeiculosMotoristaApp');
    if (!host) return;
    const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) { return u; };
    try {
      const r = await fetch(base('/api/cadastros-gerais/motorista-veiculos-pendentes'), { headers: getAuthHeaders() });
      if (!r.ok) {
        host.style.display = 'none';
        return;
      }
      const rows = await r.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        host.style.display = 'none';
        return;
      }
      host.style.display = 'block';
      host.innerHTML =
        '<h3 style="margin:0 0 12px 0;font-size:1rem;"><i class="bx bx-car"></i> Veículos pendentes (app motorista)</h3>' +
        '<p class="hint" style="margin:0 0 10px 0;">Cadastrados pelo app; aprove ou rejeite antes de usar na operação.</p>' +
        '<div style="overflow-x:auto;"><table class="table" style="width:100%;font-size:13px;">' +
        '<thead><tr><th>Motorista</th><th>Placa</th><th>Papel</th><th>Classe</th><th>Ações</th></tr></thead><tbody>' +
        rows
          .map(function (row) {
            var id = row.IDVEICULOMOTORISTA != null ? row.IDVEICULOMOTORISTA : row.idveiculomotorista;
            var nome = row.motorista_nome || row.MOTORISTA_NOME || '';
            var pl = row.PLACA || row.placa || '';
            var papel = row.PAPEL_CONJUNTO || row.papel_conjunto || '—';
            var cl =
              row.ds_classe_frota ||
              row.DSCLASSEFROTA ||
              row.dsclassefrota ||
              (row.CDCLASSEFROTA != null ? String(row.CDCLASSEFROTA) : row.cdclassefrota != null ? String(row.cdclassefrota) : '') ||
              '—';
            return (
              '<tr>' +
              '<td>' + escPainelVeiculo(nome) + '</td>' +
              '<td><strong>' + escPainelVeiculo(pl) + '</strong></td>' +
              '<td>' + escPainelVeiculo(papel) + '</td>' +
              '<td>' + escPainelVeiculo(cl) + '</td>' +
              '<td>' +
              '<button type="button" class="btn btn-sm btn-success btn-apv-veic" data-id="' +
              escPainelVeiculo(String(id)) +
              '">Aprovar</button> ' +
              '<button type="button" class="btn btn-sm btn-danger btn-rej-veic" data-id="' +
              escPainelVeiculo(String(id)) +
              '">Rejeitar</button>' +
              '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table></div>';

      host.querySelectorAll('.btn-apv-veic').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var idv = btn.getAttribute('data-id');
          try {
            var r2 = await fetch(base('/api/cadastros-gerais/motorista-veiculos/' + encodeURIComponent(idv) + '/aprovar'), {
              method: 'POST',
              headers: Object.assign({}, getAuthHeaders(), { 'Content-Type': 'application/json' }),
              body: '{}',
            });
            if (r2.ok) {
              var dataApv = {};
              try {
                dataApv = await r2.json();
              } catch (_j) {}
              if (typeof showMessage === 'function') {
                showMessage(dataApv.message || 'Veículo aprovado.', 'success');
              }
              document.dispatchEvent(new CustomEvent('motoristas-pendentes-contador-atualizado'));
              document.dispatchEvent(new CustomEvent('cadastro-geral-motorista-veiculos-updated'));
              await carregarPainelVeiculosMotoristaApp();
            } else {
              var errApv = {};
              try {
                errApv = await r2.json();
              } catch (_j2) {}
              if (typeof showMessage === 'function') {
                showMessage(errApv.error || 'Erro ao aprovar veículo.', 'error');
              }
            }
          } catch (e) {
            if (typeof showMessage === 'function') showMessage('Erro ao aprovar veículo.', 'error');
          }
        });
      });
      host.querySelectorAll('.btn-rej-veic').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var idv = btn.getAttribute('data-id');
          var motivoRaw =
            typeof window.promptPadrao === 'function'
              ? await window.promptPadrao('Motivo da rejeição (opcional):', {
                  title: 'Rejeitar veículo',
                  confirmText: 'Rejeitar',
                  cancelText: 'Cancelar',
                })
              : window.prompt('Motivo da rejeição (opcional):');
          if (motivoRaw == null) return;
          var motivo = motivoRaw || '';
          try {
            var r2 = await fetch(base('/api/cadastros-gerais/motorista-veiculos/' + encodeURIComponent(idv) + '/rejeitar'), {
              method: 'POST',
              headers: Object.assign({}, getAuthHeaders(), { 'Content-Type': 'application/json' }),
              body: JSON.stringify({ motivo: motivo }),
            });
            if (r2.ok) {
              if (typeof showMessage === 'function') showMessage('Veículo rejeitado.', 'success');
              document.dispatchEvent(new CustomEvent('motoristas-pendentes-contador-atualizado'));
              document.dispatchEvent(new CustomEvent('cadastro-geral-motorista-veiculos-updated'));
              await carregarPainelVeiculosMotoristaApp();
            } else if (typeof showMessage === 'function') showMessage('Erro ao rejeitar veículo.', 'error');
          } catch (e) {
            if (typeof showMessage === 'function') showMessage('Erro ao rejeitar veículo.', 'error');
          }
        });
      });
    } catch (e) {
      host.style.display = 'none';
    }
  }

  // Função de inicialização
  async function init() {
    // Se já foi executado, não executar novamente
    if (initExecutado) {
      return;
    }
    
    // Marcar como executando IMEDIATAMENTE para evitar execuções simultâneas
    initExecutado = true;
    
    // Aguardar um pouco para garantir que o DOM está totalmente renderizado
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // Carregar países da tabela PAIS para os combos
    loadPaises().catch(err => console.warn('[Cadastro Geral] Erro ao carregar países:', err));
    
    // Mostrar aba de filtros primeiro
    await showTab('filtros');

    carregarPainelVeiculosMotoristaApp().catch(function () {});

    const wrapVeicTorre = document.getElementById('divVeiculosMotoristaAppTorre');
    if (wrapVeicTorre && !wrapVeicTorre.dataset.clickVeicMvBound) {
      wrapVeicTorre.dataset.clickVeicMvBound = '1';
      wrapVeicTorre.addEventListener('click', async function (ev) {
        const mini =
          ev.target &&
          ev.target.classList &&
          ev.target.classList.contains('torre-mv-doc-mini') &&
          ev.target.src
            ? ev.target
            : ev.target.closest && ev.target.closest('.torre-mv-doc-mini');
        if (mini && mini.src) {
          ev.preventDefault();
          window.open(mini.src, '_blank', 'noopener,noreferrer');
          return;
        }
        const sub = ev.target.closest && ev.target.closest('.torre-mv-anexo-subst');
        if (sub) {
          const ac = sub.closest('.torre-mv-doc-btns') || sub.parentElement;
          const inp = ac && ac.querySelector('input.torre-mv-anexo-file');
          if (inp) inp.click();
          return;
        }
        const del = ev.target.closest && ev.target.closest('.torre-mv-anexo-del');
        if (del) {
          if (del.disabled) return;
          const idv = del.getAttribute('data-idv');
          const tipo = del.getAttribute('data-tipo');
          if (!idv || !tipo) return;
          const msgConf =
            t('web.modulos.cadastroGeral.veiculosMvConfirmaExcluir') ||
            t('web.modulos.cadastroGeral.anexoConfirmaExcluir') ||
            'Remover este documento do vínculo?';
          const confirmado = await confirmarAcaoPadrao(msgConf, { danger: true, confirmText: 'OK' });
          if (!confirmado) return;
          try {
            const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
              return u;
            };
            const r = await fetch(
              base(
                '/api/cadastros-gerais/motorista-veiculos/' +
                  encodeURIComponent(idv) +
                  '/anexos/' +
                  encodeURIComponent(tipo)
              ),
              { method: 'DELETE', headers: getAuthHeaders() }
            );
            const data = await r.json().catch(function () {
              return {};
            });
            if (r.ok) {
              if (typeof showMessage === 'function') {
                showMessage(data.message || t('web.modulos.cadastroGeral.anexoExcluido') || 'Removido.', 'success');
              }
              document.dispatchEvent(new CustomEvent('cadastro-geral-motorista-veiculos-updated'));
              const cid =
                document.getElementById('cadastroId') && document.getElementById('cadastroId').value
                  ? String(document.getElementById('cadastroId').value).trim()
                  : '';
              if (cid) await carregarVeiculosMotoristaAppTorre(cid);
            } else if (typeof showMessage === 'function') {
              showMessage(data.error || t('web.modulos.cadastroGeral.anexoErroExcluir') || 'Erro ao remover.', 'error');
            }
          } catch (_eDel) {
            if (typeof showMessage === 'function') {
              showMessage(t('web.modulos.cadastroGeral.erroConexao') || 'Erro de conexão.', 'error');
            }
          }
          return;
        }
        const bEq = ev.target.closest('.btn-abrir-equip-mv');
        if (bEq && typeof window.loadModuleContent === 'function') {
          const ide = bEq.getAttribute('data-ideq');
          if (ide) window.loadModuleContent('gerenciar-equipamentos', { equipamentoIdFiltro: ide });
          return;
        }
        const bIn = ev.target.closest('.btn-inativar-mv-vinculo');
        if (bIn) {
          const idv = bIn.getAttribute('data-idv');
          if (!idv) return;
          const msgConf =
            t('web.modulos.cadastroGeral.veiculosConfirmInativar') ||
            'Remover esta placa da lista deste motorista? O equipamento em Gerenciar Equipamentos continua ativo; outro motorista pode cadastrar a mesma placa e reutilizar o mesmo registro.';
          const confirmado = await confirmarAcaoPadrao(msgConf, { danger: true, confirmText: 'OK' });
          if (!confirmado) return;
          try {
            const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
              return u;
            };
            const r = await fetch(base('/api/cadastros-gerais/motorista-veiculos/' + encodeURIComponent(idv) + '/inativar-vinculo'), {
              method: 'POST',
              headers: Object.assign({}, getAuthHeaders(), { 'Content-Type': 'application/json' }),
              body: '{}',
            });
            const data = await r.json().catch(function () {
              return {};
            });
            if (r.ok) {
              if (typeof showMessage === 'function') showMessage(data.message || 'Vínculo inativado.', 'success');
              document.dispatchEvent(new CustomEvent('cadastro-geral-motorista-veiculos-updated'));
              const cid = document.getElementById('cadastroId') && document.getElementById('cadastroId').value
                ? String(document.getElementById('cadastroId').value).trim()
                : '';
              if (cid) await carregarVeiculosMotoristaAppTorre(cid);
            } else if (typeof showMessage === 'function') {
              showMessage(data.error || 'Erro ao inativar.', 'error');
            }
          } catch (_e2) {
            if (typeof showMessage === 'function') showMessage('Erro de conexão.', 'error');
          }
        }
      });
      wrapVeicTorre.addEventListener('change', async function (ev) {
        const inp = ev.target;
        if (!inp || !inp.classList || !inp.classList.contains('torre-mv-anexo-file')) return;
        const f = inp.files && inp.files[0];
        inp.value = '';
        if (!f) return;
        const idv = inp.getAttribute('data-idv');
        const tipo = inp.getAttribute('data-tipo');
        if (!idv || !tipo) return;
        const fd = new FormData();
        fd.append('arquivo', f);
        fd.append('tipo', tipo);
        try {
          const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
            return u;
          };
          const r = await fetch(base('/api/cadastros-gerais/motorista-veiculos/' + encodeURIComponent(idv) + '/anexos'), {
            method: 'POST',
            headers: getAuthHeaders(),
            body: fd,
          });
          const data = await r.json().catch(function () {
            return {};
          });
          if (r.ok) {
            if (typeof showMessage === 'function') {
              showMessage(data.message || t('web.modulos.cadastroGeral.anexoEnviado') || 'Enviado.', 'success');
            }
            document.dispatchEvent(new CustomEvent('cadastro-geral-motorista-veiculos-updated'));
            const cid =
              document.getElementById('cadastroId') && document.getElementById('cadastroId').value
                ? String(document.getElementById('cadastroId').value).trim()
                : '';
            if (cid) await carregarVeiculosMotoristaAppTorre(cid);
          } else if (typeof showMessage === 'function') {
            showMessage(data.error || t('web.modulos.cadastroGeral.anexoErroUpload') || 'Erro ao enviar.', 'error');
          }
        } catch (_eUp) {
          if (typeof showMessage === 'function') {
            showMessage(t('web.modulos.cadastroGeral.erroConexao') || 'Erro de conexão.', 'error');
          }
        }
      });
    }

    const btnAtrelarEquip = document.getElementById('btnTorreVincularEquipFrota');
    if (btnAtrelarEquip && !btnAtrelarEquip.dataset.boundAtrelar) {
      btnAtrelarEquip.dataset.boundAtrelar = '1';
      btnAtrelarEquip.addEventListener('click', async function () {
        const cid =
          document.getElementById('cadastroId') && document.getElementById('cadastroId').value
            ? String(document.getElementById('cadastroId').value).trim()
            : '';
        const sel = document.getElementById('torreSelectEquipFrota');
        const ideq = sel && sel.value ? String(sel.value).trim() : '';
        const papel = document.getElementById('torrePapelEquipFrota') ? String(document.getElementById('torrePapelEquipFrota').value || '').trim() : '';
        const msg = document.getElementById('msgTorreVincularEquipFrota');
        const showLocal = function (text, ok) {
          if (!msg) return;
          msg.textContent = text;
          msg.className = 'message' + (ok ? ' success' : ' error');
          msg.style.display = 'block';
        };
        if (!cid) {
          showLocal(t('web.modulos.cadastroGeral.atrelarEquipErroSemId') || 'Salve o cadastro (código) antes de atrelar.', false);
          return;
        }
        if (!ideq) {
          showLocal(t('web.modulos.cadastroGeral.atrelarEquipErroSemEquip') || 'Selecione um equipamento.', false);
          return;
        }
        try {
          const base = typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
            return u;
          };
          const r = await fetch(
            base('/api/cadastros-gerais/' + encodeURIComponent(cid) + '/motorista-veiculos/vincular-equipamento'),
            {
              method: 'POST',
              headers: Object.assign({}, getAuthHeaders(), { 'Content-Type': 'application/json' }),
              body: JSON.stringify({ idequipamento: Number(ideq), papel: papel || undefined }),
            }
          );
          const data = await r.json().catch(function () {
            return {};
          });
          if (r.ok) {
            showLocal(data.message || t('web.modulos.cadastroGeral.atrelarEquipSucesso') || 'Atrelado.', true);
            if (typeof showMessage === 'function') {
              showMessage(data.message || t('web.modulos.cadastroGeral.atrelarEquipSucesso') || 'Equipamento atrelado.', 'success');
            }
            document.dispatchEvent(new CustomEvent('cadastro-geral-motorista-veiculos-updated'));
            await carregarVeiculosMotoristaAppTorre(cid);
          } else {
            showLocal(data.error || t('web.modulos.cadastroGeral.atrelarEquipErro') || 'Não foi possível atrelar.', false);
            if (typeof showMessage === 'function') {
              showMessage(data.error || t('web.modulos.cadastroGeral.atrelarEquipErro') || 'Erro ao atrelar.', 'error');
            }
          }
        } catch (_e3) {
          showLocal(t('web.modulos.cadastroGeral.erroConexao') || 'Erro de conexão.', false);
        }
      });
    }

    atualizarVisibilidadeTipoTransporteBr();

    // Executar init.sql em background (não bloqueia)
    executarInitSQL().catch(err => {
      console.error('[Cadastro Geral] Erro ao executar init.sql:', err.message || err);
    });
  }

  // Inicialização - tentar imediatamente e também no DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    // DOM já está pronto, executar imediatamente
    init();
  }

  // Função para mudar abas (escopo no container do módulo para não misturar Grid/Dados)
  async function showTab(tabId) {
    if (ABAS_FROTA_VALIDADES_LOCAIS.includes(tabId) && !temAbasFrotaValidadesLocaisNoForm()) {
      if (typeof window.showToast === 'function') {
        window.showToast('Classes Frota, Validades e Locais preferidos ficam disponíveis quando o cadastro for Motorista, Transportador, Agente/Parceiro ou Grupo de Divulgação.', 'info');
      } else {
        showMessage('Classes Frota, Validades e Locais preferidos ficam disponíveis quando o cadastro for Motorista, Transportador, Agente/Parceiro ou Grupo de Divulgação.', 'info');
      }
      tabId = 'dados';
    }
    const tabContent = document.getElementById(`tab-${tabId}`);
    const tabBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
    if (!tabContent || !tabBtn) return;
    // Fechar modal de confirmação ao trocar de aba para não mostrar mensagem de outra aba (ex.: "excluir local" na aba Validades)
    const confirmModal = document.getElementById('confirmModal');
    if (confirmModal) confirmModal.style.display = 'none';
    const container = tabContent.closest('[class*="-container"]') || tabContent.parentElement;
    if (container) {
      container.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
      container.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
        content.style.display = 'none';
      });
    }
    tabBtn.classList.add('active');
    tabContent.classList.add('active');
    tabContent.style.display = 'block';
    
    // Aguardar um frame para garantir que a mudança foi renderizada
    await new Promise(resolve => requestAnimationFrame(resolve));
    
    // Se for a aba de grid, inicializar o GridEditor
    if (tabId === 'grid') {
      try {
        if (typeof window.GridEditor === 'undefined') {
          try { await loadScript('/js/grid-editor.js'); } catch (e) { console.warn('[Cadastros] falha ao carregar GridEditor:', e); }
        }

        if (typeof window.GridEditor !== 'undefined') {
          if (!gridTab) inicializarGridTab();
          if (gridTab && lastCadastros && lastCadastros.length > 0) {
            const cadastrosComCidade = lastCadastros.map(c => {
              const estado = c.CIDADE_ESTADO || '';
              const cidade = c.CIDADE_NOME || '';
              const cidadeFormatada = `${estado} - ${cidade}`.trim();
              const tipoECadastro = `${(c.RZSOCIAL || '').trim()} — ${(c.FGTIPOCADASTRO_NOME || '').trim()}`.replace(/^ — | — $/g, '').trim() || '-';
              const isMotorista = c.FGMOTORISTA === true || c.FGMOTORISTA === 'S';
              const stAp = String(c.STATUSAPROVACAO || (isMotorista ? 'P' : '')).toUpperCase();
              const lblAp = { P: 'Pendente', A: 'Aprovado', R: 'Rejeitado' };
              const fromApp = String(c.SGUSER || '').toUpperCase() === 'APP_MOTORISTA';
              let statusAprovacaoGrid = '—';
              if (isMotorista) {
                statusAprovacaoGrid = (lblAp[stAp] || stAp || 'Pendente') + (fromApp ? ' · app' : '');
              }
              return {
                ...c,
                CIDADE: cidadeFormatada === '-' ? 'Não informado' : cidadeFormatada,
                TIPO_E_CADASTRO: c.TIPO_E_CADASTRO || tipoECadastro,
                STATUSAPROVACAO_GRID: c.STATUSAPROVACAO_GRID != null ? c.STATUSAPROVACAO_GRID : statusAprovacaoGrid
              };
            });
            // Garantir TIPO_E_CADASTRO em todos os itens (quando CIDADE já vinha preenchido)
            cadastrosComCidade.forEach(c => {
              if (c.TIPO_E_CADASTRO) return;
              c.TIPO_E_CADASTRO = `${(c.RZSOCIAL || '').trim()} — ${(c.FGTIPOCADASTRO_NOME || '').trim()}`.replace(/^ — | — $/g, '').trim() || '-';
            });
            try {
              gridTab.render(cadastrosComCidade);
            } catch (e) {
              console.error('[Cadastros] erro ao renderizar grid na aba:', e);
            }
          }
          // NÃO aplicar filtros automaticamente - usuário deve aplicar manualmente
        }
      } catch (gridErr) {
        console.warn('[Cadastros] Erro ao processar grid:', gridErr);
        // Continuar mesmo se houver erro - não bloquear mudança de aba
      }
    }
    
    // Se for a aba de filtros, garantir que o filtroEstado está carregado
    if (tabId === 'filtros') {
      // Aguardar para garantir que a aba está visível (display: block)
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Usar requestAnimationFrame para garantir que o navegador renderizou a aba
      await new Promise(resolve => requestAnimationFrame(resolve));
      
      const filtroEstado = document.getElementById('filtroEstado');
      const cadastroEstado = document.getElementById('cadastroEstado');
      
      // Verificar se os campos estão vazios (apenas com a opção padrão)
      const precisaRecarregar = 
        (!filtroEstado || filtroEstado.options.length <= 1) ||
        (!cadastroEstado || cadastroEstado.options.length <= 1);
      
      if (precisaRecarregar) {
        await loadEstados();
        
        // Aguardar múltiplos frames para garantir renderização completa
        await new Promise(resolve => requestAnimationFrame(resolve));
        await new Promise(resolve => requestAnimationFrame(resolve));
        await new Promise(resolve => setTimeout(resolve, 200));
        
        // Verificar novamente se os campos ainda estão vazios
        const filtroEstadoCheck = document.getElementById('filtroEstado');
        const cadastroEstadoCheck = document.getElementById('cadastroEstado');
        
        const aindaPrecisaRecarregar = 
          (!filtroEstadoCheck || filtroEstadoCheck.options.length <= 1) ||
          (!cadastroEstadoCheck || cadastroEstadoCheck.options.length <= 1);
        
        if (aindaPrecisaRecarregar) {
          await loadEstados();
          await new Promise(resolve => setTimeout(resolve, 200));
        }
        
        // Forçar reflow múltiplas vezes para garantir renderização
        const elementos = [filtroEstado, cadastroEstado].filter(Boolean);
        elementos.forEach(el => {
          void el.offsetHeight;
          void el.offsetWidth;
        });
      }
      
      // Carregar transportadores para o filtro
      const filtroTransportador = document.getElementById('filtroTransportador');
      if (filtroTransportador && filtroTransportador.options.length <= 1) {
        await loadTransportadores();
      }
    }
    
    // Se for a aba de dados, carregar contexto (label doc por país) e aplicar máscara
    if (tabId === 'dados') {
      loadContextoCadastro();
      setTimeout(() => {
        aplicarMascaraCPFCNPJ();
      }, 100);
      // Listener do País (uma vez): atualizar label documento, DDI, estado/cidade
      const paisEl = document.getElementById('cadastroPais');
      if (paisEl && !paisEl.hasAttribute('data-pais-listener')) {
        paisEl.setAttribute('data-pais-listener', '1');
        paisEl.addEventListener('change', async function() {
          const v = (this.value || '').trim();
          let sigla = (v && !/^\d+$/.test(v)) ? v : (listaPaisesCache.find(p => String(p.CDPAIS) === v)?.SGPAIS || v);
          if (sigla && sigla.length > 2) {
            const u = sigla.toUpperCase();
            if (u === 'PARAGUAI') sigla = 'PY'; else if (u === 'BRASIL') sigla = 'BR'; else if (u === 'ARGENTINA') sigla = 'AR'; else if (u === 'URUGUAI') sigla = 'UY';
          }
          if (v) {
            contextoCadastro.pais = (sigla && sigla.length === 2) ? sigla.toUpperCase() : sigla;
            const tipos = { BR: { tipoDocFisica: 'CPF', tipoDocJuridica: 'CNPJ' }, PY: { tipoDocFisica: 'CI', tipoDocJuridica: 'RUC' }, AR: { tipoDocFisica: 'DNI', tipoDocJuridica: 'CUIT' }, UY: { tipoDocFisica: 'CI', tipoDocJuridica: 'RUT' } };
            const t = tipos[(contextoCadastro.pais || '').toUpperCase()] || tipos.BR;
            contextoCadastro.tipoDocFisica = t.tipoDocFisica;
            contextoCadastro.tipoDocJuridica = t.tipoDocJuridica;
            // País e DDI são independentes (ex.: morar no Paraguai e ter telefone Brasil). Não alterar DDI ao trocar País.
          } else {
            loadContextoCadastro();
          }
          updateLabelDocumento();
          estadosCarregados = false;
          await loadEstados(v || null);
          const estadoEl = document.getElementById('cadastroEstado');
          const cidadeEl = document.getElementById('cadastroCidade');
          if (estadoEl) estadoEl.value = '';
          if (cidadeEl) { cidadeEl.innerHTML = '<option value="">Selecione um estado primeiro</option>'; cidadeEl.value = ''; }
          document.getElementById('cadastroCodigoCidade').value = '';
        });
      }
    }
  }

  // Carregar script dinamicamente
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      // Verificar se GridEditor já está disponível globalmente
      if (typeof window.GridEditor !== 'undefined') {
        resolve();
        return;
      }
      
      // Função para carregar novo script
      const carregarNovoScript = () => {
        const script = document.createElement('script');
        // Usar corrigirUrl se disponível para garantir o caminho base correto
        const srcCorrigido = (typeof window.corrigirUrl === 'function') ? window.corrigirUrl(src) : src;
        script.src = `${srcCorrigido}?t=${Date.now()}`; // Cache busting
        script.onload = () => {
          // Aguardar um pouco para garantir que GridEditor está disponível
          setTimeout(() => {
            if (typeof window.GridEditor !== 'undefined') {
              resolve();
            } else {
              reject(new Error('GridEditor não foi carregado'));
            }
          }, 100);
        };
        script.onerror = () => reject(new Error(`Erro ao carregar script: ${src}`));
        document.head.appendChild(script);
      };
      
      // Verificar se o script já está sendo carregado ou já existe
      const existingScript = document.querySelector(`script[src*="${src}"]`);
      if (existingScript) {
        // Se o script existe, aguardar ele carregar
        let tentativas = 0;
        const checkInterval = setInterval(() => {
          if (typeof window.GridEditor !== 'undefined') {
            clearInterval(checkInterval);
            resolve();
          } else if (tentativas++ > 20) {
            clearInterval(checkInterval);
            // Se não carregou após 2 segundos, remover e recarregar
            existingScript.remove();
            // Continuar com o carregamento abaixo
            carregarNovoScript();
          }
        }, 100);
        return;
      }
      
      carregarNovoScript();
    });
  }

  // Inicializar GridEditor
  function inicializarGridTab() {
    if (!document.getElementById('cadastrosGrid')) {
      return;
    }
    // GridEditor já é carregado globalmente pelo dashboard.js
    if (typeof window.GridEditor === 'undefined') {
      console.error('[Cadastros] GridEditor não está disponível');
      return;
    }

    gridTab = new window.GridEditor({
      container: '#cadastrosGrid',
      actionsWidth: '300px',
      columns: [
        { field: 'CDCADASTRO', header: 'Código', editable: false, isId: true, width: '10%' },
        { field: 'TIPO_E_CADASTRO', header: 'Tipo & Cadastro', editable: false, width: '42%' },
        {
          field: 'TIPO_TRANSPORTE_BR_NOME',
          header: 'Tipo BR',
          editable: false,
          width: '22%',
          format: (val) => val || '-'
        },
        { field: 'FGACTIVE', header: 'Situação', editable: true, type: 'select', width: '10%', align: 'right',
          options: [ { value: 'S', label: 'Ativo' }, { value: 'N', label: 'Inativo' } ],
          format: (val) => val === 'S' ? '✓ Ativo' : '✗ Inativo'
        }
      ],
      apiEndpoint: '/api/cadastros-gerais',
      // Ações: bolsão (Usar / Próprio) + WhatsApp — coluna larga o bastante para não cobrir Ver/Excluir
      customActions: (row) => {
        let html = '';
        const bolsao = row.BOLSAO === true || row.BOLSAO === 'S';
        if (bolsao) {
          const id = row.CDCADASTRO != null ? String(row.CDCADASTRO) : '';
          const ja = row.VINCULADO === true;
          html +=
            `<button type="button" class="btn btn-usar-bolsao${ja ? ' is-ligado' : ''}" data-id="${id}"` +
            (ja ? ' disabled' : '') +
            ` title="Ligar esta ficha à sua empresa. Mantém o mesmo celular.">${ja ? 'Ligado' : 'Usar'}</button>`;
        }
        const celular = row.NRCELULAR;
        if (!celular) return html;
        const numeroLimpo = String(celular).replace(/\D/g, '');
        if (!numeroLimpo || numeroLimpo.length < 10) return html;
        // NRCELULAR já é gravado com DDI (ex.: 5545999999999 ou 595981123456); usar como está
        const numWa = numeroLimpo.length >= 12 ? numeroLimpo : ('55' + numeroLimpo);
        const whatsappLink = `https://wa.me/${numWa}`;
        return (
          html +
          `<a href="${whatsappLink}" target="_blank" rel="noopener noreferrer" class="btn grid-btn-whatsapp" title="Abrir WhatsApp">💬</a>`
        );
      },
      // Ao clicar em editar dentro do Grid, abrir o formulário de edição
      onBeforeEdit: async (id) => {
        await loadCadastroParaEdicao(id);
        return false; // cancelar o modo de edição inline
      },
      // Garantir que a exclusão use o mesmo fluxo/modal da lista
      onDelete: async (id) => {
        if (!id || id === 'undefined' || id === 'null' || id === '') return;
        const rowBolsao = (lastCadastros || []).find((r) => String(r.CDCADASTRO) === String(id));
        if (rowBolsao && (rowBolsao.BOLSAO === true || rowBolsao.BOLSAO === 'S')) {
          showMessage('A ficha do bolsão permanece no Atlas. Ela não é excluída por outra empresa.', 'error');
          return;
        }
        try {
          await confirmarExclusao(id);
        } catch (err) {
          console.error('[Cadastros] Erro no onDelete da grid:', err);
          showMessage(t('web.modulos.cadastroGeral.erroConexao') || 'Erro ao abrir confirmação.', 'error');
        }
      },
      onAfterEdit: (id) => {
        showMessage('Alteração salva com sucesso!', 'success');
        // atualizar cache local mantendo sincronia
        if (lastCadastros) {
          const idx = lastCadastros.findIndex(r => String(r.CDCADASTRO) === String(id));
          if (idx !== -1) lastCadastros[idx] = { ...lastCadastros[idx], ...{} };
        }
      }
    });
  }

  // Resolver valor do combo País (sigla ou CDPAIS) para CDPAIS numérico
  function getCdPaisFromPaisValue(val) {
    if (val == null || val === '') return null;
    const v = String(val).trim();
    const n = parseInt(v, 10);
    if (!isNaN(n) && String(n) === v) return n;
    if (!listaPaisesCache || listaPaisesCache.length === 0) return null;
    const p = listaPaisesCache.find(x =>
      (String(x.SGPAIS || '').toUpperCase() === v.toUpperCase()) ||
      (String(x.CDPAIS || '') === v)
    );
    return p ? (p.CDPAIS != null ? Number(p.CDPAIS) : null) : null;
  }

  // Carregar estados pelo país selecionado (tabela ESTADO, respeitando país)
  async function loadEstados(cdpaisOuSiglaForcado) {
    try {
      const paisVal = cdpaisOuSiglaForcado != null
        ? cdpaisOuSiglaForcado
        : (document.getElementById('cadastroPais')?.value || '').trim();
      const cdpais = paisVal === '' ? 1 : (getCdPaisFromPaisValue(paisVal) ?? 1);

      const url = (typeof window.corrigirUrl === 'function' ? window.corrigirUrl('/api/estados') : '/api/estados') + '?cdpais=' + encodeURIComponent(cdpais);
      const response = await fetch(url);
      if (!response.ok) throw new Error('Erro ao buscar estados');
      const estados = await response.json();
      const lista = Array.isArray(estados) ? estados : [];

      const fillEstados = async (id, defaultText = 'Selecione') => {
        let el = null;
        for (let tentativa = 0; tentativa < 5; tentativa++) {
          el = document.getElementById(id);
          if (!el) {
            const tabFiltros = document.getElementById('tab-filtros');
            const tabDados = document.getElementById('tab-dados');
            if (id === 'filtroEstado' && tabFiltros) el = tabFiltros.querySelector(`#${id}`);
            else if (id === 'cadastroEstado' && tabDados) el = tabDados.querySelector(`#${id}`);
          }
          if (el) break;
          if (tentativa < 4) await new Promise(r => setTimeout(r, 150));
        }
        if (!el) return false;
        el.innerHTML = `<option value="">${defaultText}</option>`;
        if (lista.length > 0) {
          lista.forEach(e => {
            const sigla = (e.ESTADO || e.estado || e.uf || '').trim();
            const nome = (e.NMESTADO || e.nmestado || e.nome || '').trim();
            if (!sigla) return;
            const opt = document.createElement('option');
            opt.value = sigla;
            opt.textContent = nome ? `${sigla} - ${nome}` : sigla;
            el.appendChild(opt);
          });
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
        return false;
      };

      // Preencher campos com retry - sempre tentar preencher, mesmo que já tenha opções
      let filtroPreenchido = false;
      let cadastroPreenchido = false;
      
      // Tentar preencher várias vezes se necessário
      for (let tentativa = 0; tentativa < 5; tentativa++) {
        // Sempre tentar preencher, não importa se já tem opções
        filtroPreenchido = await fillEstados('filtroEstado', 'Todos');
        cadastroPreenchido = await fillEstados('cadastroEstado', 'Selecione');
        
        // Verificar se realmente preencheu (tem mais de 1 opção)
        // Buscar dentro da aba de filtros primeiro
        const tabFiltros = document.getElementById('tab-filtros');
        let filtroCheck = null;
        if (tabFiltros) {
          filtroCheck = tabFiltros.querySelector('#filtroEstado');
        }
        if (!filtroCheck) {
          filtroCheck = document.getElementById('filtroEstado');
        }
        
        const cadastroCheck = document.getElementById('cadastroEstado');
        
        const filtroOk = filtroCheck && filtroCheck.options.length > 1;
        const cadastroOk = cadastroCheck && cadastroCheck.options.length > 1;
        
        if (filtroOk && cadastroOk) {
          estadosCarregados = true;
          return;
        }
        
        // Se não conseguiu, aguardar um pouco antes de tentar novamente
        if (tentativa < 4) {
          await new Promise(resolve => setTimeout(resolve, 300));
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      }
      
      // Se chegou aqui, pelo menos um não foi preenchido
      // Tentar uma última vez após mais um delay
      await new Promise(resolve => setTimeout(resolve, 500));
      await new Promise(resolve => requestAnimationFrame(resolve));
      await fillEstados('filtroEstado', 'Todos');
      await fillEstados('cadastroEstado', 'Selecione');
      
      // Verificar novamente
      const tabFiltrosFinal = document.getElementById('tab-filtros');
      let filtroFinal = null;
      if (tabFiltrosFinal) {
        filtroFinal = tabFiltrosFinal.querySelector('#filtroEstado');
      }
      if (!filtroFinal) {
        filtroFinal = document.getElementById('filtroEstado');
      }
      
      const cadastroFinal = document.getElementById('cadastroEstado');
      if (filtroFinal && filtroFinal.options.length > 1 && 
          cadastroFinal && cadastroFinal.options.length > 1) {
        estadosCarregados = true;
      }

    } catch (err) {
      showMessage('Erro ao carregar estados. Verifique a conexão.', 'error');
    }
  }


  // Carregar cidades por estado
  async function loadCidadesPorEstado(estado, tipo = 'dados') {
    if (!estado) return;
    try {
      const response = await fetch(`/api/cidades?estado=${encodeURIComponent(estado)}`);
      const data = await response.json();
      const cidadesData = Array.isArray(data) ? data : [];
      if (!response.ok) {
        console.error('Erro ao carregar cidades:', data?.error || response.status);
        if (tipo === 'dados') showMessage('Erro ao carregar cidades.', 'error');
        return;
      }
      if (tipo === 'dados') {
        cidades = cidadesData;
        const cidadeSelect = document.getElementById('cadastroCidade');
        if (cidadeSelect) {
          cidadeSelect.innerHTML = '<option value="">Selecione</option>';
          cidadesData.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.CDCIDADE;
            opt.textContent = c.NMCIDADE || '';
            cidadeSelect.appendChild(opt);
          });
        }
      }
    } catch (err) {
      console.error('Erro ao carregar cidades:', err);
      showMessage('Erro ao carregar cidades. Verifique a conexão.', 'error');
    }
  }

  function setEeUfHint(msg, isError) {
    const hint = document.getElementById('eeUfHint');
    if (!hint) return;
    hint.textContent = msg || '';
    hint.style.color = isError ? '#ef4444' : '';
  }

  async function loadCidadesEndEntregaPorUf(uf, selectedCdCidade = '', selectedNomeMunicipio = '') {
    const cidadeSelect = document.getElementById('eeCdCidade');
    if (!cidadeSelect) return;
    const ufNorm = (uf || '').trim().toUpperCase();
    if (!ufNorm) {
      cidadeSelect.innerHTML = '<option value="">Selecione a UF primeiro</option>';
      return;
    }
    if (!/^[A-Z]{2}$/.test(ufNorm)) {
      cidadeSelect.innerHTML = '<option value="">UF inválida</option>';
      setEeUfHint('Informe a UF com 2 letras (ex.: SC).', true);
      return;
    }
    cidadeSelect.innerHTML = '<option value="">Carregando...</option>';
    setEeUfHint('', false);
    try {
      const response = await fetch(`/api/cidades?estado=${encodeURIComponent(ufNorm)}`);
      const data = await response.json().catch(() => []);
      const cidadesData = Array.isArray(data) ? data : [];
      if (!response.ok) {
        cidadeSelect.innerHTML = '<option value="">Erro ao carregar cidades</option>';
        setEeUfHint('Nao foi possivel carregar as cidades para esta UF.', true);
        return;
      }
      cidadeSelect.innerHTML = '<option value="">Selecione</option>';
      let cidadeSelecionada = selectedCdCidade ? String(selectedCdCidade) : '';
      cidadesData.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.CDCIDADE != null ? String(c.CDCIDADE) : '';
        opt.textContent = c.NMCIDADE || '';
        if (!opt.value) return;
        if (
          !cidadeSelecionada &&
          selectedNomeMunicipio &&
          String(opt.textContent).trim().toUpperCase() === String(selectedNomeMunicipio).trim().toUpperCase()
        ) {
          cidadeSelecionada = opt.value;
        }
        cidadeSelect.appendChild(opt);
      });
      if (cidadesData.length === 0) {
        cidadeSelect.innerHTML = '<option value="">Nenhuma cidade encontrada</option>';
        setEeUfHint('UF sem cidades cadastradas. Verifique a sigla ou o cadastro de cidades.', true);
        return;
      }
      if (cidadeSelecionada) cidadeSelect.value = cidadeSelecionada;
      setEeUfHint('', false);
    } catch (err) {
      cidadeSelect.innerHTML = '<option value="">Erro ao carregar cidades</option>';
      setEeUfHint('Falha de conexao ao buscar cidades da UF.', true);
    }
  }

  // Formatar CPF/CNPJ
  function formatarCPFCNPJ(cpfCnpj) {
    if (!cpfCnpj) return '';
    const value = String(cpfCnpj).replace(/\D/g, '');
    if (value.length === 0) return '';
    
    // CPF: 000.000.000-00 (11 dígitos)
    if (value.length <= 11) {
      if (value.length <= 3) return value;
      if (value.length <= 6) return value.replace(/(\d{3})(\d+)/, '$1.$2');
      if (value.length <= 9) return value.replace(/(\d{3})(\d{3})(\d+)/, '$1.$2.$3');
      return value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    } 
    // CNPJ: 00.000.000/0000-00 (14 dígitos)
    else {
      if (value.length <= 2) return value;
      if (value.length <= 5) return value.replace(/(\d{2})(\d+)/, '$1.$2');
      if (value.length <= 8) return value.replace(/(\d{2})(\d{3})(\d+)/, '$1.$2.$3');
      if (value.length <= 12) return value.replace(/(\d{2})(\d{3})(\d{3})(\d+)/, '$1.$2.$3/$4');
      return value.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    }
  }

  // Aplicar máscara de documento conforme país (BR = CPF/CNPJ formatado; outros = só dígitos, max 14)
  function aplicarMascaraCPFCNPJ() {
    const campo = document.getElementById('cadastroCGCCPF');
    if (!campo || campo.hasAttribute('data-mask-applied')) return;
    campo.setAttribute('data-mask-applied', 'true');
    const isBR = () => (contextoCadastro && contextoCadastro.pais === 'BR');
    campo.addEventListener('input', function(e) {
      let value = e.target.value.replace(/\D/g, '');
      if (value.length > 14) value = value.substring(0, 14);
      e.target.value = isBR() ? formatarCPFCNPJ(value) : value;
    });
    campo.addEventListener('paste', function(e) {
      setTimeout(() => {
        let value = e.target.value.replace(/\D/g, '');
        if (value.length > 14) value = value.substring(0, 14);
        e.target.value = isBR() ? formatarCPFCNPJ(value) : value;
      }, 10);
    });
  }

  // DDI conhecidos (ordem: mais longos primeiro para extrair corretamente)
  const DDI_LIST = ['595', '593', '591', '598', '58', '57', '56', '55', '54', '51'];
  function parseCelularE164(nrCelular) {
    if (!nrCelular) return { ddi: '55', numero: '' };
    const raw = String(nrCelular).replace(/\D/g, '');
    for (const ddi of DDI_LIST) {
      if (raw.startsWith(ddi) && raw.length > ddi.length) {
        return { ddi, numero: raw.substring(ddi.length) };
      }
    }
    if (raw.length >= 10) return { ddi: '55', numero: raw };
    return { ddi: '55', numero: raw };
  }
  // Máscaras de celular por país (BR, AR, PY, UY) – mesmo padrão do app motorista
  function formatarCelularPorDdi(ddi, raw) {
    const d = String(ddi || '').trim();
    let v = String(raw || '').replace(/\D/g, '');
    if (d === '55') {
      v = v.slice(0, 11);
      if (v.length <= 4) return v;
      if (v.length <= 8) return v.replace(/(\d{4})(\d+)/, '$1-$2');
      return v.replace(/(\d{2})(\d)(\d{4})(\d{4})/, '($1) $2$3-$4');
    }
    if (d === '54') {
      v = v.slice(0, 12);
      if (v.length <= 1) return v;
      if (v.length <= 4) return v.replace(/(\d)(\d{1,3})/, '$1 $2');
      if (v.length <= 7) return v.replace(/(\d)(\d{2,3})(\d{0,3})/, '$1 $2 $3');
      return v.replace(/(\d)(\d{2,3})(\d{3})(\d{0,4})/, '$1 $2 $3-$4');
    }
    if (d === '595') {
      v = v.slice(0, 9);
      if (v.length <= 3) return v;
      if (v.length <= 6) return v.replace(/(\d{3})(\d+)/, '$1 $2');
      return v.replace(/(\d{3})(\d{3})(\d+)/, '$1 $2 $3');
    }
    if (d === '598') {
      v = v.slice(0, 8);
      if (v.length <= 4) return v;
      return v.replace(/(\d{4})(\d+)/, '$1 $2');
    }
    v = v.slice(0, 15);
    return v;
  }
  function validarCelularPorDdi(ddi, raw) {
    const v = String(raw || '').replace(/\D/g, '');
    const d = String(ddi || '').trim();
    if (d === '55') return v.length >= 10 && v.length <= 11 && /^[1-9]\d{1,2}9\d{8}$/.test(v);
    if (d === '54') return v.length >= 10 && v.length <= 12 && v.charAt(0) === '9';
    if (d === '595') return v.length >= 8 && v.length <= 9; // Paraguai: 8 ou 9 dígitos (celular costuma começar com 9, mas aceita qualquer)
    if (d === '598') return v.length === 8 && v.charAt(0) === '9';
    return v.length >= 8;
  }
  function formatarCelular(celular, ddi) {
    const value = String(celular || '').replace(/\D/g, '');
    if (ddi) return formatarCelularPorDdi(ddi, value);
    if (value.length === 11) return value.replace(/(\d{2})(\d{1})(\d{4})(\d{4})/, '($1) $2 $3-$4');
    if (value.length === 10) return value.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
    return value;
  }

  // Validar email
  function validarEmail(email) {
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return re.test(email);
  }

  // Buscar CEP
  async function buscarCEP() {
    const cepInput = document.getElementById('cadastroCEP');
    const cep = cepInput.value.replace(/\D/g, '');
    
    if (cep.length !== 8) {
      showMessage('CEP inválido. Digite 8 dígitos.', 'error');
      return;
    }
    
    try {
      const response = await fetch(`/api/cep/${cep}`);
      const dados = await response.json();
      
      if (response.ok) {
        document.getElementById('cadastroEndereco').value = dados.logradouro || '';
        document.getElementById('cadastroBairro').value = dados.bairro || '';
        
        if (dados.uf) {
          document.getElementById('cadastroEstado').value = dados.uf;
          await loadCidadesPorEstado(dados.uf, 'dados');
          const cidadeSelect = document.getElementById('cadastroCidade');
          const idCidade = dados.cidade && (dados.cidade.CDCIDADE != null ? dados.cidade.CDCIDADE : dados.cidade.cdcidade);
          let cidadeEncontrada = idCidade
            ? cidadeSelect.querySelector('option[value="' + idCidade + '"]')
            : null;
          if (!cidadeEncontrada && dados.localidade) {
            cidadeEncontrada = Array.from(cidadeSelect.options).find(function (opt) {
              return opt.text.toLowerCase() === String(dados.localidade).toLowerCase();
            });
          }
          if (cidadeEncontrada) {
            cidadeSelect.value = cidadeEncontrada.value;
            document.getElementById('cadastroCodigoCidade').value = cidadeEncontrada.value;
          } else {
            cidadeSelect.value = '';
            document.getElementById('cadastroCodigoCidade').value = '';
          }
        } else {
          // Limpar campos se não houver UF
          document.getElementById('cadastroEstado').value = '';
          document.getElementById('cadastroCidade').innerHTML = '<option value="">Selecione um estado primeiro</option>';
          document.getElementById('cadastroCodigoCidade').value = '';
        }
        
        showMessage('CEP encontrado com sucesso!', 'success');
      } else {
        showMessage(dados.error || 'CEP não encontrado.', 'error');
      }
    } catch (err) {
      console.error('Erro ao buscar CEP:', err);
      showMessage('Erro ao buscar CEP. Tente novamente.', 'error');
    }
  }

  // Aplicar filtros
  async function applyFilters(openTab = 'grid') {
    if (!document.getElementById('cadastrosGrid')) {
      return;
    }
    // Garantir que o overlay do init.sql está escondido antes de mostrar o overlay dos filtros
    if (typeof window.hideLoadingOverlayInitSQL === 'function') {
      window.hideLoadingOverlayInitSQL();
    }
    
    // Mostrar overlay de carregamento (mesmo padrão do Gerenciar Roteiros)
    showLoadingOverlay('Carregando Cadastros', 'Por favor, aguarde enquanto carregamos os cadastros...');

    try {
      const params = new URLSearchParams();
      const codigo = document.getElementById('filtroCodigo')?.value;
      const cgccpf = document.getElementById('filtroCGCCPF')?.value;
      const razaoSocial = document.getElementById('filtroRazaoSocial')?.value;
      const transportador = document.getElementById('filtroTransportador')?.value;
      const tipoPessoa = document.getElementById('filtroTipoPessoa')?.value;
      const estado = document.getElementById('filtroEstado')?.value;
      const cidade = document.getElementById('filtroCidade')?.value;
      const celular = document.getElementById('filtroCelular')?.value;
      const email = document.getElementById('filtroEmail')?.value;
      const situacao = document.getElementById('filtroSituacao')?.value;
      const tipoCadastro = document.getElementById('filtroTipoCadastro')?.value;
      const statusAprovacao = document.getElementById('filtroStatusAprovacao')?.value;
      
      if (codigo) params.append('codigo', codigo);
      // Aplicar padStart apenas se houver valor digitado (evita problema no filtro)
      if (cgccpf) {
        const cgccpfRaw = cgccpf.replace(/\D/g, '');
        if (cgccpfRaw && cgccpfRaw.length > 0) {
          // Completar com zeros à esquerda: CPF (11) ou CNPJ (14)
          const cgccpfCompleto = cgccpfRaw.length <= 11 
            ? cgccpfRaw.padStart(11, '0') 
            : cgccpfRaw.padStart(14, '0');
          params.append('cgccpf', cgccpfCompleto);
        }
      }
      if (razaoSocial) params.append('razaoSocial', razaoSocial);
      if (transportador) params.append('transportador', transportador);
      if (tipoPessoa) params.append('tipoPessoa', tipoPessoa);
      if (estado) params.append('cidadeEstado', estado);
      if (cidade) params.append('cidadeNome', cidade);
      if (celular) params.append('celular', celular.replace(/\D/g, ''));
      if (email) params.append('email', email);
      if (situacao) params.append('situacao', situacao);
      if (tipoCadastro) params.append('tipoCadastro', tipoCadastro);
      if (statusAprovacao) params.append('statusAprovacao', statusAprovacao);
      const rastreado = document.getElementById('filtroRastreado')?.value;
      if (rastreado) params.append('rastreado', rastreado);
      
      const queryString = params.toString().trim();
      const url = queryString ? `/api/cadastros-gerais?${queryString}` : '/api/cadastros-gerais';
      const response = await fetch(url, { headers: getAuthHeaders() });
      if (!response.ok) {
        const errBody = await response.text();
        console.error('[CadastroGeral] GET %s → %s. Resposta:', url, response.status, errBody.slice(0, 500));
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const cadastros = await response.json();

      if (!document.getElementById('cadastrosGrid')) {
        hideLoadingOverlay();
        return;
      }
      
      // Garantir que cadastros é um array
      const cadastrosArray = Array.isArray(cadastros) ? cadastros : [];
      
      // Criar campo virtual CIDADE e TIPO_E_CADASTRO para cada cadastro
      const cadastrosComCidade = cadastrosArray.map(c => {
        const estado = c.CIDADE_ESTADO || '';
        const cidade = c.CIDADE_NOME || '';
        const cidadeFormatada = `${estado} - ${cidade}`.trim();
        let tipoECadastro = `${(c.RZSOCIAL || '').trim()} — ${(c.FGTIPOCADASTRO_NOME || '').trim()}`.replace(/^ — | — $/g, '').trim() || '-';
        if (c.BOLSAO === true || c.BOLSAO === 'S') {
          tipoECadastro = 'Bolsão — ' + tipoECadastro + (c.VINCULADO ? ' · na minha empresa' : '');
        }
        const isMotorista = c.FGMOTORISTA === true || c.FGMOTORISTA === 'S';
        const stAp = String(c.STATUSAPROVACAO || (isMotorista ? 'P' : '')).toUpperCase();
        const lblAp = { P: 'Pendente', A: 'Aprovado', R: 'Rejeitado' };
        const fromApp = String(c.SGUSER || '').toUpperCase() === 'APP_MOTORISTA';
        let statusAprovacaoGrid = '—';
        if (isMotorista) {
          statusAprovacaoGrid = (lblAp[stAp] || stAp || 'Pendente') + (fromApp ? ' · app' : '');
        }
        return {
          ...c,
          CIDADE: cidadeFormatada === '-' ? 'Não informado' : cidadeFormatada,
          TIPO_E_CADASTRO: tipoECadastro,
          STATUSAPROVACAO_GRID: statusAprovacaoGrid
        };
      });
      
      // Armazenar dados em cache (mesmo se vazio)
      lastCadastros = cadastrosComCidade;
      
      // Atualizar contador
      const countEl = document.getElementById('cadastrosGridCountText');
      if (countEl) {
        const count = cadastrosComCidade.length || 0;
        countEl.textContent = count + ' ' + (t('web.modulos.cadastroGeral.registrosEncontrados').replace(/^0\s*/, ''));
      }
      
      // Se já existe uma instância do Grid na aba, atualizá-la imediatamente
      if (typeof window.GridEditor !== 'undefined' && gridTab) {
        try {
          gridTab.render(cadastrosComCidade);
        } catch (e) {
        }
      }

      // Se Grid já existe, atualizar
      if (gridTab) {
        try {
          gridTab.render(cadastrosComCidade);
        } catch (e) {
          console.warn('[Cadastros] erro ao atualizar gridTab:', e);
        }
      }

      // Se openTab é 'grid', tentar auto-inicializar se necessário
      if (openTab === 'grid') {
        if (typeof window.GridEditor === 'undefined') {
          try {
            await loadScript('/js/grid-editor.js');
          } catch (loadErr) {
            console.warn('[Cadastros] erro ao carregar grid-editor para auto-init:', loadErr);
          }
        }

        if (typeof window.GridEditor !== 'undefined') {
          if (!gridTab) {
            inicializarGridTab();
            try {
              gridTab.render(cadastrosComCidade);
            } catch (e) {
              console.warn('[Cadastros] erro ao auto-render gridTab:', e);
            }
          }
        } else {
          const scriptEl = document.querySelector('script[src="/js/grid-editor.js"]');
          if (scriptEl) {
            try {
              const oldSrc = scriptEl.src;
              scriptEl.src = oldSrc + (oldSrc.indexOf('?') > -1 ? '&' : '?') + 't=' + Date.now();
              await new Promise(resolve => setTimeout(resolve, 500));
              if (typeof window.GridEditor !== 'undefined' && !gridTab) {
                inicializarGridTab();
                try { gridTab.render(cadastrosComCidade); } catch (e) { console.warn('[Cadastros] erro ao render após reload forçado', e); }
              }
            } catch (rbErr) {
              console.warn('[Cadastros] falha no reload forçado:', rbErr);
            }
          }
        }
      }

      showTab(openTab);
    } catch (err) {
      console.error('[CadastroGeral] Erro ao aplicar filtros:', err.message || err);
      showMessage('Erro ao carregar cadastros.', 'error');
    } finally {
      // Esconder overlay de carregamento
      hideLoadingOverlay();
    }
  }

  // Renderizar lista
  function renderList(cadastros) {
    if (!cadastros || cadastros.length === 0) {
      list.innerHTML = '<p class="empty">Nenhum cadastro encontrado.</p>';
      return;
    }

    list.innerHTML = cadastros.map(cg => {
      // Garantir que o ID seja válido e convertido para string
      const cadastroId = cg.CDCADASTRO != null ? String(cg.CDCADASTRO) : '';
      
      if (!cadastroId) {
        return '';
      }

      const isMotorista = cg.FGMOTORISTA === true || cg.FGMOTORISTA === 'S';
      const stAp = String(cg.STATUSAPROVACAO || (isMotorista ? 'P' : '')).toUpperCase();
      const mapAp = { P: 'Pendente', A: 'Aprovado', R: 'Rejeitado' };
      const clsAp = stAp === 'P' ? 'cadastro-aprovacao-pendente' : stAp === 'A' ? 'cadastro-aprovacao-aprovado' : stAp === 'R' ? 'cadastro-aprovacao-rejeitado' : '';
      const fromApp = String(cg.SGUSER || '').toUpperCase() === 'APP_MOTORISTA';
      const bolsao = cg.BOLSAO === true || cg.BOLSAO === 'S';
      const linhaAprovacao = isMotorista
        ? `<br><strong>${t('web.modulos.cadastroGeral.aprovacaoApp') || 'Aprovação (app motorista)'}:</strong> <span class="${clsAp}">${mapAp[stAp] || stAp || 'Pendente'}</span>${fromApp ? ` <span class="badge-cadastro-app" title="${t('web.modulos.cadastroGeral.origemAppMotorista') || 'Cadastro enviado pelo app (cadastro.html)'}">${t('web.modulos.cadastroGeral.badgeApp') || 'App'}</span>` : ''}`
        : '';
      
      return `
      <div class="list-item ${cg.FGACTIVE === 'N' ? 'inactive' : ''}" data-id="${cadastroId}">
        <div>
          <strong>${cg.CDCADASTRO} - ${cg.RZSOCIAL}${bolsao ? ' · Bolsão' : ''}${cg.VINCULADO ? ' · na minha empresa' : ''}</strong>
          <small>
            <strong>CPF/CNPJ:</strong> ${formatarCPFCNPJ(cg.CGCCPF.toString())}<br>
            <strong>Tipo:</strong> ${cg.FGTIPOCADASTRO_NOME}<br>
            <strong>Localização:</strong> ${cg.CIDADE_ESTADO} - ${cg.CIDADE_NOME}<br>
            <strong>Celular:</strong> ${(function(n){ const p = parseCelularE164(n); return p.numero ? '+' + p.ddi + ' ' + formatarCelular(p.numero, p.ddi) : (n || '—'); })(cg.NRCELULAR)}<br>
            <strong>Status:</strong> ${cg.FGACTIVE === 'S' ? 'Ativo' : 'Inativo'}${linhaAprovacao}
          </small>
        </div>
        <div class="actions">
          ${bolsao
            ? `<button type="button" class="btn btn-usar-bolsao${cg.VINCULADO ? ' is-ligado' : ''}" data-id="${cadastroId}"${cg.VINCULADO ? ' disabled' : ''}>${cg.VINCULADO ? 'Ligado' : 'Usar na minha empresa'}</button>
               <button class="btn edit" data-id="${cadastroId}">Ver</button>`
            : `<button class="btn edit" data-id="${cadastroId}">Editar</button>
               <button class="btn delete" data-id="${cadastroId}">Excluir</button>`}
        </div>
      </div>
    `;
    }).filter(item => item !== '').join('');
  }

  // Carregar cadastro para edição
  async function loadCadastroParaEdicao(id) {
    try {
      // IMPORTANTE: Limpar formulário ANTES de carregar novos dados
      // Isso evita que dados de um cadastro apareçam em outro
      const cadastroForm = document.getElementById('cadastroForm');
      if (cadastroForm) {
        cadastroForm.reset();
      }
      ultimoCadastroCarregado = null;
      atualizarAnexosMotoristaTorre(null);

      const response = await fetch(`/api/cadastros-gerais/${id}`, { headers: getAuthHeaders() });
      const cadastro = await response.json();

      if (!response.ok || cadastro?.error || !cadastro?.CDCADASTRO) {
        const msg = cadastro?.error || 'Cadastro não encontrado.';
        if (typeof window.showToast === 'function') window.showToast(msg, 'error');
        else console.error('loadCadastroParaEdicao:', msg);
        return;
      }

      if (cadastro) {
        const ehBolsao = cadastro.BOLSAO === true || cadastro.BOLSAO === 'S';
        const jaVinculado = !!cadastro.VINCULADO;
        aplicarModoConsultaBolsao(ehBolsao, jaVinculado);
        const avisoBolsao = document.getElementById('avisoBolsaoCadastro');
        if (avisoBolsao) {
          if (ehBolsao) {
            avisoBolsao.style.display = 'block';
            avisoBolsao.textContent = jaVinculado
              ? 'Bolsão do Atlas, já ligado à sua empresa. Esta ficha é consulta — não use Salvar. Classes Frota gravadas na aba valem só para a sua torre.'
              : 'Bolsão do Atlas. Esta ficha é consulta. Use Usar na minha empresa para ligar com o mesmo celular.';
          } else {
            avisoBolsao.style.display = 'none';
            avisoBolsao.textContent = '';
          }
        }
        document.getElementById('cadastroId').value = cadastro.CDCADASTRO;
        document.getElementById('cadastroCodigo').value = cadastro.CDCADASTRO;
        const docVal = String(cadastro.CGCCPF ?? '').trim();
        document.getElementById('cadastroCGCCPF').value = (cadastro.PAIS === 'BR') ? formatarCPFCNPJ(docVal) : docVal;
        document.getElementById('cadastroRazaoSocial').value = cadastro.RZSOCIAL;
        document.getElementById('cadastroTipoPessoa').value = cadastro.FGFISICAJURIDICA;
        const paisEl = document.getElementById('cadastroPais');
        const paisVal = cadastro.PAIS != null && cadastro.PAIS !== '' ? String(cadastro.PAIS).trim() : '';
        if (paisEl) paisEl.value = paisVal;
        // Resolver PAIS (pode ser sigla BR/PY ou CDPAIS 1/5860 ou nome "Paraguai") para label do documento
        let siglaPais = paisVal;
        if (paisVal && /^\d+$/.test(paisVal)) {
          const p = listaPaisesCache.find(x => String(x.CDPAIS) === paisVal);
          siglaPais = (p && p.SGPAIS) ? String(p.SGPAIS).trim() : paisVal;
        }
        if (siglaPais && siglaPais.length > 2) {
          const u = String(siglaPais).toUpperCase();
          if (u === 'PARAGUAI') siglaPais = 'PY'; else if (u === 'BRASIL') siglaPais = 'BR'; else if (u === 'ARGENTINA') siglaPais = 'AR'; else if (u === 'URUGUAI') siglaPais = 'UY';
        }
        if (siglaPais) {
          contextoCadastro.pais = (siglaPais.length === 2) ? siglaPais.toUpperCase() : siglaPais;
          const tipos = { BR: { tipoDocFisica: 'CPF', tipoDocJuridica: 'CNPJ' }, PY: { tipoDocFisica: 'CI', tipoDocJuridica: 'RUC' }, AR: { tipoDocFisica: 'DNI', tipoDocJuridica: 'CUIT' }, UY: { tipoDocFisica: 'CI', tipoDocJuridica: 'RUT' } };
          const t = tipos[(contextoCadastro.pais || '').toUpperCase()] || tipos.BR;
          contextoCadastro.tipoDocFisica = t.tipoDocFisica;
          contextoCadastro.tipoDocJuridica = t.tipoDocJuridica;
        }
        updateLabelDocumento();
        // Aplicável para: preencher checkboxes
        const aplicavelIds = { O: 'chkO', P: 'chkP', M: 'chkM', T: 'chkT', A: 'chkA', G: 'chkG', C: 'chkC', E: 'chkE', U: 'chkU', L: 'chkL', B: 'chkB' };
        const aplicavelCols = { O: 'FGOPERADOR', P: 'FGPROGRAMADOR', M: 'FGMOTORISTA', T: 'FGTRANSPORTADOR', A: 'FGAGENTE', G: 'FGGRUPO', C: 'FGCERTIFICADORA', E: 'FGCLIENTE', U: 'FGUNIDADENEGOCIO', L: 'FGLICENCIADO', B: 'FGEMBARCADOR' };
        Object.keys(aplicavelIds).forEach(cod => {
          const el = document.getElementById(aplicavelIds[cod]);
          if (!el) return;
          const col = aplicavelCols[cod];
          el.checked = cadastro[col] === true || cadastro[col] === 'S';
        });
        
        // Mostrar/esconder campo Transportador baseado em Motorista marcado
        const ehMotorista = cadastro.FGMOTORISTA === true || cadastro.FGMOTORISTA === 'S';
        const divTransportador = document.getElementById('divTransportador');
        const selectTransportador = document.getElementById('cadastroTransportador');
        
        if (ehMotorista) {
          // Mostrar campo Transportador
          if (divTransportador) {
            divTransportador.style.display = 'block';
          }
          // Carregar transportadores se necessário
          if (selectTransportador && selectTransportador.options.length <= 1) {
            await loadTransportadores();
          }
          // Preencher valor do Transportador se existir
          if (cadastro.CDTRANSPORTADOR && selectTransportador) {
            selectTransportador.value = cadastro.CDTRANSPORTADOR;
          }
        } else {
          // Esconder campo Transportador
          if (divTransportador) {
            divTransportador.style.display = 'none';
          }
          // Limpar seleção
          if (selectTransportador) {
            selectTransportador.value = '';
          }
        }

        atualizarVisibilidadeTipoTransporteBr();
        const selTipoBr = document.getElementById('cadastroTipoTransporteBr');
        if (selTipoBr) {
          const v = (cadastro.TIPO_TRANSPORTE_BR != null && cadastro.TIPO_TRANSPORTE_BR !== '')
            ? String(cadastro.TIPO_TRANSPORTE_BR).trim().toUpperCase() : '';
          selTipoBr.value = ['TAC', 'ETC', 'CTC', 'TAC_AGG', 'TAC_IND'].includes(v) ? v : '';
        }
        const rastreadoSelect = document.getElementById('cadastroRastreado');
        if (rastreadoSelect) {
          const fr = cadastro.FGRASTREADO != null && String(cadastro.FGRASTREADO).trim() !== ''
            ? String(cadastro.FGRASTREADO).trim().toUpperCase() : '';
          rastreadoSelect.value = fr === 'S' || fr === 'N' ? fr : '';
        }

        // Destino preferido e senha do app motorista: mostrar só quando for motorista
        const divDestinoPreferido = document.getElementById('divDestinoPreferido');
        if (divDestinoPreferido) divDestinoPreferido.style.display = ehMotorista ? 'block' : 'none';
        const paisDestinoPrefEl = document.getElementById('cadastroPaisDestinoPref');
        const estadoDestinoPrefEl = document.getElementById('cadastroEstadoDestinoPref');
        const cidadeDestinoPrefEl = document.getElementById('cadastroCidadeDestinoPref');
        if (paisDestinoPrefEl) paisDestinoPrefEl.value = cadastro.PAIS_DESTINO_PREF || '';
        if (estadoDestinoPrefEl) estadoDestinoPrefEl.value = cadastro.SIGLA_ESTADO_DESTINO_PREF || '';
        if (cidadeDestinoPrefEl) cidadeDestinoPrefEl.value = cadastro.CIDADE_DESTINO_PREF || '';
        atualizarVisibilidadeLocaisPreferidos();
        const divSenhaMotorista = document.getElementById('divSenhaMotorista');
        const novaSenhaMotorista = document.getElementById('novaSenhaMotorista');
        const msgSenhaMotorista = document.getElementById('msgSenhaMotorista');
        if (divSenhaMotorista) {
          divSenhaMotorista.style.display = ehMotorista ? 'block' : 'none';
        }
        if (novaSenhaMotorista) novaSenhaMotorista.value = '';
        if (msgSenhaMotorista) {
          msgSenhaMotorista.textContent = '';
          msgSenhaMotorista.style.display = 'none';
          msgSenhaMotorista.className = 'message';
        }
        const statusAprovacaoEl = document.getElementById('statusAprovacaoMotorista');
        const msgStatusAprovacaoEl = document.getElementById('msgStatusAprovacao');
        if (statusAprovacaoEl) {
          const status = cadastro.STATUSAPROVACAO === 'A' || cadastro.STATUSAPROVACAO === 'R' || cadastro.STATUSAPROVACAO === 'P'
            ? cadastro.STATUSAPROVACAO : 'P';
          statusAprovacaoEl.value = status;
        }
        if (msgStatusAprovacaoEl) {
          msgStatusAprovacaoEl.textContent = '';
          msgStatusAprovacaoEl.style.display = 'none';
          msgStatusAprovacaoEl.className = 'message';
        }

        ultimoCadastroCarregado = cadastro;
        atualizarAnexosMotoristaTorre(cadastro);
        if (ehMotorista && cadastro.CDCADASTRO != null) {
          await carregarVeiculosMotoristaAppTorre(cadastro.CDCADASTRO);
        } else {
          limparVeiculosMotoristaAppTorre();
        }

        document.getElementById('cadastroSituacao').value = cadastro.FGACTIVE;
        document.getElementById('cadastroCEP').value = cadastro.CEP != null ? String(cadastro.CEP) : '';
        document.getElementById('cadastroEndereco').value = cadastro.ENDERECO;
        document.getElementById('cadastroNumero').value = cadastro.NRENDERECO;
        document.getElementById('cadastroComplemento').value = cadastro.COMPLEND;
        document.getElementById('cadastroBairro').value = cadastro.BAIRRO;
        document.getElementById('cadastroLatitude').value = cadastro.LATITUDE || '';
        document.getElementById('cadastroLongitude').value = cadastro.LONGITUDE || '';
        document.getElementById('cadastroEmail').value = cadastro.ENDEMAIL;
        const parsed = parseCelularE164(cadastro.NRCELULAR);
        const ddiEl = document.getElementById('cadastroDDI');
        if (ddiEl) ddiEl.value = parsed.ddi;
        document.getElementById('cadastroCelular').value = formatarCelular(parsed.numero, parsed.ddi);
        
        // Mudar para a aba de dados ANTES de carregar estados (para garantir que os elementos estejam visíveis)
        const formTitleTextEl = document.getElementById('formTitleText');
        if (formTitleTextEl) formTitleTextEl.textContent = t('web.modulos.cadastroGeral.editarCadastro');
        showTab('dados');
        
        // Preencher Código Cidade diretamente (campo readonly)
        const codigoCidadeEl = document.getElementById('cadastroCodigoCidade');
        if (codigoCidadeEl && cadastro.CDCIDADE != null) {
          codigoCidadeEl.value = String(cadastro.CDCIDADE);
        }
        
        // Carregar estados do país do cadastro (respeitando país) e depois preencher estado/cidade
        estadosCarregados = false;
        await loadEstados(paisVal || cadastro.PAIS);
        
        await new Promise(resolve => setTimeout(resolve, 300));
        
        const estadoParaPreencher = (cadastro.CIDADE_ESTADO || '').trim();
        const cidadeId = cadastro.CDCIDADE;
        
        if (estadoParaPreencher) {
          const estadoSelect = document.getElementById('cadastroEstado');
          if (estadoSelect) {
            // Verificar se o estado existe nas opções (case insensitive e com trim)
            const estadoExiste = Array.from(estadoSelect.options).some(opt => 
              opt.value.trim().toUpperCase() === estadoParaPreencher.toUpperCase()
            );
            
            if (estadoExiste) {
              // Encontrar o valor exato (pode ter diferença de case ou espaços)
              const estadoOption = Array.from(estadoSelect.options).find(opt => 
                opt.value.trim().toUpperCase() === estadoParaPreencher.toUpperCase()
              );
              
              if (estadoOption) {
                estadoSelect.value = estadoOption.value;
                
                // Chamar diretamente a função para carregar cidades
                await loadCidadesPorEstado(estadoOption.value, 'dados');
                
                // Aguardar as cidades carregarem
                await new Promise(resolve => setTimeout(resolve, 500));
                
                // Preencher Cidade (select) e garantir Código Cidade
                if (cidadeId) {
                  const cidadeSelect = document.getElementById('cadastroCidade');
                  if (cidadeSelect) {
                    // Função para preencher cidade com retry
                    const preencherCidadeComRetry = (cidadeIdParaPreencher, tentativas = 40) => {
                      if (cidadeSelect.options.length > 1) {
                        // Verificar se a cidade existe nas opções
                        const cidadeExiste = Array.from(cidadeSelect.options).some(opt => 
                          opt.value === cidadeIdParaPreencher?.toString()
                        );
                        
                        if (cidadeExiste) {
                          // Preencher Cidade
                          cidadeSelect.value = cidadeIdParaPreencher.toString();
                          
                          // Garantir que Código Cidade está preenchido
                          if (codigoCidadeEl) {
                            codigoCidadeEl.value = cidadeIdParaPreencher.toString();
                          }
                        } else {
                          if (tentativas > 0) {
                            setTimeout(() => preencherCidadeComRetry(cidadeIdParaPreencher, tentativas - 1), 250);
                          } else {
                            // Mesmo assim, garantir que o código da cidade está preenchido
                            if (codigoCidadeEl) {
                              codigoCidadeEl.value = cidadeIdParaPreencher.toString();
                            }
                          }
                        }
                      } else if (tentativas > 0) {
                        // Cidades ainda não carregaram, tentar novamente
                        setTimeout(() => preencherCidadeComRetry(cidadeIdParaPreencher, tentativas - 1), 250);
                      } else {
                        // Mesmo assim, garantir que o código da cidade está preenchido
                        if (codigoCidadeEl && cidadeIdParaPreencher) {
                          codigoCidadeEl.value = cidadeIdParaPreencher.toString();
                        }
                      }
                    };
                    
                    // Iniciar preenchimento da cidade
                    preencherCidadeComRetry(cidadeId, 40);
                  }
                }
              }
            } else {
              // Mesmo assim, garantir que o código da cidade está preenchido
              if (codigoCidadeEl && cadastro.CDCIDADE) {
                codigoCidadeEl.value = cadastro.CDCIDADE.toString();
              }
            }
          }
        } else {
          // Mesmo assim, garantir que o código da cidade está preenchido se houver
          if (codigoCidadeEl && cadastro.CDCIDADE) {
            codigoCidadeEl.value = cadastro.CDCIDADE.toString();
          }
        }
        
      }
    } catch (err) {
      console.error('Erro ao carregar cadastro:', err);
      showMessage(t('web.modulos.cadastroGeral.erroCarregarDados'), 'error');
    }
  }

  function getModalElements() {
    if (typeof window.getConfirmModalElements === 'function') {
      return window.getConfirmModalElements({ rootId: 'contentArea' });
    }
    return {
      modalEl: document.getElementById('confirmModal'),
      modalMessage: document.getElementById('modalMessage'),
      confirmYes: document.getElementById('confirmYes'),
      confirmNo: document.getElementById('confirmNo')
    };
  }

  function confirmarAcaoPadrao(msg, opts) {
    const op = opts || {};
    return new Promise(function (resolve) {
      const { modalEl, modalMessage, confirmYes, confirmNo } = getModalElements();
      if (!modalEl || !modalMessage || !confirmYes || !confirmNo) {
        resolve(false);
        return;
      }
      modalMessage.textContent = msg || 'Confirmar ação?';
      confirmYes.className = op.danger === false ? 'btn-filtro btn-filtro-novo' : 'btn-filtro btn-filtro-danger';
      confirmYes.innerHTML = '<i class=\'bx bx-check\'></i> ' + (op.confirmText || 'OK');
      confirmNo.className = 'btn-filtro btn-filtro-limpar';
      confirmNo.innerHTML = '<i class=\'bx bx-x\'></i> ' + (op.cancelText || (t('web.modulos.cadastroGeral.cancelar') || 'Cancelar'));
      confirmYes.onclick = function () { modalEl.style.display = 'none'; resolve(true); };
      confirmNo.onclick = function () { modalEl.style.display = 'none'; resolve(false); };
      if (modalEl.parentNode !== document.body) document.body.appendChild(modalEl);
      modalEl.style.display = 'block';
      modalEl.style.zIndex = '99999';
    });
  }

  // Confirmar desativação/reativação de cadastro – mesmo padrão visual do Gerenciar Tipos de Validade (modal estilizado).
  function confirmarExclusao(id) {
    console.log('[CadastroGeral] confirmarExclusao chamada, id=', id);
    let idValido = id;
    if (idValido == null || idValido === 'undefined' || idValido === 'null' || idValido === '' || idValido === 'NaN') {
      showMessage(t('web.modulos.cadastroGeral.erroIdIndisponivel'), 'error');
      return;
    }
    idValido = String(idValido).trim();

    const modalEl = document.getElementById('confirmModal');
    const modalMessage = document.getElementById('modalMessage');
    const confirmYes = document.getElementById('confirmYes');
    const confirmNo = document.getElementById('confirmNo');
    console.log('[CadastroGeral] confirmarExclusao modal elementos:', { modalEl: !!modalEl, modalMessage: !!modalMessage, confirmYes: !!confirmYes, confirmNo: !!confirmNo });

    function executarAcao() {
      fetch(`/api/cadastros-gerais/${idValido}`, { method: 'DELETE', headers: getAuthHeaders() })
        .then(r => r.json().then(data => ({ ok: r.ok, data })))
        .then(({ ok, data }) => {
          if (ok) {
            showMessage(data.message || 'Status alterado com sucesso.', 'success');
            showTab('grid');
            applyFilters('grid');
          } else {
            showMessage(data.error || 'Erro ao alterar status do cadastro.', 'error');
          }
        })
        .catch(() => showMessage(t('web.modulos.cadastroGeral.erroConexao'), 'error'))
        .finally(() => { if (modalEl) modalEl.style.display = 'none'; delete modalEl.dataset.deleteId; });
    }

    fetch(`/api/cadastros-gerais/${idValido}`, { headers: getAuthHeaders() })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(function(cadastro) {
        var estaAtivo = cadastro.FGACTIVE === 'S';
        var msg = estaAtivo ? 'Tem certeza que deseja desativar este cadastro?' : 'Tem certeza que deseja reativar este cadastro?';
        var btnText = estaAtivo ? 'Desativar' : 'Reativar';
        if (!modalEl || !modalMessage || !confirmYes || !confirmNo) {
          confirmarAcaoPadrao(msg, { danger: true, confirmText: btnText || 'OK' }).then(function (ok) {
            if (ok) executarAcao();
          });
          return;
        }
        modalMessage.textContent = msg;
        modalEl.dataset.deleteId = idValido;
        confirmYes.className = 'btn-filtro btn-filtro-danger';
        confirmYes.innerHTML = '<i class=\'bx bx-check\'></i> ' + btnText;
        confirmNo.className = 'btn-filtro btn-filtro-limpar';
        confirmNo.innerHTML = '<i class=\'bx bx-x\'></i> ' + (t('web.modulos.cadastroGeral.cancelar') || 'Cancelar');
        confirmYes.onclick = () => executarAcao();
        confirmNo.onclick = () => { modalEl.style.display = 'none'; delete modalEl.dataset.deleteId; };
        if (modalEl.parentNode !== document.body) document.body.appendChild(modalEl);
        modalEl.style.display = 'block';
        modalEl.style.zIndex = '99999';
      })
      .catch(function() {
        showMessage('Erro ao verificar status do cadastro.', 'error');
      });
  }

  // Modal de confirmação para excluir local preferido – mesmo padrão do Gerenciar Tipos de Validade (layout, CSS, botões).
  function confirmarRemoverLocal(sequencia, cadastroId) {
    console.log('[CadastroGeral] confirmarRemoverLocal chamada, seq=', sequencia, 'cadastroId=', cadastroId);
    const seq = String(sequencia).trim();
    const cid = String(cadastroId).trim();
    const msg = 'Tem certeza que deseja excluir este local da lista?';
    const modalEl = document.getElementById('confirmModal');
    const modalMessage = document.getElementById('modalMessage');
    const confirmYes = document.getElementById('confirmYes');
    const confirmNo = document.getElementById('confirmNo');
    console.log('[CadastroGeral] confirmarRemoverLocal modal elementos:', { modalEl: !!modalEl, modalMessage: !!modalMessage, confirmYes: !!confirmYes, confirmNo: !!confirmNo });

    function executarExcluir() {
      fetch(`/api/cadastros-gerais/${cid}/locais-preferidos/${seq}`, { method: 'DELETE', headers: getAuthHeaders() })
        .then(del => {
          if (del.ok) loadLocaisPreferidosLista(cid);
          else showMessage('Erro ao excluir.', 'error');
        })
        .catch(() => showMessage('Erro ao excluir.', 'error'))
        .finally(() => { if (modalEl) modalEl.style.display = 'none'; });
    }

    if (!modalEl || !modalMessage || !confirmYes || !confirmNo) {
      confirmarAcaoPadrao(msg, { danger: true, confirmText: 'Excluir' }).then(function (ok) {
        if (ok) executarExcluir();
      });
      return;
    }

    modalMessage.textContent = msg;
    confirmYes.className = 'btn-filtro btn-filtro-danger';
    confirmYes.innerHTML = '<i class=\'bx bx-check\'></i> Excluir';
    confirmNo.className = 'btn-filtro btn-filtro-limpar';
    confirmNo.innerHTML = '<i class=\'bx bx-x\'></i> ' + (t('web.modulos.cadastroGeral.cancelar') || 'Cancelar');
    confirmYes.onclick = () => executarExcluir();
    confirmNo.onclick = () => { modalEl.style.display = 'none'; };
    if (modalEl.parentNode !== document.body) document.body.appendChild(modalEl);
    modalEl.style.display = 'block';
    modalEl.style.zIndex = '99999';
  }
  window.confirmarExclusao = confirmarExclusao;
  window.confirmarRemoverLocal = confirmarRemoverLocal;
  console.log('[CadastroGeral] confirmarExclusao e confirmarRemoverLocal expostos em window');

  // Resolver sigla do país a partir do valor do select (pode ser PY, BR, "Paraguai", CDPAIS, etc.)
  function getPaisFromForm() {
    const v = (document.getElementById('cadastroPais')?.value || '').trim();
    if (!v) return (contextoCadastro && contextoCadastro.pais) || 'BR';
    if (/^\d+$/.test(v)) {
      const p = listaPaisesCache.find(x => String(x.CDPAIS) === v);
      return (p && p.SGPAIS) ? String(p.SGPAIS).trim().toUpperCase() : 'BR';
    }
    const u = v.toUpperCase();
    if (u === 'PARAGUAI' || u === 'PY') return 'PY';
    if (u === 'BRASIL' || u === 'BR') return 'BR';
    if (u === 'ARGENTINA' || u === 'AR') return 'AR';
    if (u === 'URUGUAI' || u === 'UY') return 'UY';
    return v.length === 2 ? v : (contextoCadastro && contextoCadastro.pais) || 'BR';
  }

  // Validar formulário
  function validarFormulario() {
    let cgccpf = document.getElementById('cadastroCGCCPF').value.replace(/\D/g, '');
    const tipoPessoa = document.getElementById('cadastroTipoPessoa').value;
    const email = document.getElementById('cadastroEmail').value;
    const celular = document.getElementById('cadastroCelular').value.replace(/\D/g, '');
    
    // País do formulário (select) prevalece sobre contexto global
    const pais = getPaisFromForm();
    if (cgccpf && cgccpf.length > 0 && pais === 'BR') {
      if (tipoPessoa === 'F') cgccpf = cgccpf.padStart(11, '0');
      else if (tipoPessoa === 'J') cgccpf = cgccpf.padStart(14, '0');
    }
    
    if (pais === 'BR') {
      if (tipoPessoa === 'F' && (cgccpf.length !== 11 || !validarCPF(cgccpf))) {
        showMessage(t('web.modulos.cadastroGeral.cpfInvalido') || 'CPF inválido.', 'error', null, 'cadastroCGCCPF');
        return false;
      }
      if (tipoPessoa === 'J' && (cgccpf.length !== 14 || !validarCNPJ(cgccpf))) {
        showMessage(t('web.modulos.cadastroGeral.cnpjInvalido') || 'CNPJ inválido.', 'error', null, 'cadastroCGCCPF');
        return false;
      }
    } else {
      const len = (cgccpf || '').replace(/\D/g, '').length;
      if (len < 3 || len > 14) {
        showMessage(t('web.modulos.cadastroGeral.documentoInvalido') || 'Documento inválido.', 'error', null, 'cadastroCGCCPF');
        return false;
      }
    }
    
    // Validar email
    if (email && !validarEmail(email)) {
      showMessage('Email inválido.', 'error', null, 'cadastroEmail');
      return false;
    }
    
    // Validar celular por DDI (BR, AR, PY, UY)
    const ddi = document.getElementById('cadastroDDI')?.value?.replace(/\D/g, '') || '55';
    if (!validarCelularPorDdi(ddi, celular)) {
      showMessage(t('web.modulos.cadastroGeral.celularInvalido') || 'Celular inválido. Verifique o DDI e o número (ex.: Brasil (11) 91234-5678).', 'error', null, 'cadastroCelular');
      return false;
    }

    const chkMVal = document.getElementById('chkM');
    const chkTVal = document.getElementById('chkT');
    const chkAVal = document.getElementById('chkA');
    const chkGVal = document.getElementById('chkG');
    const precisaRastreado =
      (chkMVal && chkMVal.checked) ||
      (chkTVal && chkTVal.checked) ||
      (chkAVal && chkAVal.checked) ||
      (chkGVal && chkGVal.checked);
    if (precisaRastreado) {
      const rv = (document.getElementById('cadastroRastreado')?.value || '').trim().toUpperCase();
      if (rv !== 'S' && rv !== 'N') {
        showMessage(
          'Selecione Sim ou Não no campo de rastreado/divulgação (obrigatório para Motorista, Transportador, Agente/Parceiro e/ou Grupo de Divulgação).',
          'error',
          null,
          'cadastroRastreado'
        );
        return false;
      }
    }

    return true;
  }

  // Validar CPF
  function validarCPF(cpf) {
    cpf = cpf.replace(/[^\d]+/g, '');
    if (cpf.length !== 11) return false;
    if (/^(\d)\1+$/.test(cpf)) return false;
    
    let soma = 0;
    for (let i = 0; i < 9; i++) {
      soma += parseInt(cpf.charAt(i)) * (10 - i);
    }
    let resto = 11 - (soma % 11);
    if (resto === 10 || resto === 11) resto = 0;
    if (resto !== parseInt(cpf.charAt(9))) return false;
    
    soma = 0;
    for (let i = 0; i < 10; i++) {
      soma += parseInt(cpf.charAt(i)) * (11 - i);
    }
    resto = 11 - (soma % 11);
    if (resto === 10 || resto === 11) resto = 0;
    if (resto !== parseInt(cpf.charAt(10))) return false;
    
    return true;
  }

  // Validar CNPJ
  function validarCNPJ(cnpj) {
    cnpj = cnpj.replace(/[^\d]+/g, '');
    if (cnpj.length !== 14) return false;
    if (/^(\d)\1+$/.test(cnpj)) return false;
    
    let tamanho = cnpj.length - 2;
    let numeros = cnpj.substring(0, tamanho);
    let digitos = cnpj.substring(tamanho);
    let soma = 0;
    let pos = tamanho - 7;
    
    for (let i = tamanho; i >= 1; i--) {
      soma += parseInt(numeros.charAt(tamanho - i)) * pos--;
      if (pos < 2) pos = 9;
    }
    
    let resultado = soma % 11 < 2 ? 0 : 11 - soma % 11;
    if (resultado !== parseInt(digitos.charAt(0))) return false;
    
    tamanho = tamanho + 1;
    numeros = cnpj.substring(0, tamanho);
    soma = 0;
    pos = tamanho - 7;
    
    for (let i = tamanho; i >= 1; i--) {
      soma += parseInt(numeros.charAt(tamanho - i)) * pos--;
      if (pos < 2) pos = 9;
    }
    
    resultado = soma % 11 < 2 ? 0 : 11 - soma % 11;
    if (resultado !== parseInt(digitos.charAt(1))) return false;
    
    return true;
  }
  
  let cadastroFormSubmitting = false;
  let cadastroEmBolsao = false;
  let cadastroBolsaoVinculado = false;

  function aplicarModoConsultaBolsao(ativo, vinculado) {
    cadastroEmBolsao = !!ativo;
    cadastroBolsaoVinculado = !!vinculado;
    const form = document.getElementById('cadastroForm');
    if (!form) return;
    const btnSalvar = form.querySelector('.form-actions button[type="submit"]');
    if (btnSalvar) {
      btnSalvar.style.display = ativo ? 'none' : '';
      btnSalvar.disabled = !!ativo;
    }
  }

  cadastroForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (cadastroFormSubmitting) return;
    if (cadastroEmBolsao) {
      showMessage(
        cadastroBolsaoVinculado
          ? 'A ficha compartilhada do bolsão não é alterada aqui. Use a aba Classes Frota (ou Gerenciar Classes) para gravar classes só da sua torre.'
          : 'A ficha do bolsão não é alterada. Use Usar na minha empresa para ligar com o mesmo celular.',
        'error'
      );
      return;
    }
    cadastroFormSubmitting = true;

    const btnSalvar = cadastroForm.querySelector('button[type="submit"]');
    if (btnSalvar && typeof window.showLoading !== 'undefined') {
      window.showLoading(btnSalvar, true);
    }

    if (!validarFormulario()) {
      cadastroFormSubmitting = false;
      if (btnSalvar && typeof window.showLoading !== 'undefined') {
        window.showLoading(btnSalvar, false);
      }
      return;
    }
    
    // Remover formatação e completar zeros à esquerda só no Brasil
    let cgccpfRaw = document.getElementById('cadastroCGCCPF').value.replace(/\D/g, '');
    const tipoPessoa = document.getElementById('cadastroTipoPessoa').value;
    const paisSubmit = getPaisFromForm();
    if (cgccpfRaw && paisSubmit === 'BR') {
      if (tipoPessoa === 'F') cgccpfRaw = cgccpfRaw.padStart(11, '0');
      else if (tipoPessoa === 'J') cgccpfRaw = cgccpfRaw.padStart(14, '0');
    }
    
    const ddiRaw = document.getElementById('cadastroDDI')?.value?.replace(/\D/g, '') || '55';
    const celularRaw = ddiRaw + document.getElementById('cadastroCelular').value.replace(/\D/g, '');
    const cepRaw = document.getElementById('cadastroCEP').value.replace(/\D/g, '');
    
    const id = document.getElementById('cadastroId')?.value;
    const razaoSocial = document.getElementById('cadastroRazaoSocial').value.trim();
    const cidade = document.getElementById('cadastroCidade').value;
    const endereco = document.getElementById('cadastroEndereco').value.trim();
    const numero = document.getElementById('cadastroNumero').value;
    const complemento = document.getElementById('cadastroComplemento').value.trim();
    const bairro = document.getElementById('cadastroBairro').value.trim();
    const latitude = document.getElementById('cadastroLatitude').value;
    const longitude = document.getElementById('cadastroLongitude').value;
    const email = document.getElementById('cadastroEmail').value.trim();
    const situacao = document.getElementById('cadastroSituacao').value;
    const aplicavelChecks = { O: 'chkO', P: 'chkP', M: 'chkM', T: 'chkT', A: 'chkA', G: 'chkG', C: 'chkC', E: 'chkE', U: 'chkU', L: 'chkL', B: 'chkB' };
    const aplicavelCols = { O: 'FGOPERADOR', P: 'FGPROGRAMADOR', M: 'FGMOTORISTA', T: 'FGTRANSPORTADOR', A: 'FGAGENTE', G: 'FGGRUPO', C: 'FGCERTIFICADORA', E: 'FGCLIENTE', U: 'FGUNIDADENEGOCIO', L: 'FGLICENCIADO', B: 'FGEMBARCADOR' };
    const flags = {};
    let algumMarcado = false;
    const codigosMarcados = [];
    Object.keys(aplicavelChecks).forEach(cod => {
      const el = document.getElementById(aplicavelChecks[cod]);
      const checked = el ? el.checked : false;
      const col = aplicavelCols[cod];
      if (col) flags[col] = checked;
      if (checked) algumMarcado = true;
      if (checked) codigosMarcados.push(cod);
    });
    if (!algumMarcado) {
      showMessage('Marque pelo menos uma opção em "Tipo de Cadastro".', 'error');
      return;
    }
    const tipoCadastroLegado = codigosMarcados[0] || 'O';
    const transportador = document.getElementById('cadastroTransportador')?.value;
    const ehMotorista = flags.FGMOTORISTA === true;
    const ehMotoristaOuTransportador = flags.FGMOTORISTA === true || flags.FGTRANSPORTADOR === true;
    const exigeInfoRastreado =
      ehMotoristaOuTransportador || flags.FGAGENTE === true || flags.FGGRUPO === true;
    const tipoTransporteBrVal = (document.getElementById('cadastroTipoTransporteBr')?.value || '').trim() || null;
    
    try {
      const cadastroData = {
        CGCCPF: cgccpfRaw,
        RZSOCIAL: razaoSocial,
        FGFISICAJURIDICA: tipoPessoa,
        PAIS: document.getElementById('cadastroPais')?.value?.trim() || null,
        CEP: cepRaw || null,
        CDCIDADE: cidade ? parseInt(cidade) : null,
        ENDERECO: endereco,
        NRENDERECO: parseInt(numero),
        COMPLEND: complemento || null,
        BAIRRO: bairro,
        NRCELULAR: celularRaw,
        ENDEMAIL: email || null,
        LATITUDE: latitude || null,
        LONGITUDE: longitude || null,
        FGTIPOCADASTRO: tipoCadastroLegado,
        ...flags,
        TIPO_TRANSPORTE_BR: ehMotoristaOuTransportador ? tipoTransporteBrVal : null,
        FGRASTREADO: exigeInfoRastreado
          ? (document.getElementById('cadastroRastreado')?.value || '').trim().toUpperCase() || null
          : null,
        // Sempre enviar CDTRANSPORTADOR quando motorista: senão o PUT preservava valor antigo no banco
        // (combo vazio parecia “sem transportador” na tela, mas compatíveis ainda liam o vínculo antigo).
        ...(ehMotorista
          ? { CDTRANSPORTADOR: transportador ? parseFloat(String(transportador)) : null }
          : { CDTRANSPORTADOR: null }),
        ...(ehMotorista ? (() => {
          const usaAbaLocais = document.getElementById('tabBtnLocaisPreferidos')?.style?.display !== 'none';
          const get = (id) => document.getElementById(id)?.value?.trim() || null;
          return {
            STATUSAPROVACAO: document.getElementById('statusAprovacaoMotorista')?.value || 'P',
            PAIS_DESTINO_PREF: usaAbaLocais ? get('locaisPaisDestinoPref') : get('cadastroPaisDestinoPref'),
            SIGLA_ESTADO_DESTINO_PREF: usaAbaLocais ? get('locaisEstadoDestinoPref') : get('cadastroEstadoDestinoPref'),
            CIDADE_DESTINO_PREF: usaAbaLocais ? get('locaisCidadeDestinoPref') : get('cadastroCidadeDestinoPref'),
            PAIS_EMBARQUE_PREF: usaAbaLocais ? get('locaisPaisEmbarquePref') : null,
            SIGLA_ESTADO_EMBARQUE_PREF: usaAbaLocais ? get('locaisEstadoEmbarquePref') : null,
            REGIAO_EMBARQUE_PREF: usaAbaLocais ? get('locaisRegiaoEmbarquePref') : null,
            CIDADE_EMBARQUE_PREF: usaAbaLocais ? get('locaisCidadeEmbarquePref') : null
          };
        })() : {})
      };

      let response;
      if (id) {
        cadastroData.FGACTIVE = situacao;
        response = await fetch(`/api/cadastros-gerais/${id}`, {
          method: 'PUT',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(cadastroData)
        });
      } else {
        response = await fetch('/api/cadastros-gerais', {
          method: 'POST',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(cadastroData)
        });
      }

      const data = await response.json();
      if (response.ok) {
        if (data.CDCADASTRO != null && !id) {
          const nid = String(data.CDCADASTRO);
          const idEl = document.getElementById('cadastroId');
          const codEl = document.getElementById('cadastroCodigo');
          if (idEl) idEl.value = nid;
          if (codEl) codEl.value = nid;
        }
        atualizarVisibilidadeEnderecosEntrega();
        showMessage(data.message || 'Salvo com sucesso!', 'success');
        if (ehMotorista) {
          document.dispatchEvent(new CustomEvent('motoristas-pendentes-contador-atualizado'));
        }
        showTab('grid');
        applyFilters('grid');
      } else {
        showMessage(data.errorKey ? t(data.errorKey) : (data.error || t('web.modulos.cadastroGeral.erroSalvar')), 'error');
      }
    } catch (err) {
      console.error('Erro ao salvar:', err);
      showMessage(t('web.modulos.cadastroGeral.erroConexao'), 'error');
    } finally {
      setTimeout(() => {
        cadastroFormSubmitting = false;
        const btn = cadastroForm.querySelector('button[type="submit"]');
        if (btn && typeof window.showLoading !== 'undefined') {
          window.showLoading(btn, false);
        }
      }, 600);
    }
  });

  // Carregar classes de frota para o cadastro
  async function loadClassesFrotaParaCadastro(cadastroId) {
    try {
      const response = await fetch(`/api/cadastro-classes/${cadastroId}`, {
        headers: getAuthHeaders()
      });
      const classes = await response.json();

      const classesList = document.getElementById('classesFrotaList');
      if (!classesList) {
        console.error('Elemento classesFrotaList não encontrado');
        return;
      }

      // Garantir que existe o container .classes-grid
      let classesGrid = document.querySelector('#classesFrotaList .classes-grid');
      if (!classesGrid) {
        classesGrid = document.createElement('div');
        classesGrid.className = 'classes-grid';
        classesList.innerHTML = '';
        classesList.appendChild(classesGrid);
      }

      if (!classes || classes.length === 0) {
        classesGrid.innerHTML = '<p class="empty">Nenhuma classe de frota encontrada.</p>';
        return;
      }

      // Renderizar classes em grid de 4 colunas
      classesGrid.innerHTML = classes.map(classe => `
        <div class="classe-item">
          <input type="checkbox" 
                id="classe-${classe.CDCLASSEFROTA}" 
                data-classe-id="${classe.CDCLASSEFROTA}"
                ${classe.FGACTIVE === 'S' ? 'checked' : ''}>
          <div>
            <label for="classe-${classe.CDCLASSEFROTA}">${classe.DSCLASSEFROTA}</label>
            <div class="classe-info">
              Código: ${classe.CDCLASSEFROTA} | Status: ${classe.FGACTIVE === 'S' ? 'Ativa' : 'Inativa'}
            </div>
          </div>
        </div>
      `).join('');

      // Remover event listeners anteriores e adicionar novo
      const btnSalvar = document.getElementById('btnSalvarClasses');
      if (btnSalvar) {
        // Clonar o botão para remover listeners antigos
        const newBtn = btnSalvar.cloneNode(true);
        btnSalvar.parentNode.replaceChild(newBtn, btnSalvar);
        newBtn.addEventListener('click', () => {
          saveClassesFrota(cadastroId);
        });
      }

      // Adicionar event listeners para selecionar/desmarcar todos
      const btnSelecionarTodos = document.getElementById('btnSelecionarTodos');
      const btnDesmarcarTodos = document.getElementById('btnDesmarcarTodos');
      
      if (btnSelecionarTodos) {
        // Remover listeners anteriores
        const newBtnSelecionar = btnSelecionarTodos.cloneNode(true);
        btnSelecionarTodos.parentNode.replaceChild(newBtnSelecionar, btnSelecionarTodos);
        newBtnSelecionar.addEventListener('click', () => {
          const checkboxes = document.querySelectorAll('#classesFrotaList input[type="checkbox"]');
          checkboxes.forEach(checkbox => {
            checkbox.checked = true;
          });
          showMessage(`${checkboxes.length} classe(s) selecionada(s).`, 'success');
        });
      }
      
      if (btnDesmarcarTodos) {
        // Remover listeners anteriores
        const newBtnDesmarcar = btnDesmarcarTodos.cloneNode(true);
        btnDesmarcarTodos.parentNode.replaceChild(newBtnDesmarcar, btnDesmarcarTodos);
        newBtnDesmarcar.addEventListener('click', () => {
          const checkboxes = document.querySelectorAll('#classesFrotaList input[type="checkbox"]');
          checkboxes.forEach(checkbox => {
            checkbox.checked = false;
          });
          showMessage('Todas as classes foram desmarcadas.', 'success');
        });
      }

    } catch (err) {
      console.error('Erro ao carregar classes de frota:', err);
      showMessage('Erro ao carregar classes de frota.', 'error');
    }
  }

  // Salvar classes de frota
  async function saveClassesFrota(cadastroId) {
    try {
      const checkboxes = document.querySelectorAll('#classesFrotaList input[type="checkbox"]');
      const classesAtualizadas = [];
      
      checkboxes.forEach(checkbox => {
        classesAtualizadas.push({
          CDCLASSEFROTA: parseInt(checkbox.dataset.classeId),
          FGACTIVE: checkbox.checked ? 'S' : 'N'
        });
      });

      const response = await fetch(`/api/cadastro-classes/${cadastroId}`, {
        method: 'PUT',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ classes: classesAtualizadas })
      });

      const data = await response.json();
      if (response.ok) {
        showMessage(data.message || 'Classes de frota salvas com sucesso!', 'success');
        showTab('dados');
      } else {
        showMessage(data.error || 'Erro ao salvar classes.', 'error');
      }
    } catch (err) {
      console.error('Erro ao salvar classes de frota:', err);
      showMessage('Erro de conexão ao salvar classes.', 'error');
    }
  }

  // Eventos — delegação no document para o filtro funcionar mesmo quando o HTML é injetado depois (dashboard)
  document.addEventListener('submit', function handleFiltroSubmit(e) {
    if (e.target && e.target.id === 'filtroForm') {
      e.preventDefault();
      applyFilters('grid');
    }
  });

  document.getElementById('btnLimparFiltros')?.addEventListener('click', () => {
    document.getElementById('filtroCodigo').value = '';
    document.getElementById('filtroCGCCPF').value = '';
    document.getElementById('filtroRazaoSocial').value = '';
    document.getElementById('filtroTransportador').value = '';
    document.getElementById('filtroTipoPessoa').value = '';
    document.getElementById('filtroEstado').value = '';
    document.getElementById('filtroCidade').value = '';
    document.getElementById('filtroCelular').value = '';
    document.getElementById('filtroEmail').value = '';
document.getElementById('filtroRastreado').value = '';
      document.getElementById('filtroSituacao').value = '';
      document.getElementById('filtroTipoCadastro').value = '';
      const filtroStatusAprovacaoEl = document.getElementById('filtroStatusAprovacao');
      if (filtroStatusAprovacaoEl) filtroStatusAprovacaoEl.value = '';
  });

  document.getElementById('btnVoltarFiltros')?.addEventListener('click', async () => await showTab('filtros'));
  document.getElementById('btnNovoRegistro')?.addEventListener('click', () => {
    aplicarModoConsultaBolsao(false, false);
    const avisoBolsaoNovo = document.getElementById('avisoBolsaoCadastro');
    if (avisoBolsaoNovo) { avisoBolsaoNovo.style.display = 'none'; avisoBolsaoNovo.textContent = ''; }
    cadastroForm?.reset();
    document.getElementById('cadastroId').value = '';
    document.getElementById('cadastroCodigo').value = '';
    document.getElementById('cadastroCodigoCidade').value = '';
    ['chkO','chkP','chkM','chkT','chkA','chkG','chkC','chkE','chkU','chkL','chkB'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    const divTransportador = document.getElementById('divTransportador');
    if (divTransportador) divTransportador.style.display = 'none';
    const divDestinoPreferido = document.getElementById('divDestinoPreferido');
    if (divDestinoPreferido) divDestinoPreferido.style.display = 'none';
    const divSenhaMotorista = document.getElementById('divSenhaMotorista');
    if (divSenhaMotorista) divSenhaMotorista.style.display = 'none';
    ultimoCadastroCarregado = null;
    atualizarAnexosMotoristaTorre(null);
    limparVeiculosMotoristaAppTorre();
    const divBlocoTipoTransporteBr = document.getElementById('divBlocoTipoTransporteBr');
    if (divBlocoTipoTransporteBr) divBlocoTipoTransporteBr.style.display = 'none';
    const selTipoBr = document.getElementById('cadastroTipoTransporteBr');
    if (selTipoBr) selTipoBr.value = '';
    const msgSenha = document.getElementById('msgSenhaMotorista');
    if (msgSenha) { msgSenha.textContent = ''; msgSenha.style.display = 'none'; }
    const msgStatusAprovacao = document.getElementById('msgStatusAprovacao');
    if (msgStatusAprovacao) { msgStatusAprovacao.textContent = ''; msgStatusAprovacao.style.display = 'none'; }
    atualizarVisibilidadeLocaisPreferidos();
    atualizarVisibilidadeTipoTransporteBr({ clearWhenHidden: true });
    const formTitleTextNovo = document.getElementById('formTitleText');
    if (formTitleTextNovo) formTitleTextNovo.textContent = t('web.modulos.cadastroGeral.novoCadastro');
    showTab('dados');
  });
  document.getElementById('btnCancelar')?.addEventListener('click', () => showTab('grid'));
  
  // Event listeners para botões do Grid
  document.getElementById('btnVoltarGrid')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    
    // Forçar mudança para aba de filtros DIRETAMENTE, sem depender de showTab
    const tabBtn = document.querySelector('.tab-btn[data-tab="filtros"]');
    const tabContent = document.getElementById('tab-filtros');
    if (tabContent && tabBtn) {
      const container = tabContent.closest('[class*="-container"]') || tabContent.parentElement;
      if (container) {
        container.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
        container.querySelectorAll('.tab-content').forEach(content => {
          content.classList.remove('active');
          content.style.display = 'none';
        });
      }
      tabBtn.classList.add('active');
      tabContent.classList.add('active');
      tabContent.style.display = 'block';
    }
    
    // Carregar estados de forma assíncrona (não bloqueia a mudança de aba)
    setTimeout(async () => {
      try {
        const filtroEstado = document.getElementById('filtroEstado');
        const cadastroEstado = document.getElementById('cadastroEstado');
        if ((filtroEstado && filtroEstado.options.length <= 1) || 
            (cadastroEstado && cadastroEstado.options.length <= 1)) {
          await loadEstados();
        }
      } catch (err) {
        // Ignorar erros no carregamento de estados
        console.warn('[Cadastros] Aviso ao carregar estados:', err);
      }
    }, 100);
  });
  document.getElementById('btnNovoRegistroGrid')?.addEventListener('click', () => {
    aplicarModoConsultaBolsao(false, false);
    const avisoBolsaoGrid = document.getElementById('avisoBolsaoCadastro');
    if (avisoBolsaoGrid) { avisoBolsaoGrid.style.display = 'none'; avisoBolsaoGrid.textContent = ''; }
    cadastroForm?.reset();
    document.getElementById('cadastroId').value = '';
    document.getElementById('cadastroCodigo').value = '';
    document.getElementById('cadastroCodigoCidade').value = '';
    ['chkO','chkP','chkM','chkT','chkA','chkG','chkC','chkE','chkU','chkL','chkB'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    const divTransportador = document.getElementById('divTransportador');
    if (divTransportador) divTransportador.style.display = 'none';
    const divDestinoPreferido = document.getElementById('divDestinoPreferido');
    if (divDestinoPreferido) divDestinoPreferido.style.display = 'none';
    const divSenhaMotorista = document.getElementById('divSenhaMotorista');
    if (divSenhaMotorista) divSenhaMotorista.style.display = 'none';
    ultimoCadastroCarregado = null;
    atualizarAnexosMotoristaTorre(null);
    limparVeiculosMotoristaAppTorre();
    const divBlocoTipoTransporteBrGrid = document.getElementById('divBlocoTipoTransporteBr');
    if (divBlocoTipoTransporteBrGrid) divBlocoTipoTransporteBrGrid.style.display = 'none';
    const selTipoBrGrid = document.getElementById('cadastroTipoTransporteBr');
    if (selTipoBrGrid) selTipoBrGrid.value = '';
    const msgSenha = document.getElementById('msgSenhaMotorista');
    if (msgSenha) { msgSenha.textContent = ''; msgSenha.style.display = 'none'; }
    const msgStatusAprovacao = document.getElementById('msgStatusAprovacao');
    if (msgStatusAprovacao) { msgStatusAprovacao.textContent = ''; msgStatusAprovacao.style.display = 'none'; }
    atualizarVisibilidadeLocaisPreferidos();
    atualizarVisibilidadeTipoTransporteBr({ clearWhenHidden: true });
    const formTitleTextGrid = document.getElementById('formTitleText');
    if (formTitleTextGrid) formTitleTextGrid.textContent = t('web.modulos.cadastroGeral.novoCadastro');
    showTab('dados');
  });

  // Aplicar status de aprovação do motorista (admin) — delegação no form para garantir que funcione após carregamento dinâmico
  (cadastroForm || document.body).addEventListener('click', async (e) => {
    if (e.target.id !== 'btnAplicarStatusAprovacao') return;
    e.preventDefault();
    const cdCadastro = document.getElementById('cadastroId')?.value?.trim();
    const selectStatus = document.getElementById('statusAprovacaoMotorista');
    const status = selectStatus?.value || 'P';
    const msgEl = document.getElementById('msgStatusAprovacao');
    function showMsg(text, type) {
      if (!msgEl) return;
      msgEl.textContent = text;
      msgEl.className = 'message ' + (type === 'error' ? 'error' : type === 'success' ? 'success' : 'info');
      msgEl.style.display = 'block';
    }
    if (!cdCadastro) {
      showMsg('Selecione um cadastro para edição antes de aplicar o status.', 'error');
      return;
    }
    try {
      const response = await fetch('/api/motorista/aprovar-admin', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ cdCadastro: Number(cdCadastro), status })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        showMsg(data.message || 'Status de aprovação atualizado.', 'success');
        document.dispatchEvent(new CustomEvent('motoristas-pendentes-contador-atualizado'));
      } else {
        showMsg(data.error || 'Erro ao atualizar status.', 'error');
      }
    } catch (err) {
      console.error('Aprovar motorista:', err);
      showMsg('Erro de conexão ao atualizar status.', 'error');
    }
  });

  // Definir senha do app motorista (admin)
  document.getElementById('btnDefinirSenhaMotorista')?.addEventListener('click', async () => {
    const cdCadastro = document.getElementById('cadastroId')?.value?.trim();
    const inputSenha = document.getElementById('novaSenhaMotorista');
    const novaSenha = inputSenha?.value?.trim() || '';
    const msgEl = document.getElementById('msgSenhaMotorista');
    function showMsg(text, type) {
      if (!msgEl) return;
      msgEl.textContent = text;
      msgEl.className = 'message ' + (type === 'error' ? 'error' : type === 'success' ? 'success' : 'info');
      msgEl.style.display = 'block';
    }
    if (!cdCadastro) {
      showMsg('Selecione um cadastro para edição antes de definir a senha.', 'error');
      return;
    }
    if (novaSenha.length < 6) {
      showMsg('A senha deve ter no mínimo 6 caracteres.', 'error');
      return;
    }
    try {
      const response = await fetch('/api/motorista/definir-senha-admin', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ cdCadastro: Number(cdCadastro), novaSenha })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        showMsg('Senha definida com sucesso. O motorista já pode usar no app.', 'success');
        if (inputSenha) inputSenha.value = '';
      } else {
        showMsg(data.error || 'Erro ao definir senha.', 'error');
      }
    } catch (err) {
      console.error('Definir senha motorista:', err);
      showMsg('Erro de conexão ao definir senha.', 'error');
    }
  });

  function textoRelatorioPlanilha(rel) {
    const linhas = [];
    linhas.push(`Criados: ${rel.criados || 0}. Atualizados: ${rel.atualizados || 0}. Veículos: ${rel.veiculos || 0}. Exemplo ignorado: ${rel.ignorados || 0}.`);
    const lista = (rotulo, itens) => {
      (itens || []).forEach((item) => {
        linhas.push(`${rotulo} ${item.aba || ''} linha ${item.linha}: ${item.motivo}`);
      });
    };
    lista('Aviso —', rel.avisos);
    lista('Erro —', rel.erros);
    return linhas.join('\n');
  }

  document.getElementById('btnModeloMotorista')?.addEventListener('click', async () => {
    const painel = document.getElementById('resultadoImportMotorista');
    try {
      showLoadingOverlay('Baixando modelo', 'Gerando a planilha de motoristas...');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const resp = await fetch('/api/cadastros-gerais/modelo-planilha-motoristas', { headers: getAuthHeaders() });
      if (!resp.ok) throw new Error('Não foi possível baixar o modelo.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'modelo-motoristas.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (painel) {
        painel.style.display = 'block';
        painel.className = 'message info';
        painel.textContent = 'Modelo baixado. Apague a linha de exemplo, preencha e use Importar.';
      }
    } catch (e) {
      if (painel) {
        painel.style.display = 'block';
        painel.className = 'message error';
        painel.textContent = e.message || 'Erro ao baixar o modelo.';
      }
    } finally {
      hideLoadingOverlay();
    }
  });

  document.getElementById('btnImportarMotorista')?.addEventListener('click', () => {
    const input = document.getElementById('arquivoPlanilhaMotorista');
    if (input) {
      input.value = '';
      input.click();
    }
  });

  document.getElementById('btnLinkMotorista')?.addEventListener('click', async () => {
    let tenant = 'default';
    try {
      const u = JSON.parse(localStorage.getItem('user') || '{}');
      if (u.tenantId) tenant = String(u.tenantId).trim();
    } catch (_) {}
    const url = location.origin + '/motorista/pages/cadastro.html?empresa=' + encodeURIComponent(tenant);
    let copiou = false;
    try {
      await navigator.clipboard.writeText(url);
      copiou = true;
    } catch (_) {}
    const painel = document.getElementById('resultadoImportMotorista');
    if (painel) {
      painel.style.display = 'block';
      painel.className = 'message info';
      painel.textContent = (copiou ? 'Link copiado. ' : 'Copie o link: ') + url + ' Quem abrir este endereço entra na sua empresa, inativo, até você liberar.';
    }
  });

  document.getElementById('arquivoPlanilhaMotorista')?.addEventListener('change', async (ev) => {
    const arquivo = ev.target.files && ev.target.files[0];
    const painel = document.getElementById('resultadoImportMotorista');
    if (!arquivo) return;
    try {
      showLoadingOverlay('Importando motoristas', 'Lendo a planilha e gravando só o que veio preenchido...');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const fd = new FormData();
      fd.append('file', arquivo);
      const resp = await fetch('/api/cadastros-gerais/importar-planilha-motoristas', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: fd,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || 'Não foi possível importar a planilha.');
      if (painel) {
        painel.style.display = 'block';
        painel.className = (data.erros && data.erros.length) ? 'message error' : 'message success';
        painel.textContent = textoRelatorioPlanilha(data);
      }
    } catch (e) {
      if (painel) {
        painel.style.display = 'block';
        painel.className = 'message error';
        painel.textContent = e.message || 'Erro ao importar.';
      }
    } finally {
      hideLoadingOverlay();
    }
  });

  // Exportar para Excel
  document.getElementById('btnExportarExcel')?.addEventListener('click', async () => {
    try {
      // Mostrar mensagem de carregamento
      showMessage('Gerando arquivo Excel...', 'info');
      
      // Coletar os mesmos filtros aplicados
      const params = new URLSearchParams();
      const codigo = document.getElementById('filtroCodigo')?.value;
      const cgccpf = document.getElementById('filtroCGCCPF')?.value;
      const razaoSocial = document.getElementById('filtroRazaoSocial')?.value;
      const transportador = document.getElementById('filtroTransportador')?.value;
      const tipoPessoa = document.getElementById('filtroTipoPessoa')?.value;
      const estado = document.getElementById('filtroEstado')?.value;
      const cidade = document.getElementById('filtroCidade')?.value;
      const celular = document.getElementById('filtroCelular')?.value;
      const email = document.getElementById('filtroEmail')?.value;
      const situacao = document.getElementById('filtroSituacao')?.value;
      const tipoCadastro = document.getElementById('filtroTipoCadastro')?.value;
      
      if (codigo) params.append('codigo', codigo);
      if (cgccpf) {
        const cgccpfRaw = cgccpf.replace(/\D/g, '');
        if (cgccpfRaw && cgccpfRaw.length > 0) {
          const cgccpfCompleto = cgccpfRaw.length <= 11 
            ? cgccpfRaw.padStart(11, '0') 
            : cgccpfRaw.padStart(14, '0');
          params.append('cgccpf', cgccpfCompleto);
        }
      }
      if (razaoSocial) params.append('razaoSocial', razaoSocial);
      if (transportador) params.append('transportador', transportador);
      if (tipoPessoa) params.append('tipoPessoa', tipoPessoa);
      if (estado) params.append('cidadeEstado', estado);
      if (cidade) params.append('cidadeNome', cidade);
      if (celular) params.append('celular', celular.replace(/\D/g, ''));
      if (email) params.append('email', email);
      if (situacao) params.append('situacao', situacao);
      if (tipoCadastro) params.append('tipoCadastro', tipoCadastro);
      const rastreado = document.getElementById('filtroRastreado')?.value;
      if (rastreado) params.append('rastreado', rastreado);
      
      // Fazer requisição para exportar
      const response = await fetch(`/api/cadastros-gerais/exportar-excel?${params.toString()}`);
      
      if (!response.ok) {
        throw new Error('Erro ao gerar arquivo Excel');
      }
      
      // Obter o blob do arquivo
      const blob = await response.blob();
      
      // Criar link de download
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `cadastros-gerais-${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      
      showMessage('Arquivo Excel gerado com sucesso!', 'success');
    } catch (err) {
      console.error('Erro ao exportar para Excel:', err);
      showMessage('Erro ao exportar para Excel. Tente novamente.', 'error');
    }
  });

  function pickEe(row, k) {
    if (!row) return null;
    const low = k.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(row, k)) return row[k];
    if (Object.prototype.hasOwnProperty.call(row, low)) return row[low];
    return null;
  }
  function limparFormularioEndEntrega() {
    const tit = document.getElementById('eeFormTitulo');
    if (tit) tit.textContent = 'Novo ponto de entrega';
    const hid = document.getElementById('eeEditId');
    if (hid) hid.value = '';
    ['eeDsPonto', 'eeUf', 'eeCep', 'eeLogradouro', 'eeNumero', 'eeComplemento', 'eeCoordenadas', 'eeNrRota'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const eeCdCidade = document.getElementById('eeCdCidade');
    if (eeCdCidade) eeCdCidade.innerHTML = '<option value="">Selecione a UF primeiro</option>';
    setEeUfHint('', false);
  }
  async function carregarListaEnderecosEntrega(cadastroId) {
    const tbody = document.getElementById('eeTabelaBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="9">Carregando...</td></tr>';
    try {
      const r = await fetch('/api/cadastros-gerais/' + encodeURIComponent(cadastroId) + '/enderecos-entrega', {
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const data = await r.json().catch(function () {
        return [];
      });
      if (!r.ok) {
        tbody.innerHTML =
          '<tr><td colspan="9" class="empty">' + (data && data.error ? String(data.error) : 'Erro ao listar endereços.') + '</td></tr>';
        return;
      }
      const rows = Array.isArray(data) ? data : [];
      window.__eeUltimaLista = rows;
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty">Nenhum ponto de entrega cadastrado.</td></tr>';
        return;
      }
      function escCell(s) {
        return String(s == null ? '' : s)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }
      function escAttr(s) {
        return escCell(s).replace(/"/g, '&quot;');
      }
      function fmtCep(cep) {
        const d = String(cep == null ? '' : cep).replace(/\D/g, '');
        if (d.length !== 8) return escCell(cep || '');
        return d.replace(/(\d{5})(\d{3})/, '$1-$2');
      }
      /** Lat/lon em duas linhas + decimais curtos; valor completo no title (tooltip). */
      function fmtLlHtml(lat, lon) {
        if (lat == null || lon == null) return escCell('-');
        const full = String(lat).trim() + ', ' + String(lon).trim();
        const na = parseFloat(lat);
        const nb = parseFloat(lon);
        if (!Number.isFinite(na) || !Number.isFinite(nb)) {
          return '<span class="ee-ll-pair" title="' + escAttr(full) + '">' + escCell(full) + '</span>';
        }
        const a = na.toFixed(6);
        const b = nb.toFixed(6);
        return (
          '<span class="ee-ll-pair" title="' +
          escAttr(full) +
          '">' +
          '<span class="ee-ll-line">' +
          escCell(a) +
          '</span>' +
          '<span class="ee-ll-line">' +
          escCell(b) +
          '</span>' +
          '</span>'
        );
      }
      tbody.innerHTML = rows
        .map(function (row) {
          const cd = pickEe(row, 'CD_ENDERECO_ENTREGA');
          const lat = pickEe(row, 'LATITUDE');
          const lon = pickEe(row, 'LONGITUDE');
          const nrRota = pickEe(row, 'NR_ROTA');
          const stComp = String(pickEe(row, 'ST_COMPLETUDE') || '').toUpperCase();
          const rotaHtml =
            nrRota != null && nrRota !== ''
              ? escCell(String(nrRota))
              : '<span class="ee-rota-ausente" title="Sem rota — romaneio de separação não exibirá [ Rota de Entrega ]">—</span>';
          const rascunhoBadge =
            stComp === 'RASCUNHO'
              ? ' <span class="ee-badge-rascunho" title="Criado na importação NF-e — complete rota e coordenadas">Rascunho</span>'
              : '';
          return (
            '<tr>' +
            '<td class="ee-cell-ponto">' + escCell(pickEe(row, 'DS_PONTO_ENTREGA')) + rascunhoBadge + '</td>' +
            '<td class="ee-cell-uf"><span>' + escCell(pickEe(row, 'UF_ENTREGA')) + '</span></td>' +
            '<td class="ee-cell-mun" title="' + escAttr(pickEe(row, 'NM_MUNICIPIO')) + '">' + escCell(pickEe(row, 'NM_MUNICIPIO')) + '</td>' +
            '<td class="ee-cell-cep">' + fmtCep(pickEe(row, 'CEP')) + '</td>' +
            '<td class="ee-cell-log">' + escCell(pickEe(row, 'LOGRADOURO')) + '</td>' +
            '<td class="ee-cell-num">' + escCell(pickEe(row, 'NUMERO')) + '</td>' +
            '<td class="ee-cell-rota">' + rotaHtml + '</td>' +
            '<td class="ee-cell-ll">' + fmtLlHtml(lat, lon) + '</td>' +
            '<td class="ee-cell-acoes"><button type="button" class="btn btn-small btn-secondary btn-ee-edit" data-cd="' +
            encodeURIComponent(String(cd)) +
            '"><i class="bx bx-edit"></i> Editar</button> <button type="button" class="btn btn-small btn-remove btn-ee-del" data-cd="' +
            encodeURIComponent(String(cd)) +
            '"><i class="bx bx-trash"></i> Inativar</button></td>' +
            '</tr>'
          );
        })
        .join('');
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty">Erro de conexão.</td></tr>';
    }
  }
  function preencherEdicaoEndEntrega(cd) {
    const rows = window.__eeUltimaLista || [];
    const row = rows.find(function (x) {
      return String(pickEe(x, 'CD_ENDERECO_ENTREGA')) === String(cd);
    });
    if (!row) {
      showMessage('Linha não encontrada na lista. Atualize a aba.', 'error');
      return;
    }
    const tit = document.getElementById('eeFormTitulo');
    if (tit) tit.textContent = 'Editar ponto de entrega';
    document.getElementById('eeEditId').value = String(pickEe(row, 'CD_ENDERECO_ENTREGA'));
    document.getElementById('eeDsPonto').value = pickEe(row, 'DS_PONTO_ENTREGA') || '';
    const ufEntrega = (pickEe(row, 'UF_ENTREGA') || '').toString().trim().toUpperCase();
    const cdCidadeEntrega = pickEe(row, 'CDCIDADE');
    const nmMunicipioEntrega = pickEe(row, 'NM_MUNICIPIO') || '';
    document.getElementById('eeUf').value = ufEntrega;
    loadCidadesEndEntregaPorUf(ufEntrega, cdCidadeEntrega != null ? String(cdCidadeEntrega) : '', nmMunicipioEntrega);
    document.getElementById('eeCep').value = pickEe(row, 'CEP') || '';
    document.getElementById('eeLogradouro').value = pickEe(row, 'LOGRADOURO') || '';
    document.getElementById('eeNumero').value = pickEe(row, 'NUMERO') || '';
    document.getElementById('eeComplemento').value = pickEe(row, 'COMPLEMENTO') || '';
    const lat = pickEe(row, 'LATITUDE');
    const lon = pickEe(row, 'LONGITUDE');
    document.getElementById('eeCoordenadas').value =
      lat != null && lon != null ? String(lat).trim() + ', ' + String(lon).trim() : '';
    const nr = pickEe(row, 'NR_ROTA');
    document.getElementById('eeNrRota').value = nr != null && nr !== '' ? String(nr) : '';
    document.getElementById('eeDsPonto')?.focus();
  }
  
  // Eventos de abas
  tabs.forEach(btn => {
    btn.addEventListener('click', async () => {
      const tabId = btn.getAttribute('data-tab');
      
      // Se for a aba "classes", executar a mesma lógica do botão "Gerenciar Classes"
      if (tabId === 'classes') {
        if (!temAbasFrotaValidadesLocaisNoForm()) {
          showMessage('Classes Frota está disponível quando o cadastro for Motorista, Transportador, Agente/Parceiro ou Grupo de Divulgação.', 'error');
          return;
        }
        const cadastroId = document.getElementById('cadastroId')?.value;
        if (!cadastroId) {
          showMessage('Salve o cadastro antes de gerenciar as classes.', 'error');
          return;
        }
        loadClassesFrotaParaCadastro(cadastroId);
        await showTab('classes');
      } else if (tabId === 'validades') {
        if (!temAbasFrotaValidadesLocaisNoForm()) {
          showMessage('Validades estão disponíveis quando o cadastro for Motorista, Transportador, Agente/Parceiro ou Grupo de Divulgação.', 'error');
          return;
        }
        const cadastroId = document.getElementById('cadastroId')?.value;
        const tpCadastro = obterTipoCadastro();
        if (!cadastroId) {
          showMessage('Selecione um cadastro antes de gerenciar validades.', 'error');
          return;
        }
        await showTab('validades');
        setTimeout(() => {
          inicializarAbaValidades();
        }, 100);
      } else if (tabId === ABA_ANEXOS_MOTORISTA) {
        const chkM = document.getElementById('chkM');
        if (!chkM || !chkM.checked) {
          showMessage(
            t('web.modulos.cadastroGeral.anexosSoMotorista') || 'Anexos do app estão disponíveis apenas para cadastro como motorista.',
            'error'
          );
          return;
        }
        const idCad = document.getElementById('cadastroId')?.value?.trim();
        if (!idCad) {
          showMessage(
            t('web.modulos.cadastroGeral.anexosSalvarPrimeiro') || 'Salve o cadastro antes de gerenciar anexos.',
            'error'
          );
          return;
        }
        await showTab(ABA_ANEXOS_MOTORISTA);
        try {
          const base =
            typeof window.corrigirUrl === 'function' ? window.corrigirUrl.bind(window) : function (u) {
              return u;
            };
          const r = await fetch(base('/api/cadastros-gerais/' + encodeURIComponent(idCad)), { headers: getAuthHeaders() });
          if (r.ok) {
            const j = await r.json();
            atualizarAnexosMotoristaTorre(j);
          }
        } catch (_e) {}
      } else if (tabId === ABA_VEICULOS_MOTORISTA) {
        const chkM = document.getElementById('chkM');
        if (!chkM || !chkM.checked) {
          showMessage(
            t('web.modulos.cadastroGeral.veiculosTabSoMotorista') ||
              'Veículos do app estão disponíveis apenas para cadastro como motorista.',
            'error'
          );
          return;
        }
        const idCad = document.getElementById('cadastroId')?.value?.trim();
        if (!idCad) {
          showMessage(
            t('web.modulos.cadastroGeral.veiculosTabSalvarPrimeiro') ||
              t('web.modulos.cadastroGeral.anexosSalvarPrimeiro') ||
              'Salve o cadastro antes de gerenciar veículos.',
            'error'
          );
          return;
        }
        await showTab(ABA_VEICULOS_MOTORISTA);
        await carregarVeiculosMotoristaAppTorre(idCad);
      } else if (tabId === 'enderecos-entrega') {
        const cadastroId = document.getElementById('cadastroId')?.value?.trim();
        const tp = document.getElementById('cadastroTipoPessoa')?.value;
        if (!document.getElementById('chkE')?.checked) {
          showMessage('Endereços de entrega ficam disponíveis quando o cadastro é Cliente.', 'error');
          return;
        }
        if (tp !== 'J') {
          showMessage('Endereços de entrega ficam disponíveis para Pessoa Jurídica.', 'error');
          return;
        }
        if (!cadastroId) {
          showMessage('Salve o cadastro antes de cadastrar endereços de entrega.', 'error');
          return;
        }
        await carregarListaEnderecosEntrega(cadastroId);
        await showTab('enderecos-entrega');
      } else {
        await showTab(tabId);
      }
    });
  });

  document.getElementById('btnVoltarDadosAnexosMotorista')?.addEventListener('click', function () {
    showTab('dados').catch(function () {});
  });

  document.getElementById('btnVoltarDadosVeiculosMotorista')?.addEventListener('click', function () {
    showTab('dados').catch(function () {});
  });

  (function wireTorreAnexosMotorista() {
    const wrapAnexos = document.getElementById('divAnexosMotoristaAppTorre');
    if (!wrapAnexos) return;
    wrapAnexos.addEventListener('click', function (ev) {
      const sub = ev.target.closest && ev.target.closest('.btn-torre-anexo-subst');
      if (sub) {
        const tipo = sub.getAttribute('data-anexo-tipo');
        const wrapBloco = sub.closest('.torre-anexo-bloco-wrap');
        const inp = wrapBloco && wrapBloco.querySelector('input.torre-anexo-file');
        if (inp) inp.click();
        return;
      }
      const excl = ev.target.closest && ev.target.closest('.btn-torre-anexo-excl');
      if (excl) {
        if (excl.disabled) return;
        const tipo = excl.getAttribute('data-anexo-tipo');
        if (tipo) torreExcluirAnexoMotorista(tipo);
      }
    });
    wrapAnexos.addEventListener('change', function (ev) {
      const inp = ev.target;
      if (!inp || !inp.classList || !inp.classList.contains('torre-anexo-file')) return;
      const f = inp.files && inp.files[0];
      inp.value = '';
      if (!f) return;
      const tipo = inp.getAttribute('data-anexo-tipo');
      if (tipo) torreUploadAnexoMotorista(tipo, f);
    });
  })();

  document.getElementById('btnVoltarDadosEndEntrega')?.addEventListener('click', function () {
    showTab('dados').catch(function () {});
  });
  document.getElementById('btnEeLimpar')?.addEventListener('click', limparFormularioEndEntrega);
  document.getElementById('eeUf')?.addEventListener('input', function () {
    let uf = (this.value || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (uf.length > 2) uf = uf.slice(0, 2);
    this.value = uf;
    if (!uf) {
      const eeCdCidade = document.getElementById('eeCdCidade');
      if (eeCdCidade) eeCdCidade.innerHTML = '<option value="">Selecione a UF primeiro</option>';
      setEeUfHint('', false);
      return;
    }
    if (uf.length < 2) {
      setEeUfHint('Informe a UF com 2 letras (ex.: SC).', true);
      return;
    }
    loadCidadesEndEntregaPorUf(uf);
  });
  document.getElementById('eeUf')?.addEventListener('change', function () {
    const uf = (this.value || '').trim().toUpperCase();
    this.value = uf;
    loadCidadesEndEntregaPorUf(uf);
  });
  document.getElementById('eeTabelaBody')?.addEventListener('click', async function (ev) {
    const btn = ev.target.closest('.btn-ee-edit, .btn-ee-del');
    if (!btn) return;
    const cd = btn.getAttribute('data-cd');
    if (!cd) return;
    const cadastroId = document.getElementById('cadastroId')?.value?.trim();
    if (!cadastroId) return;
    if (btn.classList.contains('btn-ee-edit')) {
      preencherEdicaoEndEntrega(decodeURIComponent(cd));
      return;
    }
    if (btn.classList.contains('btn-ee-del')) {
      const msgInativar = 'Inativar este ponto de entrega? Ele deixará de aparecer na lista ativa.';
      const confirmadoInativar = await confirmarAcaoPadrao(msgInativar, { danger: true, confirmText: 'Inativar' });
      if (!confirmadoInativar) return;
      fetch(
        '/api/cadastros-gerais/' + encodeURIComponent(cadastroId) + '/enderecos-entrega/' + encodeURIComponent(cd),
        { method: 'DELETE', headers: getAuthHeaders(), credentials: 'include' }
      )
        .then(function (r) {
          return r.json().then(function (body) {
            if (!r.ok) throw new Error(body.error || 'HTTP ' + r.status);
            return body;
          });
        })
        .then(function () {
          showMessage('Ponto inativado.', 'success');
          limparFormularioEndEntrega();
          return carregarListaEnderecosEntrega(cadastroId);
        })
        .catch(function (err) {
          showMessage(err.message || 'Erro ao inativar.', 'error');
        });
    }
  });
  document.getElementById('btnEeSalvar')?.addEventListener('click', function () {
    const cadastroId = document.getElementById('cadastroId')?.value?.trim();
    if (!cadastroId) {
      showMessage('Salve o cadastro antes.', 'error');
      return;
    }
    const eeCdCidadeEl = document.getElementById('eeCdCidade');
    const eeCdCidade = (eeCdCidadeEl?.value || '').trim();
    const eeNmMunicipio = eeCdCidadeEl?.selectedOptions?.[0]?.textContent?.trim() || '';
    if (!eeCdCidade || !eeNmMunicipio || eeNmMunicipio.toLowerCase().includes('selecione')) {
      showMessage('Selecione o município da UF informada.', 'error');
      return;
    }
    const body = {
      DS_PONTO_ENTREGA: (document.getElementById('eeDsPonto')?.value || '').trim(),
      UF_ENTREGA: (document.getElementById('eeUf')?.value || '').trim().toUpperCase(),
      NM_MUNICIPIO: eeNmMunicipio,
      CDCIDADE: eeCdCidade ? parseInt(eeCdCidade, 10) : null,
      CEP: (document.getElementById('eeCep')?.value || '').replace(/\D/g, ''),
      LOGRADOURO: (document.getElementById('eeLogradouro')?.value || '').trim(),
      NUMERO: (document.getElementById('eeNumero')?.value || '').trim(),
      COMPLEMENTO: (document.getElementById('eeComplemento')?.value || '').trim(),
      COORDENADAS: (document.getElementById('eeCoordenadas')?.value || '').trim(),
    };
    const nr = (document.getElementById('eeNrRota')?.value || '').trim();
    if (nr) body.NR_ROTA = parseInt(nr, 10);
    const editId = (document.getElementById('eeEditId')?.value || '').trim();
    const url =
      '/api/cadastros-gerais/' +
      encodeURIComponent(cadastroId) +
      '/enderecos-entrega' +
      (editId ? '/' + encodeURIComponent(editId) : '');
    const method = editId ? 'PUT' : 'POST';
    fetch(url, {
      method: method,
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify(body),
    })
      .then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
          return j;
        });
      })
      .then(function () {
        const filaAtiva = lerFilaNfEePendentes();
        const naFila =
          filaAtiva && filaAtiva.ativo && Array.isArray(filaAtiva.itens) && filaAtiva.itens.length;
        if (naFila) {
          posSalvarEnderecoEntregaFilaNf(body, editId);
        } else {
          showMessage(editId ? 'Ponto atualizado.' : 'Ponto incluído.', 'success');
        }
        limparFormularioEndEntrega();
        return carregarListaEnderecosEntrega(cadastroId);
      })
      .catch(function (err) {
        showMessage(err.message || 'Erro ao salvar.', 'error');
      });
  });
  document.getElementById('cadastroTipoPessoa')?.addEventListener('change', function () {
    atualizarVisibilidadeLocaisPreferidos();
  });

  function valorSeVazio(id, valor) {
    const el = document.getElementById(id);
    if (!el || valor == null || String(valor).trim() === '') return;
    if (String(el.value || '').trim()) return;
    el.value = valor;
  }

  function paisCadastroBrasil() {
    const sel = document.getElementById('cadastroPais');
    if (sel && sel.value) return sel.value === 'BR';
    return !contextoCadastro || contextoCadastro.pais === 'BR';
  }

  async function aplicarEnderecoCadastro(dados) {
    if (!dados) return;
    valorSeVazio('cadastroEndereco', dados.logradouro);
    valorSeVazio('cadastroBairro', dados.bairro);
    valorSeVazio('cadastroComplemento', dados.complemento);
    if (dados.numero && /^\d+$/.test(String(dados.numero).trim())) {
      valorSeVazio('cadastroNumero', String(dados.numero).trim());
    }
    const cepEl = document.getElementById('cadastroCEP');
    if (cepEl && dados.cep && !String(cepEl.value || '').trim()) {
      cepEl.value = dados.cep;
      cepEl.dataset.ultimoCep = String(dados.cep).replace(/\D/g, '');
    }
    if (!dados.uf) return;
    const est = document.getElementById('cadastroEstado');
    if (est) est.value = dados.uf;
    await loadCidadesPorEstado(dados.uf, 'dados');
    const cidadeSelect = document.getElementById('cadastroCidade');
    const idCidade = dados.cidade && (dados.cidade.CDCIDADE != null ? dados.cidade.CDCIDADE : dados.cidade.cdcidade);
    if (idCidade && cidadeSelect && cidadeSelect.querySelector('option[value="' + idCidade + '"]')) {
      cidadeSelect.value = String(idCidade);
    } else if (cidadeSelect && dados.localidade) {
      const achou = Array.from(cidadeSelect.options).find(function (opt) {
        return opt.text.toLowerCase() === String(dados.localidade).toLowerCase();
      });
      if (achou) cidadeSelect.value = achou.value;
    }
    const cod = document.getElementById('cadastroCodigoCidade');
    if (cod && cidadeSelect) cod.value = cidadeSelect.value || '';
  }

  async function aoDocumentoCadastro(data) {
    const tipo = document.getElementById('cadastroTipoPessoa');
    if (tipo && !tipo.value && data.tipo) tipo.value = data.tipo;
    if (data.tipo === 'F') {
      showMessage(data.mensagem || 'CPF válido.', 'success');
      return;
    }
    const c = data.campos || {};
    valorSeVazio('cadastroRazaoSocial', c.razaoSocial);
    valorSeVazio('cadastroEmail', c.email);
    if (c.celular) {
      const ddi = document.getElementById('cadastroDDI');
      if (ddi && !ddi.value) ddi.value = '55';
      valorSeVazio('cadastroCelular', formatarCelular(c.celular, '55'));
    }
    await aplicarEnderecoCadastro(c);
    showMessage(data.mensagem || 'CNPJ consultado.', 'success');
  }

  (function ligarConsultaCadastro() {
    const doc = document.getElementById('cadastroCGCCPF');
    const cep = document.getElementById('cadastroCEP');
    const ee = document.getElementById('eeCep');
    let tDoc = null;
    let tEe = null;
    if (doc) {
      doc.addEventListener('input', function () {
        if (!paisCadastroBrasil()) return;
        const d = doc.value.replace(/\D/g, '');
        if (d.length !== 11 && d.length !== 14) return;
        if (doc.dataset.ultimoDoc === d) return;
        clearTimeout(tDoc);
        tDoc = setTimeout(function () {
          doc.dataset.ultimoDoc = d;
          fetch('/api/consulta/documento/' + d, { headers: getAuthHeaders() })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Documento não consultado.'); return j; }); })
            .then(aoDocumentoCadastro)
            .catch(function (e) { showMessage(e.message, 'error'); });
        }, 350);
      });
    }
    if (cep) {
      cep.addEventListener('input', function () {
        if (!paisCadastroBrasil()) return;
        const d = cep.value.replace(/\D/g, '');
        if (d.length !== 8 || cep.dataset.ultimoCep === d) return;
        cep.dataset.ultimoCep = d;
        buscarCEP();
      });
    }
    if (ee) {
      ee.addEventListener('input', function () {
        const d = ee.value.replace(/\D/g, '');
        if (d.length !== 8 || ee.dataset.ultimoCep === d) return;
        clearTimeout(tEe);
        tEe = setTimeout(function () {
          ee.dataset.ultimoCep = d;
          fetch('/api/cep/' + d, { headers: getAuthHeaders() })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'CEP não encontrado.'); return j; }); })
            .then(async function (dados) {
              valorSeVazio('eeLogradouro', dados.logradouro);
              const uf = document.getElementById('eeUf');
              if (uf && dados.uf && !uf.value.trim()) uf.value = dados.uf;
              const idCidade = dados.cidade && (dados.cidade.CDCIDADE != null ? dados.cidade.CDCIDADE : dados.cidade.cdcidade);
              await loadCidadesEndEntregaPorUf(dados.uf || (uf && uf.value), idCidade || '', dados.localidade || '');
              showMessage('CEP encontrado.', 'success');
            })
            .catch(function (e) { showMessage(e.message, 'error'); });
        }, 350);
      });
    }
  })();

  document.getElementById('btnBuscarCEP')?.addEventListener('click', buscarCEP);
  document.getElementById('btnGerenciarClasses')?.addEventListener('click', () => {
    if (!temAbasFrotaValidadesLocaisNoForm()) {
      showMessage('Classes Frota está disponível quando o cadastro for Motorista, Transportador, Agente/Parceiro ou Grupo de Divulgação.', 'error');
      return;
    }
    const cadastroId = document.getElementById('cadastroId')?.value;
    if (!cadastroId) {
      showMessage('Salve o cadastro antes de gerenciar as classes.', 'error');
      return;
    }
    loadClassesFrotaParaCadastro(cadastroId);
    showTab('classes');
  });
  document.getElementById('btnVoltarDados')?.addEventListener('click', () => {
    showTab('dados');
  });

  document.getElementById('btnVoltarDadosLocais')?.addEventListener('click', () => showTab('dados'));

  // --- Locais preferidos: lista registro a registro (País → Estado → Mesorregião, combo Origem/Destino) ---
  const NOME_PAIS = { BR: 'Brasil', PY: 'Paraguai', AR: 'Argentina', UY: 'Uruguai' };
  let listaPaisesCache = [];
  function getNomePais(sigla) {
    if (!sigla) return '';
    const p = listaPaisesCache.find(x => (x.SGPAIS || '').toString().toUpperCase() === (sigla || '').toString().toUpperCase());
    return (p && p.DSPAIS) ? p.DSPAIS : (NOME_PAIS[sigla] || sigla);
  }
  async function loadPaises() {
    const url = (typeof window.corrigirUrl === 'function' ? window.corrigirUrl('/api/paises') : '/api/paises');
    const r = await fetch(url);
    const paises = await r.json();
    if (!Array.isArray(paises)) return;
    listaPaisesCache = paises;
    const opts = paises.map(p => ({ value: (p.SGPAIS != null && p.SGPAIS !== '') ? String(p.SGPAIS).trim() : String(p.CDPAIS), label: p.DSPAIS || p.SGPAIS || p.CDPAIS }));
    function preencher(selectId, primeiraOpcaoValor, primeiraOpcaoTexto) {
      const sel = document.getElementById(selectId);
      if (!sel) return;
      sel.innerHTML = '';
      const opt0 = document.createElement('option');
      opt0.value = primeiraOpcaoValor != null ? primeiraOpcaoValor : '';
      opt0.textContent = primeiraOpcaoTexto != null ? primeiraOpcaoTexto : '— Selecione —';
      sel.appendChild(opt0);
      opts.forEach(o => {
        const opt = document.createElement('option');
        opt.value = o.value;
        opt.textContent = o.label;
        sel.appendChild(opt);
      });
    }
    preencher('cadastroPais', '', 'Padrão (Configurações)');
    preencher('cadastroPaisDestinoPref', '', '—');
    preencher('locaisPais', '', '— Selecione —');
    // DDI (país do celular): opções vindas da tabela PAIS (coluna DDI). Independente do campo País.
    const ddiSel = document.getElementById('cadastroDDI');
    if (ddiSel) {
      const fallbackDDI = { BR: '55', PY: '595', AR: '54', UY: '598' };
      ddiSel.innerHTML = '<option value="">—</option>';
      paises.forEach(p => {
        const ddi = (p.DDI != null && String(p.DDI).trim() !== '') ? String(p.DDI).trim() : fallbackDDI[(p.SGPAIS || '').toUpperCase()];
        const label = p.DSPAIS || p.SGPAIS || p.CDPAIS;
        if (ddi) {
          const opt = document.createElement('option');
          opt.value = ddi;
          opt.textContent = '+' + ddi + ' ' + label;
          ddiSel.appendChild(opt);
        }
      });
    }
  }
  async function loadLocaisPreferidosEstados() {
    const sel = document.getElementById('locaisEstado');
    if (!sel) return;
    sel.innerHTML = '<option value="">Todos</option>';
    const pais = document.getElementById('locaisPais')?.value?.trim();
    if (!pais) return;
    const url = (typeof window.corrigirUrl === 'function' ? window.corrigirUrl('/api/estados') : '/api/estados');
    try {
      if (pais === 'BR') {
        const r = await fetch('/api/estados-brasil');
        const estados = await r.json();
        if (Array.isArray(estados)) estados.forEach(e => {
          const opt = document.createElement('option');
          opt.value = e.uf || e.UF;
          opt.textContent = e.nome || e.uf || e.UF;
          sel.appendChild(opt);
        });
      } else {
        const cdpais = getCdPaisFromPaisValue(pais);
        if (cdpais == null) return;
        const r = await fetch(url + '?cdpais=' + encodeURIComponent(cdpais));
        if (!r.ok) return;
        const lista = await r.json();
        if (Array.isArray(lista)) lista.forEach(e => {
          const cduf = e.CDUF != null ? e.CDUF : e.cduf;
          const nm = (e.NMESTADO || e.nmestado || e.ESTADO || e.estado || cduf || '').toString().trim();
          const opt = document.createElement('option');
          opt.value = cduf != null ? String(cduf) : '';
          opt.textContent = nm;
          if (opt.value) sel.appendChild(opt);
        });
      }
    } catch (err) { console.warn('Erro ao carregar estados:', err); }
  }
  async function loadLocaisPreferidosMesorregioes() {
    const sel = document.getElementById('locaisMesorregiao');
    if (!sel) return;
    sel.innerHTML = '<option value="">Todos</option>';
    const estadoVal = document.getElementById('locaisEstado')?.value?.trim();
    if (!estadoVal) return;
    let cduf = null;
    const n = parseInt(estadoVal, 10);
    if (!isNaN(n) && String(n) === estadoVal) cduf = n;
    else {
      try {
        const rCduf = await fetch(`/api/estado-cduf/${encodeURIComponent(estadoVal)}`);
        const d = await rCduf.json();
        cduf = d.CDUF;
      } catch (e) {}
    }
    if (cduf == null) return;
    try {
      const r = await fetch(`/api/mesorregioes/${cduf}`);
      const list = await r.json();
      if (Array.isArray(list)) list.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.CDMESOREGIAO ?? m.cdmesoregiao;
        opt.textContent = m.DSMESOREGIAO || m.dsmesoregiao || m.CDMESOREGIAO;
        sel.appendChild(opt);
      });
    } catch (err) { console.warn('Erro ao carregar mesorregiões:', err); }
  }
  function resetLocaisPreferidosAposPais() {
    const estadoSel = document.getElementById('locaisEstado');
    const mesoSel = document.getElementById('locaisMesorregiao');
    loadLocaisPreferidosEstados();
    if (estadoSel) estadoSel.value = '';
    if (mesoSel) {
      mesoSel.innerHTML = '<option value="">Todos</option>';
      mesoSel.value = '';
    }
  }
  function resetLocaisPreferidosAposEstado() {
    loadLocaisPreferidosMesorregioes();
    const mesoSel = document.getElementById('locaisMesorregiao');
    if (mesoSel) mesoSel.value = '';
  }
  document.getElementById('locaisTipo')?.addEventListener('change', function() {
    document.getElementById('locaisPais').value = '';
    resetLocaisPreferidosAposPais();
  });
  document.getElementById('locaisPais')?.addEventListener('change', function() {
    resetLocaisPreferidosAposPais();
  });
  document.getElementById('locaisEstado')?.addEventListener('change', function() {
    resetLocaisPreferidosAposEstado();
  });

  async function loadLocaisPreferidosLista(cadastroId) {
    const container = document.getElementById('locaisPreferidosLista');
    if (!container) return;
    if (!cadastroId) {
      container.innerHTML = '<p class="empty">Selecione um cadastro na aba Dados.</p>';
      return;
    }
    try {
      const r = await fetch(`/api/cadastros-gerais/${cadastroId}/locais-preferidos`, { headers: getAuthHeaders() });
      const lista = await r.json();
      if (!Array.isArray(lista)) throw new Error('Resposta inválida');
      renderLocaisPreferidosLista(lista, cadastroId);
    } catch (err) {
      container.innerHTML = '<p class="empty">Erro ao carregar lista. Verifique se a tabela CADASTRO_LOCAL_PREFERIDO existe.</p>';
    }
  }
  function renderLocaisPreferidosLista(lista, cadastroId) {
    const container = document.getElementById('locaisPreferidosLista');
    if (!container) return;
    if (cadastroId != null && cadastroId !== '') container.dataset.cadastroId = String(cadastroId);
    window.__lastLocaisPreferidosLista = lista || [];
    if (!lista || lista.length === 0) {
      container.innerHTML = '<p class="empty">Nenhum local cadastrado. Adicione acima.</p>';
      return;
    }
    const hasE = lista.some(x => x.TIPO === 'E');
    const hasD = lista.some(x => x.TIPO === 'D');
    const table = document.createElement('table');
    table.className = 'table-list';
    table.innerHTML = '<thead><tr><th>Tipo</th><th>País</th><th>Estado</th><th>Mesorregião</th><th></th></tr></thead><tbody></tbody>';
    const tbody = table.querySelector('tbody');
    lista.forEach(row => {
      const tr = document.createElement('tr');
      const tipoLabel = row.TIPO === 'D' ? 'Destino' : 'Origem';
      const paisLabel = getNomePais(row.PAIS);
      const estadoLabel = row.ESTADO_UF || 'Todos';
      const mesoLabel = row.DSMESOREGIAO || 'Todos';
      var seq = row.SEQUENCIA;
      var cid = String(cadastroId);
      tr.innerHTML = `<td>${tipoLabel}</td><td>${paisLabel}</td><td>${estadoLabel}</td><td>${mesoLabel}</td><td><button type="button" class="btn btn-small btn-remove" data-sequencia="${seq}" title="Excluir" onclick="event.preventDefault();event.stopPropagation();if(window.confirmarRemoverLocal)window.confirmarRemoverLocal('${seq}','${cid}')"><i class='bx bx-trash'></i></button></td>`;
      tr.querySelector('button')?.addEventListener('click', function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        confirmarRemoverLocal(seq, cid);
      });
      tbody.appendChild(tr);
    });
    container.innerHTML = '';
    if (!hasE || !hasD) {
      const warn = document.createElement('p');
      warn.className = 'message';
      warn.style.color = '#856404';
      warn.style.marginBottom = '12px';
      warn.textContent = 'É necessário pelo menos uma origem e um destino.';
      container.appendChild(warn);
    }
    container.appendChild(table);
  }

  function isLocalPreferidoDuplicado(tipo, pais, cduf, cdm, lista) {
    if (!lista || !Array.isArray(lista)) return false;
    const uf = cduf != null && cduf !== '' ? parseInt(cduf, 10) : null;
    const meso = cdm != null && cdm !== '' ? parseInt(cdm, 10) : null;
    const norm = (v) => (v != null && v !== '' ? Number(v) : null);
    return lista.some(item => {
      const itemUf = norm(item.CDUF);
      const itemMeso = norm(item.CDMESOREGIAO);
      return item.TIPO === tipo && String(item.PAIS || '').toUpperCase() === String(pais || '').toUpperCase()
        && (itemUf === uf || (itemUf == null && uf == null))
        && (itemMeso === meso || (itemMeso == null && meso == null));
    });
  }

  document.getElementById('btnAdicionarLocalPreferido')?.addEventListener('click', async () => {
    const id = document.getElementById('cadastroId')?.value?.trim();
    if (!id) {
      showMessage('Selecione um cadastro na aba Dados.', 'error');
      return;
    }
    const pais = document.getElementById('locaisPais')?.value?.trim();
    if (!pais) {
      showMessage('Informe o país.', 'error');
      return;
    }
    const tipo = document.getElementById('locaisTipo')?.value || 'E';
    let cduf = null;
    let cdm = null;
    const estadoVal = document.getElementById('locaisEstado')?.value?.trim();
    if (estadoVal) {
      const n = parseInt(estadoVal, 10);
      if (!isNaN(n) && String(n) === estadoVal) {
        cduf = n;
      } else {
        try {
          const r = await fetch(`/api/estado-cduf/${encodeURIComponent(estadoVal)}`);
          const d = await r.json();
          if (d.CDUF != null) cduf = d.CDUF;
        } catch (e) {}
      }
      const mesoVal = document.getElementById('locaisMesorregiao')?.value;
      if (mesoVal) cdm = parseInt(mesoVal, 10);
    }
    const listaAtual = window.__lastLocaisPreferidosLista || [];
    if (isLocalPreferidoDuplicado(tipo, pais, cduf, cdm, listaAtual)) {
      showMessage('Já existe um local preferido com o mesmo Tipo, País, Estado e Mesorregião.', 'error');
      return;
    }
    try {
      const r = await fetch(`/api/cadastros-gerais/${id}/locais-preferidos`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ TIPO: tipo, PAIS: pais, CDUF: cduf, CDMESOREGIAO: cdm })
      });
      const data = await r.json();
      if (r.ok && data.lista) {
        showMessage(data.message || 'Adicionado.', 'success');
        renderLocaisPreferidosLista(data.lista, id);
        const hasE = data.lista.some(x => x.TIPO === 'E');
        const hasD = data.lista.some(x => x.TIPO === 'D');
        if (!hasE || !hasD) showMessage('É necessário pelo menos uma origem e um destino.', 'error');
      } else {
        showMessage(data.error || 'Erro ao adicionar.', 'error');
      }
    } catch (err) {
      showMessage('Erro de conexão.', 'error');
    }
  });

  document.querySelector('.tab-btn[data-tab="locais-preferidos"]')?.addEventListener('click', function() {
    const id = document.getElementById('cadastroId')?.value?.trim();
    if (id) loadLocaisPreferidosLista(id);
  });

  // Aplicar máscara na inicialização se o campo já existir
  setTimeout(() => {
    aplicarMascaraCPFCNPJ();
  }, 500);

  document.getElementById('cadastroCelular')?.addEventListener('input', function(e) {
    const ddi = document.getElementById('cadastroDDI')?.value?.replace(/\D/g, '') || '55';
    const value = e.target.value.replace(/\D/g, '');
    e.target.value = formatarCelularPorDdi(ddi, value);
  });
  document.getElementById('cadastroDDI')?.addEventListener('change', function() {
    const celularEl = document.getElementById('cadastroCelular');
    if (!celularEl) return;
    const ddi = this.value?.replace(/\D/g, '') || '55';
    celularEl.value = formatarCelularPorDdi(ddi, celularEl.value.replace(/\D/g, ''));
  });

  document.getElementById('cadastroCEP')?.addEventListener('input', function(e) {
    let value = e.target.value.replace(/\D/g, '');
    if (value.length > 8) value = value.substring(0, 8);
    e.target.value = value.replace(/(\d{5})(\d{0,3})/, '$1-$2');
  });

  // Evento de estado para carregar cidades
  document.getElementById('cadastroEstado')?.addEventListener('change', function() {
    const estado = this.value;
    if (estado) {
      loadCidadesPorEstado(estado, 'dados');
      document.getElementById('cadastroCidade').value = '';
      document.getElementById('cadastroCodigoCidade').value = '';
    } else {
      document.getElementById('cadastroCidade').innerHTML = '<option value="">Selecione um estado primeiro</option>';
      document.getElementById('cadastroCodigoCidade').value = '';
    }
  });

  // Evento de cidade para atualizar código
  document.getElementById('cadastroCidade')?.addEventListener('change', function() {
    const cidadeId = this.value;
    document.getElementById('cadastroCodigoCidade').value = cidadeId || '';
  });

  // Event listener para mostrar/esconder campo Transportador e aba Locais preferidos quando [M] Motorista for marcado
  ['chkM', 'chkO', 'chkP', 'chkT', 'chkA', 'chkG', 'chkC', 'chkE', 'chkU', 'chkL', 'chkB'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', function() {
      const chkM = document.getElementById('chkM');
      const divTransportador = document.getElementById('divTransportador');
      const selectTransportador = document.getElementById('cadastroTransportador');
      const divSenhaMotorista = document.getElementById('divSenhaMotorista');
      if (chkM?.checked) {
        if (divTransportador) divTransportador.style.display = 'block';
        if (divSenhaMotorista) divSenhaMotorista.style.display = 'block';
        if (selectTransportador && selectTransportador.options.length <= 1) loadTransportadores();
        const cid = document.getElementById('cadastroId')?.value?.trim();
        if (cid && ultimoCadastroCarregado && String(ultimoCadastroCarregado.CDCADASTRO) === cid) {
          atualizarAnexosMotoristaTorre(ultimoCadastroCarregado);
          carregarVeiculosMotoristaAppTorre(cid).catch(function () {});
        } else {
          atualizarAnexosMotoristaTorre(null);
          limparVeiculosMotoristaAppTorre();
        }
      } else {
        if (divTransportador) divTransportador.style.display = 'none';
        if (divSenhaMotorista) divSenhaMotorista.style.display = 'none';
        if (selectTransportador) selectTransportador.value = '';
        atualizarAnexosMotoristaTorre(null);
        limparVeiculosMotoristaAppTorre();
      }
      atualizarVisibilidadeTipoTransporteBr({ clearWhenHidden: true });
      atualizarVisibilidadeLocaisPreferidos();
    });
  });

  // Carregar transportadores (tipo T)
  async function loadTransportadores() {
    try {
      const selectTransportador = document.getElementById('cadastroTransportador');
      const selectFiltroTransportador = document.getElementById('filtroTransportador');
      
      if (!selectTransportador && !selectFiltroTransportador) return;
      
      const response = await fetch('/api/cadastros-gerais/transportadores');
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const transportadores = await response.json();
      if (!Array.isArray(transportadores)) {
        console.warn('Resposta de transportadores não é array:', transportadores);
        return;
      }

      const getCd = (t) => (t.CDCADASTRO != null ? t.CDCADASTRO : t.cdcadastro);
      const getRz = (t) => (t.RZSOCIAL != null ? t.RZSOCIAL : t.rzsocial) || '-';

      // Popular combo do formulário
      if (selectTransportador) {
        selectTransportador.innerHTML = '<option value="">Selecione</option>';
        transportadores.forEach(t => {
          const cd = getCd(t);
          if (cd == null || cd === '') return;
          const opt = document.createElement('option');
          opt.value = cd;
          opt.textContent = `${cd} - ${getRz(t)}`;
          selectTransportador.appendChild(opt);
        });
      }

      // Popular combo do filtro
      if (selectFiltroTransportador) {
        selectFiltroTransportador.innerHTML = '<option value="">Todos</option>';
        transportadores.forEach(t => {
          const cd = getCd(t);
          if (cd == null || cd === '') return;
          const opt = document.createElement('option');
          opt.value = cd;
          opt.textContent = `${cd} - ${getRz(t)}`;
          selectFiltroTransportador.appendChild(opt);
        });
      }
    } catch (err) {
      console.error('Erro ao carregar transportadores:', err);
    }
  }

  // Usar showMessage do utils.js se disponível, senão usar função local
  // Nota: utils.js é carregado globalmente no dashboard.html
  const showMessage = (text, type, messageElement = null, fieldId = null) => {
    if (typeof window.showMessage !== 'undefined') {
      window.showMessage(text, type, messageElement || message, fieldId);
    } else if (message) {
      message.textContent = text;
      message.className = `message ${type} show`;
      setTimeout(() => message.className = 'message', 5000);
    }
  };

  // Eventos de edição e exclusão - delegação de eventos (adicionado uma vez)
  // Usar delegação de eventos para funcionar com elementos dinâmicos
  if (list) {
    list.addEventListener('click', (e) => {
      // Verificar se o clique foi em um botão de editar ou excluir
      const btn = e.target.closest('.btn.edit, .btn.delete');
      if (!btn) return;
      
      // Verificar se o botão está dentro de um list-item (não é do modal)
      const listItem = btn.closest('.list-item');
      if (!listItem) {
        return; // Ignorar se não estiver dentro de um item da lista
      }
      
      e.preventDefault();
      e.stopPropagation();
      
      // Tentar pegar o ID de múltiplas formas
      let id = btn.getAttribute('data-id');
      if (!id || id === 'null' || id === 'undefined' || id === '') {
        id = listItem.getAttribute('data-id');
      }
      
      // Validar o ID
      if (!id || id === 'null' || id === 'undefined' || id === '' || id === 'NaN') {
        console.error('ID inválido ao clicar no botão:', {
          btnDataId: btn.getAttribute('data-id'),
          btnDatasetId: btn.dataset?.id,
          listItemDataId: listItem.getAttribute('data-id'),
          listItemDatasetId: listItem.dataset?.id,
          btnHTML: btn.outerHTML.substring(0, 100),
          listItemHTML: listItem.outerHTML.substring(0, 200)
        });
        showMessage('Erro: ID não disponível para esta ação.', 'error');
        return;
      }
      
      if (btn.classList.contains('edit')) {
        loadCadastroParaEdicao(id);
      } else if (btn.classList.contains('delete')) {
        confirmarExclusao(id);
      }
    });
  }

  // Um único listener no document (módulo reinjeta o script a cada abertura).
  window.__cgBolsaoOnClick = async function (e) {
    const usar = e.target.closest && e.target.closest('.btn-usar-bolsao');
    if (!usar) return;
    e.preventDefault();
    e.stopPropagation();
    const id = usar.getAttribute('data-id');
    if (!id) return;
    if (usar.disabled || usar.classList.contains('is-ligado')) {
      showMessage('Já está ligado à sua empresa. O celular do bolsão continua o mesmo.', 'success');
      return;
    }
    if (window.__cgBolsaoUsarBusy) return;
    window.__cgBolsaoUsarBusy = true;
    try {
      const r = await fetch('/api/cadastros-gerais/' + encodeURIComponent(id) + '/usar-bolsao', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: '{}'
      });
      const data = await r.json().catch(() => ({}));
      showMessage(data.message || data.error || 'Não foi possível ligar o motorista.', r.ok ? 'success' : 'error');
      if (r.ok && typeof applyFilters === 'function') applyFilters('grid');
    } catch (err) {
      showMessage('Erro ao ligar o motorista.', 'error');
    } finally {
      window.__cgBolsaoUsarBusy = false;
    }
  };
  if (!window.__cgBolsaoClickBound) {
    window.__cgBolsaoClickBound = true;
    document.addEventListener('click', function (e) {
      if (typeof window.__cgBolsaoOnClick === 'function') window.__cgBolsaoOnClick(e);
    });
  }

  // =======================
  // ABA VALIDADES
  // =======================
  
  let validadesCarregadas = false;
  let cadastroAtualValidades = null;
  
  // Inicializar aba Validades
  async function inicializarAbaValidades() {
    const btnVoltar = document.getElementById('btnVoltarDadosValidades');
    const btnNova = document.getElementById('btnNovaValidade');
    const btnCancelar = document.getElementById('btnCancelarValidade');
    const formValidade = document.getElementById('formValidade');
    
    if (btnVoltar && !btnVoltar.dataset.listenerAdded) {
      btnVoltar.dataset.listenerAdded = 'true';
      btnVoltar.addEventListener('click', () => showTab('dados'));
    }
    
    if (btnNova && !btnNova.dataset.listenerAdded) {
      btnNova.dataset.listenerAdded = 'true';
      btnNova.addEventListener('click', abrirModalNovaValidade);
    }
    
    const btnFechar = document.getElementById('btnFecharModalValidade');
    
    if (btnCancelar && !btnCancelar.dataset.listenerAdded) {
      btnCancelar.dataset.listenerAdded = 'true';
      btnCancelar.addEventListener('click', () => {
        document.getElementById('modalValidade').style.display = 'none';
      });
    }
    
    if (btnFechar && !btnFechar.dataset.listenerAdded) {
      btnFechar.dataset.listenerAdded = 'true';
      btnFechar.addEventListener('click', () => {
        document.getElementById('modalValidade').style.display = 'none';
      });
    }
    
    if (formValidade && !formValidade.dataset.listenerAdded) {
      formValidade.dataset.listenerAdded = 'true';
      formValidade.addEventListener('submit', salvarValidade);
    }
    
    // Carregar validades do cadastro atual (usar cadastroId = CDCADASTRO numérico)
    const rawId = document.getElementById('cadastroId')?.value?.trim();
    const rawCod = document.getElementById('cadastroCodigo')?.value?.trim();
    const cdCadastro = rawId || rawCod;
    const tpCadastro = obterTipoCadastro();
    
    if (cdCadastro && tpCadastro) {
      await carregarValidadesCadastro(tpCadastro, String(cdCadastro).trim());
    }
  }
  
  function obterTipoCadastro() {
    const ordem = ['M', 'T', 'C', 'E', 'O', 'P', 'A', 'G', 'U'];
    const chkIds = { M: 'chkM', T: 'chkT', C: 'chkC', E: 'chkE', O: 'chkO', P: 'chkP', A: 'chkA', G: 'chkG', U: 'chkU', L: 'chkL', B: 'chkB' };
    const mapeamento = { 'M': 'MOT', 'T': 'TRA', 'C': 'CLI', 'E': 'CLI', 'O': 'CLI', 'P': 'CLI', 'A': 'CLI', 'G': 'CLI', 'U': 'CLI' };
    for (const cod of ordem) {
      const el = document.getElementById(chkIds[cod]);
      if (el && el.checked) return mapeamento[cod] || 'MOT';
    }
    return 'MOT';
  }
  
  async function carregarValidadesCadastro(tpCadastro, cdCadastro) {
    try {
      // Atualizar info do cadastro
      const nomeCadastro = document.getElementById('cadastroRazaoSocial')?.value || 'Cadastro';
      document.getElementById('validadesNomeCadastro').textContent = nomeCadastro;
      document.getElementById('validadesCodigoCadastro').textContent = cdCadastro;
      const tipoNome = tpCadastro === 'MOT' ? 'Motorista' : tpCadastro === 'EQP' ? 'Equipamento' : 'Cadastro';
      document.getElementById('validadesTipoCadastro').textContent = tipoNome;
      document.getElementById('validadesCadastroInfo').style.display = 'block';
      
      // Buscar validades (URL corrigida para subpath; aceitar array ou { validades: [] })
      const url = (typeof window.corrigirUrl === 'function' ? window.corrigirUrl : (u) => u)(`/api/validades/${tpCadastro}/${cdCadastro}`);
      const response = await fetch(url);
      const data = await response.json().catch(() => []);
      let validades = [];
      if (response.ok) {
        validades = Array.isArray(data) ? data : (data && Array.isArray(data.validades) ? data.validades : []);
      }
      if (!response.ok) {
        console.warn('API validades retornou', response.status, data?.error || data);
        showMessage(data?.error || 'Erro ao carregar validades', 'error');
      }
      
      cadastroAtualValidades = { tpCadastro, cdCadastro };
      
      // Atualizar contador
      const countText = document.getElementById('validadesCountText');
      if (countText) {
        countText.textContent = `${validades.length} validade(s) encontrada(s)`;
        document.getElementById('validadesCount').style.display = 'block';
      }
      
      renderizarValidadesGrid(validades);
      
      // Carregar combos para o modal
      await carregarCombosTiposValidade(tpCadastro);
      await carregarCombosCertificadoras();
      
      validadesCarregadas = true;
    } catch (err) {
      console.error('Erro ao carregar validades:', err);
      showMessage('Erro ao carregar validades', 'error');
    }
  }
  
  function renderizarValidadesGrid(validades) {
    const grid = document.getElementById('validadesGrid');
    if (!grid) return;
    
    if (!validades || !Array.isArray(validades) || validades.length === 0) {
      grid.innerHTML = '<p class="empty">Nenhuma validade cadastrada para este cadastro.</p>';
      return;
    }
    
    let html = '<div style="display: grid; gap: 12px;">';
    
    const loc = (contextoCadastro && contextoCadastro.locale) || 'pt-BR';
    const tz = (contextoCadastro && contextoCadastro.timezone) || 'America/Sao_Paulo';
    const fmtData = (d) => {
      if (!d) return '';
      const date = new Date(d);
      if (Number.isNaN(date.getTime())) return '';
      try {
        return new Intl.DateTimeFormat(loc, { timeZone: tz, dateStyle: 'short' }).format(date);
      } catch (e) { return date.toLocaleDateString(loc); }
    };
    validades.forEach(val => {
      const dtLib = fmtData(val.DTLIBERACAO);
      const dtVal = fmtData(val.DTVALIDADE);
      const dias = val.DIAS_RESTANTES;
      const removida = val.FGATIVO === 'N' || val.FGATIVO === 'n';
      const dtRemovida = val.DHREMOVIDO ? fmtData(val.DHREMOVIDO) : '';
      const userRemovido = val.SGUSER_REMOVIDO || '—';
      
      let corStatus = '#27ae60';
      let textoStatus = `✓ Válida (${dias} dias)`;
      let statusTipo = 'valida';
      
      if (removida) {
        corStatus = '#95a5a6';
        textoStatus = 'Removida (histórico)';
        statusTipo = 'removida';
      } else if (val.STATUS_VALIDADE === 'VENCIDA') {
        corStatus = '#e74c3c';
        textoStatus = `✗ VENCIDA (${Math.abs(dias)} dias atrás)`;
        statusTipo = 'vencida';
      } else if (val.STATUS_VALIDADE === 'VENCENDO') {
        corStatus = '#f39c12';
        textoStatus = `⚠ Vencendo (${dias} dias)`;
        statusTipo = 'vencendo';
      }
      
      const cardBg = removida ? '#f8f9fa' : '#fff';
      const cardBorder = removida ? '#dee2e6' : '#e9ecef';
      
      html += `
        <div class="validade-card" style="background: ${cardBg}; border: 1px solid ${cardBorder}; border-left: 5px solid ${corStatus}; border-radius: 8px; padding: 0; box-shadow: 0 2px 8px rgba(0,0,0,0.08); margin-bottom: 12px; overflow: hidden; display: flex; min-height: 120px; ${removida ? 'opacity: 0.92;' : ''}">
          <div style="width: 5px; background: ${corStatus}; flex-shrink: 0;"></div>
          <div style="flex: 1; padding: 16px 18px; display: flex; flex-direction: column; justify-content: space-between;">
            <div>
              <div class="validade-card-header" style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; flex-wrap: wrap; gap: 10px;">
                <div style="flex: 1; min-width: 200px;">
                  <strong style="font-size: 16px; color: #2c3e50; display: block; margin-bottom: 8px; font-weight: 700;">${val.DSTIPOVALIDADE}</strong>
                  <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px;">
                    <span class="validade-status-badge" data-status="${statusTipo}" style="background: ${corStatus}; color: white; padding: 4px 10px; border-radius: 12px; font-size: 11px; font-weight: 600; white-space: nowrap;">
                      ${textoStatus}
                    </span>
                    <span style="color: #6c757d; font-size: 12px; font-weight: 500;">Nº <strong style="color: #2c3e50;">${val.NRLIBERACAO}</strong></span>
                    ${val.CERTIFICADORA_NOME ? `<span style="color: #6c757d; font-size: 12px;">• Certif: <strong style="color: #495057;">${val.CERTIFICADORA_NOME}</strong></span>` : ''}
                  </div>
                </div>
                <div class="validade-card-actions" style="display: flex; gap: 8px; align-items: center; flex-shrink: 0;">
                  <button onclick="window.verDadosValidade('${val.SEQUENCIA}')" class="btn btn-primary btn-sm">
                    <i class='bx bx-show'></i> Ver Dados
                  </button>
                  ${!removida ? `
                  <button onclick="window.excluirValidade('${val.SEQUENCIA}')" class="btn btn-secondary btn-sm" style="background: #e74c3c;">
                    <i class='bx bx-trash'></i> Remover
                  </button>
                  ` : ''}
                </div>
              </div>
            </div>
            <div class="validade-card-footer" style="display: flex; gap: 24px; padding-top: 12px; border-top: 1px solid #f0f0f0; font-size: 13px; flex-wrap: wrap;">
              <div style="display: flex; align-items: center; gap: 6px;">
                <i class='bx bx-calendar' style="color: #6c757d; font-size: 14px;"></i>
                <span style="color: #6c757d; font-weight: 500;">Liberação:</span>
                <strong style="color: #2c3e50; margin-left: 4px;">${dtLib}</strong>
              </div>
              ${val.SGUSER_LIBERACAO ? `
              <div style="display: flex; align-items: center; gap: 6px; color: #6c757d;">
                <i class='bx bx-user-check' style="font-size: 14px;"></i>
                <span style="font-weight: 500;">Liberado por <strong>${val.SGUSER_LIBERACAO}</strong></span>
              </div>
              ` : ''}
              <div style="display: flex; align-items: center; gap: 6px;">
                <i class='bx bx-time' style="color: ${corStatus}; font-size: 14px;"></i>
                <span style="color: #6c757d; font-weight: 500;">Validade:</span>
                <strong style="color: ${corStatus}; margin-left: 4px;">${dtVal}</strong>
              </div>
              ${removida && (dtRemovida || userRemovido !== '—') ? `
              <div style="display: flex; align-items: center; gap: 6px; color: #6c757d;">
                <i class='bx bx-user-x' style="font-size: 14px;"></i>
                <span style="font-weight: 500;">Removida em ${dtRemovida || '—'} por <strong>${userRemovido}</strong></span>
              </div>
              ` : ''}
              ${val.DSLIBERACAO ? `
              <div style="display: flex; align-items: center; gap: 6px; flex: 1; min-width: 200px;">
                <i class='bx bx-note' style="color: #6c757d; font-size: 14px;"></i>
                <span style="color: #6c757d; font-weight: 500;">Obs:</span>
                <strong style="color: #495057; margin-left: 4px;">${val.DSLIBERACAO}</strong>
              </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;
    });
    
    html += '</div>';
    grid.innerHTML = html;
  }
  
  async function carregarCombosTiposValidade(tpCadastro) {
    try {
      const response = await fetch(`/api/validades/tipos-combo/${tpCadastro}`);
      
      if (!response.ok) {
        console.error('[VALIDADES] Erro ao buscar tipos:', response.status);
        return;
      }
      
      const tipos = await response.json();
      
      const select = document.getElementById('validadeTipo');
      if (select) {
        select.innerHTML = '<option value="">Selecione...</option>';
        
        if (Array.isArray(tipos)) {
          tipos.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.CDTIPOVALIDADE;
            opt.textContent = t.DSTIPOVALIDADE;
            opt.dataset.exigeCert = t.FGEXIGECERTIFICADORA;
            select.appendChild(opt);
          });
        } else {
          console.error('[VALIDADES] Tipos não é array:', tipos);
        }
      }
    } catch (err) {
      console.error('[VALIDADES] Erro ao carregar tipos:', err);
    }
  }
  
  async function carregarCombosCertificadoras() {
    try {
      const response = await fetch('/api/validades/certificadoras-combo');
      
      if (!response.ok) {
        console.error('[VALIDADES] Erro ao buscar certificadoras:', response.status);
        return;
      }
      
      const certs = await response.json();
      
      const select = document.getElementById('validadeCertificadora');
      if (select) {
        select.innerHTML = '<option value="">Não Aplicável</option>';
        
        if (Array.isArray(certs)) {
          certs.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.CDCADASTRO;
            opt.textContent = `${c.CDCADASTRO} - ${c.RZSOCIAL}`;
            select.appendChild(opt);
          });
        } else {
          console.error('[VALIDADES] Certificadoras não é array:', certs);
        }
      }
    } catch (err) {
      console.error('[VALIDADES] Erro ao carregar certificadoras:', err);
    }
  }
  
  function abrirModalNovaValidade() {
    const nomeCadastro = document.getElementById('cadastroRazaoSocial')?.value || 'Cadastro';
    document.getElementById('modalValidadeTitulo').innerHTML = '<i class=\'bx bx-file-blank\'></i> Nova Validade';
    document.getElementById('modalValidadeSubtitulo').textContent = `Cadastrando validade para: ${nomeCadastro}`;
    
    // Limpar formulário
    document.getElementById('formValidade').reset();
    document.getElementById('validadeSequencia').value = '';
    
    // Limpar certificadora
    document.getElementById('validadeCertificadora').value = '';
    document.getElementById('certCpfCnpj').value = '';
    document.getElementById('certCodigo').value = '';
    document.getElementById('certNome').value = '';
    const certResultado = document.getElementById('certResultado');
    certResultado.className = '';
    certResultado.innerHTML = '<i class=\'bx bx-info-circle\'></i><span id="certTexto">Nenhuma certificadora selecionada</span>';
    
    setModalValidadeSomenteLeitura(false);
    document.getElementById('modalValidade').style.display = 'flex';
  }
  
  window.editarValidade = async function(sequencia, somenteLeitura) {
    if (!cadastroAtualValidades) return;
    
    const isVerDados = !!somenteLeitura;
    
    try {
      const { tpCadastro, cdCadastro } = cadastroAtualValidades;
      
      // IMPORTANTE: Carregar combos ANTES de buscar os dados
      await carregarCombosTiposValidade(tpCadastro);
      await carregarCombosCertificadoras();
      
      // Aguardar renderização dos combos
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const response = await fetch(`/api/validades/${tpCadastro}/${cdCadastro}`);
      const validades = await response.json();
      const val = validades.find(v => v.SEQUENCIA == sequencia);
      
      if (val) {
        const nomeCadastro = document.getElementById('cadastroRazaoSocial')?.value || 'Cadastro';
        if (isVerDados) {
          document.getElementById('modalValidadeTitulo').innerHTML = '<i class=\'bx bx-show\'></i> Ver Dados - Validade';
          setModalValidadeSomenteLeitura(true);
        } else {
          document.getElementById('modalValidadeTitulo').innerHTML = '<i class=\'bx bx-edit\'></i> Editar Validade';
          setModalValidadeSomenteLeitura(false);
        }
        document.getElementById('modalValidadeSubtitulo').textContent = `${val.DSTIPOVALIDADE} • ${nomeCadastro}`;
        document.getElementById('validadeSequencia').value = val.SEQUENCIA;
        
        // Preencher campos APÓS combos carregados
        document.getElementById('validadeTipo').value = val.CDTIPOVALIDADE;
        document.getElementById('validadeNrLiberacao').value = val.NRLIBERACAO;
        document.getElementById('validadeDtLiberacao').value = (typeof window.dataApiParaInputDate === 'function')
          ? window.dataApiParaInputDate(val.DTLIBERACAO, contextoCadastro && contextoCadastro.timezone)
          : new Date(val.DTLIBERACAO).toISOString().split('T')[0];
        document.getElementById('validadeDtValidade').value = (typeof window.dataApiParaInputDate === 'function')
          ? window.dataApiParaInputDate(val.DTVALIDADE, contextoCadastro && contextoCadastro.timezone)
          : new Date(val.DTVALIDADE).toISOString().split('T')[0];
        document.getElementById('validadeDsLiberacao').value = val.DSLIBERACAO || '';
        
        // Preencher certificadora (campo hidden + mostrar nome)
        const certResultado = document.getElementById('certResultado');
        
        if (val.CDCERTIFICADORA && val.CERTIFICADORA_NOME) {
          document.getElementById('validadeCertificadora').value = val.CDCERTIFICADORA;
          certResultado.className = 'certificadora-selecionada';
          certResultado.innerHTML = '<i class=\'bx bx-check-circle\'></i><span id="certTexto"><strong>✓ ' + val.CERTIFICADORA_NOME + '</strong> (Código: ' + val.CDCERTIFICADORA + ')</span>';
        } else if (val.CDCERTIFICADORA) {
          // Tem código mas não tem nome (buscar)
          document.getElementById('validadeCertificadora').value = val.CDCERTIFICADORA;
          certResultado.className = 'certificadora-aviso';
          certResultado.innerHTML = '<i class=\'bx bx-error-circle\'></i><span id="certTexto"><strong>⚠ Certificadora código ' + val.CDCERTIFICADORA + '</strong></span>';
        } else {
          document.getElementById('validadeCertificadora').value = '';
          certResultado.className = '';
          certResultado.innerHTML = '<i class=\'bx bx-info-circle\'></i><span id="certTexto">Nenhuma certificadora selecionada</span>';
        }
        
        document.getElementById('modalValidade').style.display = 'flex';
      }
    } catch (err) {
      console.error('Erro ao editar:', err);
      showMessage('Erro ao carregar validade', 'error');
    }
  };
  
  /** Alterna o modal de validade entre modo edição e somente leitura (Ver Dados). */
  function setModalValidadeSomenteLeitura(readOnly) {
    const ids = ['validadeTipo', 'validadeNrLiberacao', 'validadeDtLiberacao', 'validadeDtValidade', 'validadeDsLiberacao', 'certCpfCnpj', 'certCodigo', 'certNome'];
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.disabled = readOnly;
        el.readOnly = readOnly;
      }
    });
    const btnSalvar = document.getElementById('btnSalvarValidade');
    if (btnSalvar) btnSalvar.style.display = readOnly ? 'none' : '';
    const certContainer = document.getElementById('certificadoraBuscaContainer');
    if (certContainer) {
      const grid = certContainer.querySelector('.certificadora-busca-grid');
      if (grid) grid.style.display = readOnly ? 'none' : '';
    }
    const btnCancelar = document.getElementById('btnCancelarValidade');
    if (btnCancelar) {
      btnCancelar.innerHTML = readOnly ? '<i class=\'bx bx-x\'></i> Fechar' : '<i class=\'bx bx-x\'></i> Cancelar';
    }
  }
  
  /** Abre o modal em modo "Ver Dados" (somente leitura). */
  window.verDadosValidade = function(sequencia) {
    window.editarValidade(sequencia, true);
  };
  
  window.excluirValidade = function(sequencia) {
    console.log('[CadastroGeral] excluirValidade chamada, sequencia=', sequencia);
    const modalEl = document.getElementById('confirmModal');
    const modalMsg = document.getElementById('modalMessage');
    const btnYes = document.getElementById('confirmYes');
    const btnNo = document.getElementById('confirmNo');
    console.log('[CadastroGeral] excluirValidade modal:', { modalEl: !!modalEl, modalMsg: !!modalMsg, btnYes: !!btnYes, btnNo: !!btnNo });
    if (!modalEl || !modalMsg || !btnYes || !btnNo) return;
    modalMsg.textContent = 'Desativar esta validade? Ela permanecerá no histórico com data e usuário da remoção (dados para seguro).';
    btnYes.className = 'btn-filtro btn-filtro-danger';
    btnYes.innerHTML = '<i class=\'bx bx-check\'></i> Desativar';
    btnNo.className = 'btn-filtro btn-filtro-limpar';
    btnNo.innerHTML = '<i class=\'bx bx-x\'></i> ' + (t('web.modulos.cadastroGeral.cancelar') || 'Cancelar');
    btnNo.onclick = () => { modalEl.style.display = 'none'; };
    if (modalEl.parentNode !== document.body) document.body.appendChild(modalEl);
    modalEl.style.display = 'block';
    modalEl.style.zIndex = '99999';
    btnYes.onclick = async () => {
      try {
        const { tpCadastro, cdCadastro } = cadastroAtualValidades;
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        const usuario = user.login || 'SYSTEM';
        const response = await fetch(`/api/validades/${tpCadastro}/${cdCadastro}/${sequencia}`, {
          method: 'DELETE',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ usuario })
        });
        const data = await response.json();
        if (response.ok) {
          showMessage('Validade desativada. Registro mantido para histórico.', 'success');
          await carregarValidadesCadastro(tpCadastro, cdCadastro);
        } else {
          showMessage(data.error || 'Erro ao desativar', 'error');
        }
      } catch (err) {
        showMessage('Erro ao desativar', 'error');
      } finally {
        modalEl.style.display = 'none';
      }
    };
  };

  // Funções de busca de certificadora
  window.buscarCertPorCpf = async function() {
    const cpf = document.getElementById('certCpfCnpj').value.replace(/\D/g, '');
    if (!cpf) {
      showMessage('Digite o CPF/CNPJ', 'error');
      return;
    }
    await buscarCertificadora('cgccpf', cpf);
  };
  
  window.buscarCertPorCodigo = async function() {
    const codigo = document.getElementById('certCodigo').value;
    if (!codigo) {
      showMessage('Digite o código', 'error');
      return;
    }
    await buscarCertificadora('codigo', codigo);
  };
  
  window.buscarCertPorNome = async function() {
    const nome = document.getElementById('certNome').value.trim();
    if (!nome || nome.length < 3) {
      showMessage('Digite pelo menos 3 caracteres do nome', 'error');
      return;
    }
    await buscarCertificadora('razaoSocial', nome);
  };
  
  async function buscarCertificadora(tipo, valor) {
    try {
      const params = new URLSearchParams();
      params.append(tipo, valor);
      params.append('situacao', 'S'); // Apenas ativos
      params.append('tipoCadastro', 'C'); // Somente certificadoras (FGTIPOCADASTRO = C)

      const response = await fetch(`/api/cadastros-gerais?${params.toString()}`);
      const cadastros = await response.json();

      const certResultado = document.getElementById('certResultado');

      if (cadastros && cadastros.length > 0) {
        const cert = cadastros[0];
        const cod = cert.CDCADASTRO ?? cert.cdcadastro;
        const nome = cert.RZSOCIAL ?? cert.rzsocial;
        document.getElementById('validadeCertificadora').value = cod;
        certResultado.className = 'certificadora-selecionada';
        certResultado.innerHTML = '<i class=\'bx bx-check-circle\'></i><span id="certTexto"><strong>✓ ' + (nome || '') + '</strong> (Código: ' + cod + ')</span>';
        showMessage('Certificadora encontrada!', 'success');
      } else {
        certResultado.className = 'certificadora-erro';
        certResultado.innerHTML = '<i class=\'bx bx-x-circle\'></i><span id="certTexto"><strong>✗ Nenhuma certificadora encontrada</strong></span>';
        showMessage('Certificadora não encontrada', 'error');
      }
    } catch (err) {
      console.error('Erro ao buscar certificadora:', err);
      showMessage('Erro ao buscar certificadora', 'error');
    }
  }
  
  async function salvarValidade(e) {
    e.preventDefault();
    
    if (document.getElementById('btnSalvarValidade')?.style.display === 'none') return;
    if (!cadastroAtualValidades) return;
    
    try {
      const { tpCadastro, cdCadastro } = cadastroAtualValidades;
      const sequencia = document.getElementById('validadeSequencia').value;
      
      const dados = {
        CDTIPOVALIDADE: document.getElementById('validadeTipo').value,
        NRLIBERACAO: document.getElementById('validadeNrLiberacao').value,
        DTLIBERACAO: document.getElementById('validadeDtLiberacao').value,
        DTVALIDADE: document.getElementById('validadeDtValidade').value,
        CDCERTIFICADORA: document.getElementById('validadeCertificadora').value || null,
        DSLIBERACAO: document.getElementById('validadeDsLiberacao').value
      };
      if (!sequencia) {
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        if (user.login) dados.SGUSER = user.login;
      }
      
      const url = sequencia 
        ? `/api/validades/${tpCadastro}/${cdCadastro}/${sequencia}`
        : `/api/validades/${tpCadastro}/${cdCadastro}`;
      
      const method = sequencia ? 'PUT' : 'POST';
      
      const response = await fetch(url, {
        method: method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados)
      });
      
      const data = await response.json();
      
      if (response.ok) {
        showMessage(data.message || 'Validade salva!', 'success');
        document.getElementById('modalValidade').style.display = 'none';
        await carregarValidadesCadastro(tpCadastro, cdCadastro);
      } else {
        showMessage(data.error || 'Erro ao salvar', 'error');
      }
    } catch (err) {
      console.error('Erro ao salvar validade:', err);
      showMessage('Erro ao salvar validade', 'error');
    }
  }

  // Função para mostrar ajuda (PADRÃO ÚNICO)
  window.mostrarAjudaCadastroGeral = function() {
    // Remover qualquer modal de ajuda existente primeiro
    const modalExistente = document.getElementById('modalAjudaCadastroGeral');
    if (modalExistente) {
      modalExistente.remove();
    }
    
    // Criar modal de ajuda com padrão único
    const modal = document.createElement('div');
    modal.id = 'modalAjudaCadastroGeral';
    modal.className = 'modal-tratamento';
    modal.style.display = 'flex';
    modal.innerHTML = `
      <div class="modal-content-tratamento">
        <div class="modal-header-tratamento">
          <h3><i class='bx bx-help-circle'></i> Ajuda - Gerenciar Cadastro Geral</h3>
          <button onclick="window.fecharModalAjudaCadastroGeral()" class="btn-close-modal" type="button">
            <i class='bx bx-x'></i>
          </button>
        </div>
        <div class="modal-body-tratamento">
          <h4>📋 Sobre o Módulo</h4>
          <p>O módulo <strong>Gerenciar Cadastro Geral</strong> permite gerenciar todos os cadastros do sistema, incluindo operadores, motoristas, agentes, grupos, transportadores e unidades de negócio.</p>
          
          <h4>🔍 Filtros</h4>
          <p>Use os filtros para buscar cadastros específicos por código, CPF/CNPJ, razão social, tipo, situação, etc.</p>
          
          <h4>📝 Funcionalidades</h4>
          <ul>
            <li><strong>Filtros:</strong> Buscar e filtrar cadastros</li>
            <li><strong>Grid:</strong> Visualizar cadastros em formato de tabela</li>
            <li><strong>Dados:</strong> Criar e editar cadastros</li>
            <li><strong>Classes Frota, Validades e Locais preferidos:</strong> abas exibidas quando o cadastro for <strong>Motorista</strong>, <strong>Transportador</strong>, <strong>Agente/Parceiro</strong> ou <strong>Grupo de Divulgação</strong>.</li>
            <li><strong>Classes Frota:</strong> classes de frota permitidas (após salvar o cadastro).</li>
            <li><strong>Validades:</strong> documentos e certificações.</li>
          </ul>
        </div>
        <div class="modal-footer-tratamento">
          <button onclick="window.fecharModalAjudaCadastroGeral()" class="btn btn-secondary">
            <i class='bx bx-x'></i> Fechar
          </button>
        </div>
      </div>
    `;
    
    document.body.appendChild(modal);
  };

  window.fecharModalAjudaCadastroGeral = function() {
    const modal = document.getElementById('modalAjudaCadastroGeral');
    if (modal) {
      modal.remove();
    }
  };

  // Fechar modal de ajuda ao clicar fora
  document.addEventListener('click', (e) => {
    const modal = document.getElementById('modalAjudaCadastroGeral');
    if (modal && e.target === modal) {
      window.fecharModalAjudaCadastroGeral();
    }
  });

  // Delegação de cliques: remover listener anterior (se existir) e registrar novo a cada carga do módulo.
  if (window.__cadastroGeralClickDelegate) {
    document.removeEventListener('click', window.__cadastroGeralClickDelegate, true);
    console.log('[CadastroGeral] listener antigo removido');
  }
  window.__cadastroGeralClickDelegate = function(e) {
    if (!e.target || typeof e.target.closest !== 'function') return;
    var inModule = e.target.closest('.cadastro-geral-container') || (document.getElementById('contentArea') && e.target.closest('#contentArea') && (document.getElementById('cadastrosGrid') || document.getElementById('locaisPreferidosLista')));
    if (!inModule) return;
    var isGridDelete = e.target.closest('#cadastrosGrid .grid-btn-delete');
    var isLocaisRemove = e.target.closest('#locaisPreferidosLista .btn-remove');
    if (isGridDelete || isLocaisRemove) {
      console.log('[CadastroGeral] clique no módulo em botão de ação:', isGridDelete ? 'grid-delete' : 'locais-remove', 'target=', e.target.tagName, e.target.className);
    }
    // 1) Botão Excluir da grid
    var gridBtn = e.target.closest('#cadastrosGrid .grid-btn-delete');
    if (gridBtn) {
      var row = gridBtn.closest('tr[data-grid-id]');
      if (row) {
        var id = (row.getAttribute('data-grid-id') || '').trim();
        if (id && id !== 'undefined' && id !== 'null') {
          console.log('[CadastroGeral] clique grid Excluir, id=', id);
          e.preventDefault();
          e.stopPropagation();
          confirmarExclusao(id);
          return;
        }
      }
    }
    // 2) Botão Remover da Lista de locais preferidos
    var removeBtn = e.target.closest('#locaisPreferidosLista .btn-remove');
    if (removeBtn) {
      var sequencia = (removeBtn.getAttribute('data-sequencia') || '').trim();
      var container = document.getElementById('locaisPreferidosLista');
      var cadastroIdRaw = container && container.dataset.cadastroId ? container.dataset.cadastroId : (document.getElementById('cadastroId') && document.getElementById('cadastroId').value);
      var cadastroId = (cadastroIdRaw || '').trim();
      if (sequencia && cadastroId) {
        console.log('[CadastroGeral] clique Locais Excluir, seq=', sequencia, 'cadastroId=', cadastroId);
        e.preventDefault();
        e.stopPropagation();
        confirmarRemoverLocal(sequencia, cadastroId);
      }
    }
  };
  document.addEventListener('click', window.__cadastroGeralClickDelegate, true);
  console.log('[CadastroGeral] listener de clique registrado em document (capture=true), .cadastro-geral-container no DOM:', !!document.querySelector('.cadastro-geral-container'));

  /** Chamado pelo dashboard: filtra motoristas com aprovação pendente e atualiza a grid. */
  window.__aplicarFiltrosCadastroGeralMotoristasPendentes = function() {
    const elTc = document.getElementById('filtroTipoCadastro');
    const elSt = document.getElementById('filtroStatusAprovacao');
    if (elTc) elTc.value = 'M';
    if (elSt) elSt.value = 'P';
    const form = document.getElementById('filtroForm');
    if (form) {
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
  };

  const NF_EE_PEND_STORAGE = 'wmsNfEePendentes';

  function lerFilaNfEePendentes() {
    try {
      const raw = sessionStorage.getItem(NF_EE_PEND_STORAGE);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function salvarFilaNfEePendentes(fila) {
    if (!fila) return;
    try {
      sessionStorage.setItem(NF_EE_PEND_STORAGE, JSON.stringify(fila));
    } catch (e) {}
  }

  function atualizarBannerFilaNfPendentes(opts) {
    const banner = document.getElementById('eeBannerFilaNfPendentes');
    const txt = document.getElementById('eeBannerFilaNfTxt');
    const btnProx = document.getElementById('btnEeProximoPendenteNf');
    if (!banner || !txt) return;
    const fila = lerFilaNfEePendentes();
    const ativo = opts && opts.fromNfPendentes && fila && Array.isArray(fila.itens) && fila.itens.length;
    if (!ativo) {
      banner.style.display = 'none';
      return;
    }
    const nf = (opts && opts.nf) || fila.nfAtual || '—';
    const serie = opts && opts.serie ? String(opts.serie) : fila.serieAtual || '';
    const nfLbl = serie ? nf + ' / ' + serie : nf;
    const rest = fila.itens.length;
    txt.textContent =
      'Fila de NF pendentes: editando NF ' +
      nfLbl +
      (rest > 1 ? ' — ' + rest + ' na lista' : ' — última da lista') +
      '. Após salvar rota e coordenadas, clique em «Próximo da fila».';
    if (btnProx) {
      btnProx.innerHTML =
        '<i class="bx bx-skip-next"></i> Próximo da fila' + (rest > 1 ? ' (' + (rest - 1) + ' restantes)' : '');
    }
    banner.style.display = 'block';
    if (document.documentElement.getAttribute('data-theme') === 'dark') {
      banner.style.background = '#422006';
      banner.style.borderColor = '#b45309';
      banner.style.color = '#fde68a';
    }
  }

  async function abrirProximoPendenteNfDaFila() {
    const fila = lerFilaNfEePendentes();
    if (!fila || !Array.isArray(fila.itens) || !fila.itens.length) {
      showMessage('Não há mais itens na fila. Volte à lista em Cargas.', 'info');
      return;
    }
    const cur = fila.indiceAtual || 0;
    let nextIdx = -1;
    for (let i = cur + 1; i < fila.itens.length; i++) {
      if (fila.itens[i].link && fila.itens[i].link.cdCadastro != null) {
        nextIdx = i;
        break;
      }
    }
    if (nextIdx < 0) {
      for (let j = 0; j < cur; j++) {
        if (fila.itens[j].link && fila.itens[j].link.cdCadastro != null) {
          nextIdx = j;
          break;
        }
      }
    }
    if (nextIdx < 0) {
      showMessage('Não há mais pendências na fila.', 'success');
      document.getElementById('eeBannerFilaNfPendentes')?.style.setProperty('display', 'none');
      return;
    }
    const item = fila.itens[nextIdx];
    fila.indiceAtual = nextIdx;
    fila.nfAtual = item.nf;
    fila.serieAtual = item.serie;
    salvarFilaNfEePendentes(fila);
    await window.__aplicarAbrirCadastroGeralEnderecoEntrega({
      cdCadastro: item.link.cdCadastro,
      cdEndereco: item.link.cdEndereco,
      fromNfPendentes: true,
      nf: item.nf,
      serie: item.serie,
    });
  }

  function voltarListaPendenciasNfEmCargas() {
    if (typeof window.loadModuleContent === 'function') {
      window.loadModuleContent('estoque-cargas', { nfEnderecoPendentes: true });
    }
  }

  function posSalvarEnderecoEntregaFilaNf(body, editId) {
    const fila = lerFilaNfEePendentes();
    if (!fila || !fila.ativo || !Array.isArray(fila.itens) || !fila.itens.length) return;
    const temRota = body.NR_ROTA != null && Number.isFinite(Number(body.NR_ROTA));
    const coords = (body.COORDENADAS || '').trim();
    const temCoords = coords.length > 5 && coords.includes(',');
    if (!temRota || !temCoords) {
      showMessage('Informe rota e coordenadas antes de avançar na fila.', 'warning');
      return;
    }
    const idx = fila.indiceAtual || 0;
    const nfAtual = fila.nfAtual || (fila.itens[idx] && fila.itens[idx].nf);
    const serieAtual = fila.serieAtual || (fila.itens[idx] && fila.itens[idx].serie) || '';
    fila.itens = fila.itens.filter(function (it) {
      if (editId && it.link && String(it.link.cdEndereco) === String(editId)) return false;
      if (nfAtual && String(it.nf) === String(nfAtual) && String(it.serie || '') === String(serieAtual || '')) {
        return false;
      }
      return true;
    });
    if (fila.indiceAtual >= fila.itens.length) fila.indiceAtual = 0;
    salvarFilaNfEePendentes(fila);
    if (!fila.itens.length) {
      document.getElementById('eeBannerFilaNfPendentes')?.style.setProperty('display', 'none');
      showMessage('Todos os pontos da fila foram salvos. Volte a Cargas se precisar conferir as NF.', 'success');
      return;
    }
    const rest = fila.itens.length;
    showMessage(
      'Ponto salvo. Clique em «Próximo da fila» para a próxima NF (' + rest + ' restante' + (rest > 1 ? 's' : '') + ').',
      'success'
    );
    atualizarBannerFilaNfPendentes({
      fromNfPendentes: true,
      nf: fila.itens[fila.indiceAtual || 0]?.nf,
      serie: fila.itens[fila.indiceAtual || 0]?.serie,
    });
  }

  /** Deep link: abrir cadastro PJ → aba Endereços de entrega → editar ponto (ex.: rascunho da importação NF-e). */
  window.__aplicarAbrirCadastroGeralEnderecoEntrega = async function (opts) {
    const cdCad = opts && opts.cdCadastro != null ? String(opts.cdCadastro) : '';
    const cdEnd = opts && opts.cdEndereco != null ? String(opts.cdEndereco) : '';
    if (!cdCad) return;
    if (opts && opts.fromNfPendentes) {
      const fila = lerFilaNfEePendentes();
      if (fila) {
        fila.nfAtual = opts.nf || '';
        fila.serieAtual = opts.serie || '';
        fila.cdEnderecoAtual = cdEnd;
        fila.ativo = true;
        salvarFilaNfEePendentes(fila);
      }
    }
    try {
      await loadCadastroParaEdicao(cdCad);
      atualizarVisibilidadeEnderecosEntrega();
      if (!document.getElementById('chkE')?.checked) {
        showMessage('Endereços de entrega ficam disponíveis quando o cadastro é Cliente.', 'error');
        return;
      }
      await carregarListaEnderecosEntrega(cdCad);
      await showTab('enderecos-entrega');
      if (cdEnd) {
        preencherEdicaoEndEntrega(cdEnd);
        const painel = document.getElementById('tab-enderecos-entrega');
        if (painel) painel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (opts && opts.fromNfPendentes) {
        atualizarBannerFilaNfPendentes(opts);
        showMessage('Preencha rota e coordenadas, salve e clique em «Próximo da fila».', 'warning');
      } else {
        showMessage(
          cdEnd
            ? 'Complete a rota e as coordenadas deste ponto de entrega (criado ou vinculado na importação da NF-e).'
            : 'Revise os endereços de entrega deste cadastro.',
          'warning'
        );
      }
    } catch (e) {
      console.error('[CadastroGeral] __aplicarAbrirCadastroGeralEnderecoEntrega:', e);
      showMessage('Não foi possível abrir o ponto de entrega.', 'error');
    }
  };

  document.getElementById('btnEeProximoPendenteNf')?.addEventListener('click', function () {
    abrirProximoPendenteNfDaFila();
  });
  document.getElementById('btnEeVoltarPendenciasNf')?.addEventListener('click', function () {
    voltarListaPendenciasNfEmCargas();
  });

})();