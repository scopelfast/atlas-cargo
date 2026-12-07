/**
 * Escolhe a linha da conferência ou do picking que corresponde à leitura.
 * Não altera quantidade, lote, validade, reserva nem documento.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WmsColetorLeitura = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function chaveCodigo(v) {
    return String(v || '')
      .trim()
      .toLowerCase()
      .replace(/[^0-9a-z]/g, '');
  }

  function chavesDaLeitura(codigoLido, leitura) {
    var set = new Set();
    function add(v) {
      var k = chaveCodigo(v);
      if (k) set.add(k);
    }
    add(codigoLido);
    if (leitura) {
      add(leitura.codigoEstoque);
      add(leitura.codigoOperacional);
      add(leitura.codigoBarras);
      (leitura.codigosRelacionados || []).forEach(add);
    }
    return set;
  }

  function escolherConferencia(linhas, codigoLido, leitura) {
    var chaves = chavesDaLeitura(codigoLido, leitura);
    var compativeis = [];
    (linhas || []).forEach(function (linha) {
      var kProd = chaveCodigo(linha && linha.codigoProduto);
      var kCprod = chaveCodigo(linha && linha.cProd);
      var bate = (kProd && chaves.has(kProd)) || (kCprod && chaves.has(kCprod));
      if (!bate) return;
      compativeis.push({
        nItem: String(linha.nItem),
        produtoDiferente: !!(kProd && !chaves.has(kProd)),
        qtdVazia: String(linha.qtdRecebida || '').trim() === '',
        codigoVazio: !kProd,
      });
    });
    var preenchiveis = compativeis.filter(function (l) {
      return !l.produtoDiferente;
    });
    if (!preenchiveis.length) {
      return { nItem: null, nItems: [], preencher: false, conflito: compativeis.length > 0 };
    }
    var preferida = null;
    var i;
    for (i = 0; i < preenchiveis.length; i++) {
      if (preenchiveis[i].qtdVazia) {
        preferida = preenchiveis[i];
        break;
      }
    }
    if (!preferida) preferida = preenchiveis[0];
    return {
      nItem: preferida.nItem,
      nItems: preenchiveis.map(function (l) {
        return l.nItem;
      }),
      preencher: preferida.codigoVazio,
      conflito: false,
    };
  }

  /**
   * Impede Enter repetido e a mesma leitura enquanto a anterior não terminou,
   * ou dentro da janela em milissegundos. Código diferente segue.
   */
  function avaliarLeituraRepetida(estado, codigo, agora, janelaMs) {
    var atual = estado || { codigo: '', em: 0, emCurso: false };
    var cod = String(codigo || '').trim();
    var janela = Number(janelaMs);
    if (!Number.isFinite(janela) || janela < 0) janela = 600;
    var t = Number(agora);
    if (!Number.isFinite(t)) t = 0;
    if (!cod) return { aceitar: false, motivo: 'vazio' };
    if (atual.emCurso && atual.codigo === cod) return { aceitar: false, motivo: 'em-curso' };
    var anterior = Number(atual.em);
    if (atual.codigo === cod && Number.isFinite(anterior) && t >= anterior && t - anterior < janela) {
      return { aceitar: false, motivo: 'repetida' };
    }
    return { aceitar: true, estado: { codigo: cod, em: t, emCurso: true } };
  }

  function concluirLeitura(estado, agora) {
    var atual = estado || { codigo: '', em: 0, emCurso: false };
    var t = Number(agora);
    return {
      codigo: atual.codigo || '',
      em: Number.isFinite(t) ? t : Number(atual.em) || 0,
      emCurso: false,
    };
  }

  function escolherPicking(linhas, codigoLido, leitura) {
    var chaves = chavesDaLeitura(codigoLido, leitura);
    var cdLido = leitura && leitura.cdProduto != null ? parseInt(leitura.cdProduto, 10) : NaN;
    var ids = [];
    var visto = new Set();
    (linhas || []).forEach(function (linha) {
      if (!linha) return;
      var id = linha.cdOplItem != null ? String(linha.cdOplItem) : '';
      if (!id || visto.has(id)) return;
      var cdLinha = linha.cdProduto != null ? parseInt(linha.cdProduto, 10) : NaN;
      var porProduto = Number.isFinite(cdLido) && Number.isFinite(cdLinha) && cdLido === cdLinha;
      var porCodigo = chaves.has(chaveCodigo(linha.codOl));
      if (!porProduto && !porCodigo) return;
      visto.add(id);
      ids.push(id);
    });
    return { cdOplItems: ids };
  }

  return {
    chaveCodigo: chaveCodigo,
    avaliarLeituraRepetida: avaliarLeituraRepetida,
    concluirLeitura: concluirLeitura,
    escolherConferencia: escolherConferencia,
    escolherPicking: escolherPicking,
  };
});
