(function () {
  const listaEl = document.getElementById('waFalhasLista');
  const overlay = document.getElementById('waFalhasOverlay');

  function headers() {
    const h = { 'Content-Type': 'application/json' };
    const token = localStorage.getItem('token');
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  function mostrarOverlay() {
    if (overlay) overlay.style.display = 'flex';
  }

  function esconderOverlay() {
    if (overlay) overlay.style.display = 'none';
  }

  async function pintar() {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  function formatarDh(dh) {
    if (!dh) return '';
    const d = new Date(dh);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  }

  function onde(item) {
    const partes = [];
    if (item.idViagem != null && String(item.idViagem) !== '') partes.push('Viagem ' + item.idViagem);
    if (item.idConvocacao != null && String(item.idConvocacao) !== '') partes.push('Convocação ' + item.idConvocacao);
    if (item.idCobranca != null && String(item.idCobranca) !== '') partes.push('Cobrança ' + item.idCobranca);
    const hora = formatarDh(item.dh);
    if (hora) partes.push(hora);
    return partes.join(' · ') || 'Sem viagem vinculada';
  }

  function pedirConfirmacao(texto) {
    if (typeof window.confirmPadrao === 'function') {
      return window.confirmPadrao(texto, {
        title: 'Confirmar',
        confirmText: 'Confirmar',
        cancelText: 'Cancelar'
      });
    }
    return Promise.resolve(window.confirm(texto));
  }

  function aviso(texto, tipo) {
    if (typeof window.showMessage === 'function') window.showMessage(texto, tipo || 'info');
  }

  async function atualizarBadge() {
    if (typeof window.atualizarBadgeWhatsappErros === 'function') {
      try { await window.atualizarBadgeWhatsappErros(); } catch (_) {}
    }
  }

  function render(itens) {
    if (!listaEl) return;
    listaEl.replaceChildren();
    if (!itens.length) {
      const vazio = document.createElement('div');
      vazio.className = 'wa-falhas-vazio';
      vazio.textContent = 'Nenhuma falha de envio em aberto.';
      listaEl.appendChild(vazio);
      return;
    }
    itens.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'wa-falha-card';
      const titulo = document.createElement('h3');
      titulo.textContent = item.rotulo || 'Envio de WhatsApp';
      const meta = document.createElement('div');
      meta.className = 'wa-falha-meta';
      meta.textContent = onde(item);
      const texto = document.createElement('p');
      texto.className = 'wa-falha-texto';
      texto.textContent = item.erro || 'Falha no envio';
      const acoes = document.createElement('div');
      acoes.className = 'wa-falha-acoes';

      const reenviar = document.createElement('button');
      reenviar.type = 'button';
      reenviar.className = 'btn-filtro btn-filtro-aplicar';
      reenviar.innerHTML = "<i class='bx bx-send'></i> Reenviar";
      reenviar.addEventListener('click', async () => {
        const ok = await pedirConfirmacao('Reenviar esta mensagem agora? O destinatário recebe de novo.');
        if (ok) postar('reenviar', item);
      });

      const dispensar = document.createElement('button');
      dispensar.type = 'button';
      dispensar.className = 'btn-filtro btn-filtro-limpar';
      dispensar.innerHTML = "<i class='bx bx-x'></i> Dispensar";
      dispensar.addEventListener('click', async () => {
        const ok = await pedirConfirmacao('Tirar este alerta sem enviar mensagem?');
        if (ok) postar('dispensar', item);
      });

      acoes.append(reenviar, dispensar);

      if (item.idViagem != null && String(item.idViagem) !== '') {
        const abrir = document.createElement('button');
        abrir.type = 'button';
        abrir.className = 'btn-filtro btn-filtro-novo';
        abrir.innerHTML = "<i class='bx bx-link-external'></i> Abrir a viagem";
        abrir.addEventListener('click', () => {
          if (typeof window.loadModuleContent === 'function') {
            window.loadModuleContent('gerenciar-viagens', { idViagem: item.idViagem });
          }
        });
        acoes.appendChild(abrir);
      }

      card.append(titulo, meta, texto, acoes);
      listaEl.appendChild(card);
    });
  }

  async function carregar() {
    mostrarOverlay();
    await pintar();
    try {
      const r = await fetch('/api/relatorio-convocacoes/whatsapp-erros', { headers: headers(), cache: 'no-store' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (listaEl) {
          listaEl.replaceChildren();
          const erro = document.createElement('div');
          erro.className = 'wa-falhas-erro';
          erro.textContent = data.error || 'Não foi possível carregar as falhas.';
          listaEl.appendChild(erro);
        }
        return;
      }
      render(Array.isArray(data.itens) ? data.itens : []);
    } catch (_) {
      if (listaEl) {
        listaEl.replaceChildren();
        const erro = document.createElement('div');
        erro.className = 'wa-falhas-erro';
        erro.textContent = 'Não foi possível carregar as falhas.';
        listaEl.appendChild(erro);
      }
    } finally {
      esconderOverlay();
    }
  }

  async function postar(acao, item) {
    mostrarOverlay();
    await pintar();
    try {
      const r = await fetch('/api/relatorio-convocacoes/whatsapp-erros/' + acao, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ origem: item.origem || item.onde, idLog: item.idLog }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) aviso(data.error || 'Não foi possível concluir.', 'error');
      else aviso(acao === 'reenviar' ? 'Mensagem reenviada.' : 'Alerta dispensado.', 'success');
      await carregar();
      await atualizarBadge();
    } catch (_) {
      aviso('Não foi possível concluir.', 'error');
    } finally {
      esconderOverlay();
    }
  }

  document.getElementById('btnAtualizarFalhasWa')?.addEventListener('click', carregar);

  carregar();
})();
