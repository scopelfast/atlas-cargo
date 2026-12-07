(function () {
  function nomeDoInput(input) {
    if (!input || !input.id) return null;
    return document.querySelector('[data-wms-file-nome="' + input.id + '"]');
  }

  function escreverNome(input) {
    var nome = nomeDoInput(input);
    if (!nome) return;
    var files = input.files;
    if (!files || !files.length) {
      nome.textContent = 'Nenhum arquivo escolhido';
      return;
    }
    nome.textContent = files.length === 1 ? files[0].name : files.length + ' arquivos escolhidos';
  }

  function escondidoDeProposito(input) {
    if (!input || input.type !== 'file') return true;
    if (input.closest('.wms-file-linha')) return true;
    if (input.hasAttribute('hidden')) return true;
    if (input.getAttribute('aria-hidden') === 'true') return true;
    var estilo = (input.getAttribute('style') || '').replace(/\s/g, '').toLowerCase();
    if (estilo.indexOf('display:none') !== -1) return true;
    var classe = input.className || '';
    if (/config-logo-file-input|torre-anexo-file|torre-mv-anexo-file|equip-doc-app-file/.test(classe)) return true;
    return false;
  }

  function vestir(root) {
    var area = root && root.querySelectorAll ? root : document.getElementById('contentArea');
    if (!area || !area.querySelectorAll) return;
    area.querySelectorAll('input[type="file"]').forEach(function (input) {
      if (escondidoDeProposito(input) || !input.parentNode) return;
      if (!input.id) input.id = 'wmsFile' + Math.random().toString(36).slice(2, 8);
      input.classList.add('wms-file-nativo');
      input.classList.remove('form-control');
      var linha = document.createElement('div');
      linha.className = 'wms-file-linha';
      var botao = document.createElement('label');
      botao.className = 'btn-filtro btn-filtro-limpar';
      botao.htmlFor = input.id;
      botao.innerHTML = '<i class="bx bx-folder-open"></i> ' + (input.multiple ? 'Escolher arquivos' : 'Escolher arquivo');
      var nome = document.createElement('span');
      nome.className = 'wms-file-nome';
      nome.setAttribute('data-wms-file-nome', input.id);
      nome.textContent = 'Nenhum arquivo escolhido';
      input.parentNode.insertBefore(linha, input);
      linha.appendChild(input);
      linha.appendChild(botao);
      linha.appendChild(nome);
      escreverNome(input);
    });
  }

  if (!window.__wmsFileEscolher) {
    window.__wmsFileEscolher = true;

    document.addEventListener('change', function (ev) {
      var input = ev.target;
      if (!input || input.type !== 'file' || !input.classList || !input.classList.contains('wms-file-nativo')) return;
      escreverNome(input);
    });

    document.addEventListener('reset', function (ev) {
      var form = ev.target;
      if (!form || !form.querySelectorAll) return;
      form.querySelectorAll('input.wms-file-nativo').forEach(function (input) {
        var nome = nomeDoInput(input);
        if (nome) nome.textContent = 'Nenhum arquivo escolhido';
      });
    }, true);
  }

  window.wmsVestirEscolhaArquivo = vestir;
  vestir(document.getElementById('contentArea'));
})();
