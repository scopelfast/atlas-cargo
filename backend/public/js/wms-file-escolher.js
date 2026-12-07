(function () {
  if (window.__wmsFileEscolher) return;
  window.__wmsFileEscolher = true;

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
})();
