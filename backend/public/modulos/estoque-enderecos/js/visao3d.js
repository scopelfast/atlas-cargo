(function () {
  if (typeof window.__atlasVisaoParar === 'function') window.__atlasVisaoParar();
  window.__atlasVisaoVersao = '20261204-rua';
  var querTelaCheia = false;
  var saindoDeProposito = false;
  var estado = null;
  var keys = window.__atlasVisaoKeys = {};
  var relogio = null;
  var cores = { verde: 0x22c55e, azul: 0x3b82f6, vermelho: 0xef4444, amarelo: 0xeab308, laranja: 0xf97316, cinza: 0x64748b };

  function hex(nome) {
    return cores[nome] || cores.verde;
  }

  function corDoCubo(item) {
    var tp = String(item.TP_ENDERECO || '').toUpperCase();
    var sit = String(item.SITUACAO || '').toUpperCase();
    var produtos = item.PRODUTOS || [];
    var ocupado = false;
    var vencido = false;
    var curto = false;
    var hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    produtos.forEach(function (p) {
      var q = Number(p.QTD);
      if (!(q > 0)) return;
      ocupado = true;
      if (!p.VALIDADE) return;
      var d = new Date(String(p.VALIDADE).slice(0, 10) + 'T00:00:00');
      if (isNaN(d.getTime())) return;
      var dias = Math.round((d.getTime() - hoje.getTime()) / 86400000);
      if (dias < 0) vencido = true;
      else if (dias < 30) curto = true;
    });
    if (vencido) return 'vermelho';
    if (curto) return 'amarelo';
    if (ocupado) return 'azul';
    if (sit === 'BLOQUEADO' || tp === 'BLOQUEIO') return 'cinza';
    if (sit === 'INVENTARIO') return 'amarelo';
    if (tp === 'AVARIA') return 'laranja';
    return 'verde';
  }

  function corItem(item) {
    return hex(item.COR_CUBO || item.COR_SITUACAO);
  }

  function parar() {
    if (!estado) return;
    cancelAnimationFrame(estado.frame);
    window.removeEventListener('keydown', estado.onKey, true);
    window.removeEventListener('keyup', estado.onKeyUp, true);
    estado.canvas.removeEventListener('click', estado.onClick);
    document.removeEventListener('mousemove', estado.onMouse);
    document.removeEventListener('pointerlockchange', estado.onLock);
    if (estado.renderer) estado.renderer.dispose();
    estado = null;
  }
  window.__atlasVisaoParar = parar;

  function valorBusca(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '') : '';
  }

  function buscaDoPainel() {
    return {
      dono: valorBusca('visaoDono'),
      produto: valorBusca('visaoProduto'),
      lote: valorBusca('visaoLote'),
    };
  }

  function painelAtivo(b) {
    return !!(b && (b.dono || b.produto || b.lote));
  }

  function casaProduto(item, b) {
    return (item.PRODUTOS || []).some(function (p) {
      if (!(Number(p.QTD) > 0)) return false;
      if (b.dono && String(p.CD_DONO) !== b.dono) return false;
      if (b.produto && String(p.CODIGO || '') !== b.produto) return false;
      if (b.lote && (p.LOTE || 'UNICO') !== b.lote) return false;
      return true;
    });
  }

  function encherSelect(sel, pares, todos, atual) {
    if (!sel) return;
    sel.innerHTML = '';
    var primeiro = document.createElement('option');
    primeiro.value = '';
    primeiro.textContent = todos;
    sel.appendChild(primeiro);
    pares.forEach(function (par) {
      var o = document.createElement('option');
      o.value = par.v;
      o.textContent = par.t;
      sel.appendChild(o);
    });
    if (atual && Array.prototype.some.call(sel.options, function (o) { return o.value === atual; })) sel.value = atual;
  }

  function opcoesBusca() {
    if (!estado) return;
    var donoSel = document.getElementById('visaoDono');
    var prodSel = document.getElementById('visaoProduto');
    var loteSel = document.getElementById('visaoLote');
    if (!donoSel || !prodSel || !loteSel) return;
    var itens = [];
    estado.meshes.forEach(function (mesh) {
      (mesh.userData.item.PRODUTOS || []).forEach(function (p) {
        if (Number(p.QTD) > 0) itens.push(p);
      });
    });
    var donoAtual = donoSel.value;
    var prodAtual = prodSel.value;
    var loteAtual = loteSel.value;
    var donos = {};
    itens.forEach(function (p) {
      if (p.CD_DONO == null) return;
      donos[String(p.CD_DONO)] = p.DONO || String(p.CD_DONO);
    });
    encherSelect(donoSel, Object.keys(donos).sort().map(function (id) { return { v: id, t: donos[id] }; }), 'Todos', donoAtual);
    var dono = donoSel.value;
    var produtos = {};
    itens.forEach(function (p) {
      if (dono && String(p.CD_DONO) !== dono) return;
      if (!p.CODIGO) return;
      produtos[p.CODIGO] = p.CODIGO + (p.NOME ? ' · ' + p.NOME : '');
    });
    encherSelect(prodSel, Object.keys(produtos).sort().map(function (c) { return { v: c, t: produtos[c] }; }), 'Todos', prodAtual);
    var produto = prodSel.value;
    var lotes = {};
    itens.forEach(function (p) {
      if (dono && String(p.CD_DONO) !== dono) return;
      if (produto && String(p.CODIGO || '') !== produto) return;
      var lote = p.LOTE || 'UNICO';
      lotes[lote] = lote;
    });
    encherSelect(loteSel, Object.keys(lotes).sort().map(function (l) { return { v: l, t: l }; }), 'Todos', loteAtual);
  }

  function areaAtual() {
    return estado && estado.area ? estado.area() : '';
  }

  function filtrar() {
    if (!estado) return;
    var area = areaAtual();
    var rua = estado.rua();
    var sit = estado.situacao();
    var painel = buscaDoPainel();
    var peloPainel = painelAtivo(painel);
    var busca = window.__atlasEnderecoDestaque || null;
    var buscando = peloPainel || !!busca;
    var achados = 0;
    estado.meshes.forEach(function (mesh) {
      var item = mesh.userData.item;
      var naArea = !area || item.SETOR === area;
      mesh.visible = naArea;
      var aceso = naArea && (!rua || item.RUA === rua) && (!sit || String(item.SITUACAO || 'LIVRE') === sit);
      var achou = peloPainel ? casaProduto(item, painel) : !!(busca && busca[item.CODIGO]);
      if (achou && aceso) achados += 1;
      var cor = achou ? 0xfbbf24 : corItem(item);
      mesh.material.opacity = aceso && (!buscando || achou) ? 1 : 0.08;
      mesh.material.transparent = !(aceso && (!buscando || achou));
      mesh.material.color = new window.THREE.Color(cor);
      mesh.material.emissive = new window.THREE.Color(achou && aceso ? 0xfbbf24 : (aceso ? corItem(item) : 0x000000));
      mesh.material.emissiveIntensity = achou && aceso ? 0.55 : (aceso ? 0.06 : 0);
      mesh.material.needsUpdate = true;
      if (mesh.children[0] && mesh.children[0].material) {
        mesh.children[0].material.opacity = aceso && (!buscando || achou) ? 1 : 0.15;
        mesh.children[0].material.transparent = true;
      }
    });
    if (estado.placas) {
      estado.placas.forEach(function (placa) {
        var okArea = !area || placa.userData.setor === area;
        var okRua = !rua || placa.userData.rua === rua;
        placa.visible = okArea && okRua;
      });
    }
    if (estado.alvo) aplicarRealce(estado.alvo);
    var conta = document.getElementById('visaoBuscaConta');
    if (conta) conta.textContent = peloPainel ? (achados + (achados === 1 ? ' posição' : ' posições')) : '';
  }

  function dataCurta(v) {
    if (!v) return '—';
    var s = String(v).slice(0, 10);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    var d = new Date(v);
    if (isNaN(d.getTime())) return esc(String(v));
    return d.toLocaleString('pt-BR');
  }

  function dataHora(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (isNaN(d.getTime())) return esc(String(v));
    return d.toLocaleString('pt-BR');
  }

  function ficha(item) {
    if (!estado) return;
    var box = estado.ficha;
    if (!box) return;
    if (!item) {
      box.style.display = 'none';
      return;
    }
    var produtos = item.PRODUTOS || [];
    var endereco = esc(item.CODIGO) + ' · Rua ' + esc(item.RUA) +
      ' · Prédio ' + esc(item.MODULO) + ' · Nível ' + esc(item.NIVEL) + ' · Posição ' + esc(item.POSICAO);
    var mistura = produtos.length > 1
      ? '<span style="color:#F59E0B;font-weight:700">Mais de um produto nesta posição.</span><br><br>'
      : '';
    var lista = produtos.length
      ? mistura + produtos.map(function (p) {
        var lote = p.LOTE || p.lote || 'UNICO';
        return 'Produto ' + esc(p.CODIGO) + ' — ' + esc(p.NOME) +
          (p.DONO ? '<br>Dono ' + esc(p.DONO) : '') +
          '<br>Lote ' + esc(lote) +
          '<br>Validade ' + dataCurta(p.VALIDADE) +
          '<br>Qtd ' + esc(p.QTD) +
          '<br>Entrada no armazém ' + dataHora(p.DT_ENTRADA_ARMAZEM) +
          '<br>Entrada na posição ' + dataHora(p.DT_ENTRADA_POSICAO) +
          '<br>Endereço ' + endereco;
      }).join('<br><br>')
      : textoSemProduto(item) + '<br>Endereço ' + endereco;
    box.style.display = 'block';
    box.innerHTML = '<strong>' + esc(item.CODIGO) + '</strong><br>' + lista;
  }

  function textoSemProduto(item) {
    var sit = String(item.SITUACAO || '').toUpperCase();
    if (sit === 'BLOQUEADO') {
      return '<span style="color:#94A3B8;font-weight:700">BLOQUEADO — sem produto</span>';
    }
    if (sit === 'OCUPADO') {
      return '<span style="color:#F59E0B;font-weight:700">Cadastro OCUPADO, mas não há quantidade nesta posição</span>';
    }
    if (sit === 'INVENTARIO') {
      return '<span style="color:#EAB308;font-weight:700">EM INVENTÁRIO — sem produto</span>';
    }
    return '<span style="color:#16A34A;font-weight:700">LIVRE - Sem produto</span>';
  }

  function aplicarRealce(mesh) {
    if (!estado) return;
    if (estado.alvo && estado.alvo !== mesh) {
      var antigo = estado.alvo;
      if (antigo.userData.realce) antigo.userData.realce.visible = false;
      antigo.material.color = new window.THREE.Color(corItem(antigo.userData.item));
      antigo.material.emissive = new window.THREE.Color(corItem(antigo.userData.item));
      antigo.material.emissiveIntensity = 0.06;
    }
    estado.alvo = mesh || null;
    if (!mesh) return;
    if (mesh.userData.realce) mesh.userData.realce.visible = true;
    mesh.material.color = new window.THREE.Color(corItem(mesh.userData.item));
    mesh.material.emissive = new window.THREE.Color(corItem(mesh.userData.item));
    mesh.material.emissiveIntensity = 0.06;
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function colide(x, z) {
    var raio = 0.35;
    var area = areaAtual();
    var rua = estado.rua ? estado.rua() : '';
    for (var i = 0; i < estado.solidos.length; i += 1) {
      var b = estado.solidos[i];
      if (area && b.setor && b.setor !== area) continue;
      if (rua && b.rua && b.rua !== rua) continue;
      var cx = Math.max(b.minX, Math.min(x, b.maxX));
      var cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      var dx = x - cx;
      var dz = z - cz;
      if (dx * dx + dz * dz < raio * raio) return true;
    }
    return false;
  }

  function limitarMundo(x, z) {
    var lim = estado.limite;
    if (!lim) return { x: x, z: z };
    return {
      x: Math.max(lim.minX, Math.min(lim.maxX, x)),
      z: Math.max(lim.minZ, Math.min(lim.maxZ, z)),
    };
  }

  function rotuloRua(rua) {
    var n = String(rua == null ? '' : rua);
    if (/^\d+$/.test(n)) n = ('0' + n).slice(-2);
    return 'RUA ' + n;
  }

  function texturaCanvas(w, h, desenhar) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    desenhar(c.getContext('2d'), w, h);
    var tex = new window.THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function texturaAerea(linha1, linha2) {
    return texturaCanvas(2048, 682, function (g, w, h) {
      g.fillStyle = '#0F172A';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#FACC15';
      g.lineWidth = 28;
      g.strokeRect(16, 16, w - 32, h - 32);
      g.fillStyle = '#FFFFFF';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '700 300px Arial, sans-serif';
      g.fillText(linha1, w / 2, h * 0.40);
      g.font = '700 78px Arial, sans-serif';
      g.fillText(linha2, w / 2, h * 0.78);
    });
  }

  function texturaChao(texto) {
    return texturaCanvas(1024, 512, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      g.font = '700 210px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 28;
      g.strokeStyle = '#FFFFFF';
      g.strokeText(texto, w / 2, h / 2);
      g.fillStyle = '#FACC15';
      g.fillText(texto, w / 2, h / 2);
    });
  }

  function texturaSeta() {
    return texturaCanvas(512, 512, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#FACC15';
      g.strokeStyle = '#FFFFFF';
      g.lineWidth = 18;
      g.beginPath();
      g.moveTo(w / 2, h - 36);
      g.lineTo(w - 40, 40);
      g.lineTo(40, 40);
      g.closePath();
      g.fill();
      g.stroke();
    });
  }

  function materialChao(tex) {
    var mat = new window.THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    return mat;
  }

  function pisoLegivel(x, z, larguraZ, comprimentoX, tex) {
    var mesh = new window.THREE.Mesh(new window.THREE.PlaneGeometry(larguraZ, comprimentoX), materialChao(tex));
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.PI / 2;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.035, z);
    estado.scene.add(mesh);
    return mesh;
  }

  function criarSinalizacao() {
    var THREE = window.THREE;
    var scene = estado.scene;
    var dep = estado.deposito || {};
    var setor = estado.setor || 'A';
    var nomeDep = dep.CODIGO || dep.NOME || 'ATIV-DEP';
    var sub = (estado.setores && estado.setores.length > 1)
      ? ('AREAS ' + estado.setores.join(' ') + ' - DEP ' + nomeDep)
      : ('SETOR ' + setor + ' - DEPÓSITO ' + nomeDep);
    var texSeta = texturaSeta();
    var fim = estado.fimFace;
    var minZ = estado.limite.minZ;
    var maxZ = estado.limite.maxZ;
    var meioZ = (minZ + maxZ) / 2;
    var comprZ = Math.max(4, maxZ - minZ);
    function pisoReto(x, z, compX, largZ, cor, y) {
      var m = new THREE.Mesh(
        new THREE.BoxGeometry(compX, 0.02, largZ),
        new THREE.MeshStandardMaterial({ color: cor, roughness: 1 })
      );
      m.position.set(x, y, z);
      scene.add(m);
    }
    pisoReto(-5, meioZ, 4, comprZ, 0x475569, 0.012);
    pisoReto(fim + 5, meioZ, 4, comprZ, 0x475569, 0.012);
    estado.bordas = [];
    estado.placas = [];
    var varios = estado.setores && estado.setores.length > 1;
    var trechos = {};
    if (varios) {
      estado.meshes.forEach(function (m) {
        var item = m.userData.item;
        if (!item.RUA || !item.SETOR || item.COORD_X == null) return;
        var chave = item.RUA + '\n' + item.SETOR;
        var x = Number(item.COORD_X);
        var t = trechos[chave];
        if (!t) trechos[chave] = { rua: item.RUA, setor: item.SETOR, minX: x, maxX: x };
        else {
          t.minX = Math.min(t.minX, x);
          t.maxX = Math.max(t.maxX, x);
        }
      });
    }
    function pendurarPlaca(xPlaca, zPlaca, rua, titulo, subtitulo, setor) {
      var grupo = new THREE.Group();
      grupo.position.set(xPlaca, 0, zPlaca);
      grupo.userData.rua = rua;
      grupo.userData.setor = setor || '';
      var tex = texturaAerea(titulo, subtitulo);
      var borda = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.9, 2.56),
        new THREE.MeshBasicMaterial({ color: 0xFACC15 })
      );
      borda.position.set(0, 4.2, 0);
      borda.userData.rua = rua;
      grupo.add(borda);
      estado.bordas.push(borda);
      [-1, 1].forEach(function (lado) {
        var face = new THREE.Mesh(
          new THREE.PlaneGeometry(2.4, 0.8),
          new THREE.MeshBasicMaterial({ map: tex })
        );
        face.rotation.y = lado > 0 ? Math.PI / 2 : -Math.PI / 2;
        face.position.set(lado * 0.07, 4.2, 0);
        grupo.add(face);
      });
      [-1.05, 1.05].forEach(function (dz) {
        var cabo = new THREE.Mesh(
          new THREE.CylinderGeometry(0.015, 0.015, 3.6, 8),
          new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.4, roughness: 0.4 })
        );
        cabo.position.set(0, 6.4, dz);
        grupo.add(cabo);
      });
      scene.add(grupo);
      estado.placas.push(grupo);
    }
    estado.ruas.forEach(function (rua) {
      var c = estado.centros[rua];
      if (!c) return;
      pisoReto(( -7 + fim + 7) / 2, c.z, (fim + 7) - (-7), 2.8, 0x1e293b, 0.02);
      var titulo = rotuloRua(rua);
      var texChao = texturaChao(titulo);
      if (varios) {
        var daRua = Object.keys(trechos).map(function (k) { return trechos[k]; }).filter(function (t) {
          return t.rua === rua;
        });
        daRua.sort(function (a, b) { return a.minX - b.minX; });
        daRua.forEach(function (t) {
          var x = (t.minX + t.maxX) / 2;
          pendurarPlaca(x, c.z, rua, titulo, 'AREA ' + t.setor + ' - DEP ' + nomeDep, t.setor);
          pisoLegivel(x, c.z, 2.2, 1.2, texChao);
        });
      } else {
        var xsPlaca = [0.5];
        if (c.maxX - c.minX > 8) xsPlaca.push((c.minX + c.maxX) / 2);
        xsPlaca.forEach(function (xPlaca) {
          pendurarPlaca(xPlaca, c.z, rua, titulo, sub, setor);
        });
        var marcas = [1.2];
        var meio = (c.minX + c.maxX) / 2;
        var ponta = fim - 1.2;
        if (Math.abs(meio - marcas[0]) > 3) marcas.push(meio);
        if (Math.abs(ponta - marcas[marcas.length - 1]) > 3) marcas.push(ponta);
        marcas.forEach(function (x) { pisoLegivel(x, c.z, 2.2, 1.2, texChao); });
      }
      pisoLegivel(-3.2, c.z, 2.2, 1.2, texChao);
      pisoLegivel(-1.6, c.z, 0.9, 1.3, texSeta);
      if (estado.setores && estado.setores.length > 1 && estado.iniciosArea) {
        estado.setores.forEach(function (nomeArea) {
          var inicio = estado.iniciosArea[nomeArea];
          if (inicio == null) return;
          pisoLegivel(inicio - 1.5, c.z, 2.4, 1.4, texturaChao('AREA ' + nomeArea));
        });
      }
      pisoLegivel(fim + 1.4, c.z, 0.9, 1.3, texSeta);
      [-1.2, 1.2].forEach(function (dz) {
        var cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.16, 0.5, 12),
          new THREE.MeshStandardMaterial({ color: 0xFACC15, roughness: 0.55 })
        );
        cone.position.set(-1.15, 0.25, c.z + dz);
        scene.add(cone);
      });
    });
  }

  function detectarRua(x, z) {
    var melhor = null;
    var dist = Infinity;
    estado.ruas.forEach(function (rua) {
      var c = estado.centros[rua];
      if (!c) return;
      var d = Math.abs(z - c.z);
      if (d < dist) { dist = d; melhor = rua; }
    });
    return { rua: melhor, naRua: dist <= 1.45 };
  }

  function piscarRua(rua) {
    if (!estado || !rua) return;
    estado.piscaRua = rua;
    estado.piscaAte = performance.now() + 1000;
  }

  function atualizarPisca() {
    if (!estado || !estado.bordas) return;
    var agora = performance.now();
    var piscando = estado.piscaAte && agora < estado.piscaAte;
    var claro = piscando && Math.floor(agora / 120) % 2 === 0;
    estado.bordas.forEach(function (b) {
      var ativa = piscando && b.userData.rua === estado.piscaRua;
      b.material.color.set(ativa && claro ? 0xffffff : 0xFACC15);
    });
  }

  function direcaoChao() {
    return { x: Math.cos(estado.yaw), z: Math.sin(estado.yaw) };
  }

  function aplicarOlhar() {
    var d = direcaoChao();
    var cy = Math.cos(estado.pitch);
    var p = estado.camera.position;
    estado.camera.lookAt(p.x + d.x * cy, p.y + Math.sin(estado.pitch), p.z + d.z * cy);
  }

  function metro(n) {
    return (Math.round(Number(n) * 10) / 10).toFixed(1).replace('.', ',');
  }

  function atualizarHud() {
    if (!estado) return;
    var hud = document.getElementById('visaoHud');
    if (!hud) return;
    var p = estado.camera.position;
    var perto = null;
    var melhor = Infinity;
    estado.meshes.forEach(function (m) {
      var dx = m.position.x - p.x;
      var dz = m.position.z - p.z;
      var d = dx * dx + dz * dz;
      if (d < melhor) { melhor = d; perto = m.userData.item; }
    });
    var maxN = estado.maxNivel || 5;
    var altura = (estado.nivelAtual - 1) * Number(estado.alturaNivel || 1.5) + 1.7;
    var palco = document.getElementById('visaoPalco');
    var cheia = palco && (palco.classList.contains('visao-expandida') || document.fullscreenElement === palco);
    var travado = document.pointerLockElement === estado.canvas;
    var lugar = estado.naRua
      ? 'Você está na Rua ' + esc(estado.ruaAtual || '01')
      : 'Você está no Corredor Transversal - Escolha uma rua';
    hud.innerHTML = lugar +
      '<br>Nível ' + estado.nivelAtual + ' / ' + maxN + ' — Altura ' + metro(altura) + 'm' +
      '<br>X ' + metro(p.x) + ' · Y ' + metro(p.y) + ' · Z ' + metro(p.z) +
      '<br>Perto: ' + (perto ? esc(perto.CODIGO) : '—') +
      '<br>Mouse: ' + (travado ? 'Travado' : 'Solto') +
      '<br>Tela: ' + (cheia ? 'Cheia' : 'Normal');
  }

  function atualizarBotoes() {
    if (!estado) return;
    var i = estado.ruas.indexOf(estado.ruaAtual);
    var noInicio = i <= 0;
    var noFim = i < 0 || i >= estado.ruas.length - 1;
    var noChao = estado.nivelAtual <= 1;
    var noTopo = estado.nivelAtual >= (estado.maxNivel || 5);
    ['btnVisaoRuaAnt', 'btnVisaoRuaAntFs'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = noInicio;
    });
    ['btnVisaoRuaProx', 'btnVisaoRuaProxFs'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = noFim;
    });
    ['btnVisaoDescer', 'btnVisaoDescerFs'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = noChao;
    });
    ['btnVisaoSubir', 'btnVisaoSubirFs'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = noTopo;
    });
  }

  function desenharMini() {
    var ctx = estado.mini.getContext('2d');
    var w = estado.mini.width;
    var h = estado.mini.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    var pontos = estado.meshes.map(function (m) { return m.position; });
    if (!pontos.length) return;
    var minX = estado.limite ? estado.limite.minX : pontos[0].x;
    var maxX = estado.limite ? estado.limite.maxX : pontos[0].x;
    var minZ = estado.limite ? estado.limite.minZ : pontos[0].z;
    var maxZ = estado.limite ? estado.limite.maxZ : pontos[0].z;
    pontos.forEach(function (p) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    });
    var margem = 12;
    var dx = Math.max(1, maxX - minX);
    var dz = Math.max(1, maxZ - minZ);
    function px(x) { return margem + ((x - minX) / dx) * (w - margem * 2); }
    function pz(z) { return margem + ((z - minZ) / dz) * (h - margem * 2); }
    estado.meshes.forEach(function (m) {
      ctx.fillStyle = m.material.opacity < 1 ? '#334155' : '#86efac';
      ctx.fillRect(px(m.position.x) - 2, pz(m.position.z) - 2, 4, 4);
    });
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(px(estado.camera.position.x), pz(estado.camera.position.z), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    estado.ruas.forEach(function (rua) {
      var c = estado.centros[rua];
      if (!c) return;
      var atual = rua === estado.ruaAtual && estado.naRua;
      ctx.fillStyle = atual ? '#FACC15' : '#94a3b8';
      ctx.fillText(rotuloRua(rua), px((c.minX + c.maxX) / 2), pz(c.z) - 6);
    });
  }

  function loop() {
    if (!estado) return;
    var dt = Math.min(0.05, Math.max(0, relogio.getDelta()));
    var vel = ((keys.ShiftLeft || keys.ShiftRight) ? 8 : 4.5) * dt;
    var frente = direcaoChao();
    var direito = { x: -frente.z, z: frente.x };
    var mx = 0;
    var mz = 0;
    if (keys.KeyW || keys.ArrowUp) { mx += frente.x * vel; mz += frente.z * vel; }
    if (keys.KeyS || keys.ArrowDown) { mx -= frente.x * vel; mz -= frente.z * vel; }
    if (keys.KeyA || keys.ArrowLeft) { mx -= direito.x * vel; mz -= direito.z * vel; }
    if (keys.KeyD || keys.ArrowRight) { mx += direito.x * vel; mz += direito.z * vel; }
    var x = estado.camera.position.x;
    var z = estado.camera.position.z;
    if (!colide(x + mx, z)) x += mx;
    if (!colide(x, z + mz)) z += mz;
    var preso = limitarMundo(x, z);
    estado.camera.position.x = preso.x;
    estado.camera.position.z = preso.z;
    var lugar = detectarRua(preso.x, preso.z);
    if (lugar.rua) {
      var mudou = lugar.naRua && lugar.rua !== estado.ultimaRua;
      estado.ruaAtual = lugar.rua;
      estado.naRua = lugar.naRua;
      if (mudou) {
        estado.ultimaRua = lugar.rua;
        piscarRua(lugar.rua);
        atualizarBotoes();
      }
      if (!lugar.naRua) estado.ultimaRua = '';
    }
    atualizarPisca();
    estado.camera.position.y = (estado.nivelAtual - 1) * Number(estado.alturaNivel || 1.5) + 1.7;
    aplicarOlhar();
    if (document.pointerLockElement === estado.canvas && estado.apontar) estado.apontar(0, 0, true);
    else if (estado.mouseX && estado.apontar) estado.apontar(estado.mouseX, estado.mouseY, false);
    estado.renderer.render(estado.scene, estado.camera);
    desenharMini();
    atualizarHud();
    estado.frame = requestAnimationFrame(loop);
  }

  function colocarEmpilhadeira() {
    var THREE = window.THREE;
    var img = new Image();
    img.onload = function () {
      if (!estado) return;
      var tex = new THREE.Texture(img);
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      var altura = 2.4;
      var largura = altura * (img.width / img.height);
      var malha = new THREE.Mesh(
        new THREE.PlaneGeometry(largura, altura),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.45,
          side: THREE.DoubleSide
        })
      );
      malha.position.set(-5, altura / 2 + 0.03, -3.3);
      malha.rotation.y = Math.PI;
      malha.scale.x = -1;
      estado.scene.add(malha);
      var meia = largura * 0.36;
      estado.solidos.push({
        minX: -5 - meia,
        maxX: -5 + meia,
        minZ: -3.3 - 0.6,
        maxZ: -3.3 + 0.6
      });
    };
    img.src = '/img/empilhadeira-atlas.png';
  }

  function montar(opcoes) {
    parar();
    Object.keys(keys).forEach(function (k) { keys[k] = false; });
    var THREE = window.THREE;
    var canvas = opcoes.canvas;
    var cena = opcoes.cena || {};
    var origem = (cena.deposito) || { ORIGEM_X: 0, ORIGEM_Y: 0, ORIGEM_Z: 0 };
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1e293b);
    var camera = new THREE.PerspectiveCamera(75, 1, 0.1, 400);
    camera.position.set(1, (Number(origem.ORIGEM_Y) || 0) + 1.7, Number(origem.ORIGEM_Z) || 0);
    camera.rotation.order = 'YXZ';
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    var palco = canvas.parentElement;
    function tamanho() {
      var w = palco.clientWidth || 800;
      var h = palco.clientHeight || 520;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    }
    tamanho();
    scene.add(new THREE.AmbientLight(0xffffff, 0.42));
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.45));
    var sol = new THREE.DirectionalLight(0xfff7ed, 0.55);
    sol.position.set(8, 18, 4);
    scene.add(sol);
    var chao = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 1 })
    );
    chao.rotation.x = -Math.PI / 2;
    chao.position.y = 0;
    scene.add(chao);
    var meshes = [];
    var solidos = [];
    var ruas = {};
    (cena.enderecos || []).forEach(function (item) {
      if (item.COORD_X == null || item.COORD_Y == null || item.COORD_Z == null) return;
      var largura = Number(item.LARGURA_M) || 1.2;
      var profundidade = Number(item.PROFUNDIDADE_M) || 1;
      var altura = Number(item.ALTURA_M) || 1.5;
      var geo = new THREE.BoxGeometry(largura, altura, profundidade);
      item.COR_CUBO = corDoCubo(item);
      var mat = new THREE.MeshStandardMaterial({ color: hex(item.COR_CUBO), roughness: 0.86, metalness: 0 });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(item.COORD_X, item.COORD_Y + altura / 2, item.COORD_Z);
      mesh.rotation.y = ((Number(item.ROTACAO_Y) || 0) * Math.PI) / 180;
      mesh.userData.item = item;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x0f172a })));
      var realce = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0xFACC15, linewidth: 3 })
      );
      realce.scale.set(1.08, 1.08, 1.08);
      realce.visible = false;
      mesh.add(realce);
      mesh.userData.realce = realce;
      scene.add(mesh);
      meshes.push(mesh);
      if (item.FG_COLISAO !== 'N') {
        solidos.push({
          minX: item.COORD_X - largura / 2,
          maxX: item.COORD_X + largura / 2,
          minZ: item.COORD_Z - profundidade / 2,
          maxZ: item.COORD_Z + profundidade / 2,
          setor: item.SETOR || '',
          rua: item.RUA || '',
        });
      }
      if (item.RUA) ruas[item.RUA] = true;
    });
    var porRua = {};
    meshes.forEach(function (m) {
      var rua = m.userData.item.RUA || '';
      if (!porRua[rua]) porRua[rua] = { z: 0, n: 0, minX: m.position.x, maxX: m.position.x };
      var g = porRua[rua];
      g.z += m.position.z;
      g.n += 1;
      g.minX = Math.min(g.minX, m.position.x);
      g.maxX = Math.max(g.maxX, m.position.x);
    });
    Object.keys(porRua).forEach(function (rua) {
      var g = porRua[rua];
      var len = (g.maxX - g.minX) + 3.2;
      var faixa = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.02, 0.08),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 1 })
      );
      faixa.position.set((g.minX + g.maxX) / 2, 0.05, g.z / g.n);
      scene.add(faixa);
    });
    function apontar(px, py, centro) {
      var dica = document.getElementById('visaoDica');
      var rect = canvas.getBoundingClientRect();
      var mouse = new THREE.Vector2(centro ? 0 : ((px - rect.left) / rect.width) * 2 - 1, centro ? 0 : -((py - rect.top) / rect.height) * 2 + 1);
      var ray = new THREE.Raycaster();
      ray.setFromCamera(mouse, camera);
      var hits = ray.intersectObjects(meshes, false);
      var mesh = hits.length ? hits[0].object : null;
      var item = mesh ? mesh.userData.item : null;
      aplicarRealce(mesh);
      ficha(item || estado.fichaFixa || null);
      if (!dica) return;
      if (!item) {
        dica.style.display = 'none';
        return;
      }
      var lotesHover = (item.PRODUTOS || []).filter(function (p) { return Number(p.QTD) > 0; }).map(function (p) {
        return p.LOTE || 'UNICO';
      });
      dica.textContent = item.CODIGO + (lotesHover.length ? ' · Lote ' + lotesHover.join(', ') : '');
      dica.style.display = 'block';
      var palcoRect = canvas.parentElement.getBoundingClientRect();
      dica.style.left = ((centro ? rect.width / 2 : px - palcoRect.left) + 14) + 'px';
      dica.style.top = ((centro ? rect.height / 2 : py - palcoRect.top) + 18) + 'px';
    }
    estado = {
      scene: scene,
      camera: camera,
      renderer: renderer,
      canvas: canvas,
      mini: opcoes.mini,
      ficha: opcoes.ficha,
      meshes: meshes,
      solidos: solidos,
      ruas: Object.keys(ruas).sort(),
      rua: opcoes.rua,
      area: opcoes.area,
      situacao: opcoes.situacao,
      alturaNivel: (cena.enderecos && cena.enderecos[0] && cena.enderecos[0].ALTURA_NIVEL_M) || 1.5,
      nivelAtual: 1,
      maxNivel: 1,
      yaw: 0,
      pitch: 0,
      alvo: null,
      fichaFixa: null,
      mouseX: 0,
      mouseY: 0,
      ruaAtual: '01',
      centros: porRua,
      limite: { minX: -2, maxX: 20, minZ: -4, maxZ: 40 },
      tamanho: tamanho,
      apontar: apontar,
      onKey: function (ev) {
        if (!podeTecla(ev)) return;
        if (ev.code === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          if (document.pointerLockElement) document.exitPointerLock();
          return;
        }
        keys[ev.code] = true;
        if (/^(Key[WASDQE]|Arrow|Shift|PageUp|PageDown|KeyF)/.test(ev.code)) ev.preventDefault();
        if (ev.repeat) return;
        if (ev.code === 'KeyE') window.AtlasVisao3d.rua(1);
        else if (ev.code === 'KeyQ') window.AtlasVisao3d.rua(-1);
        else if (ev.code === 'PageUp') window.AtlasVisao3d.nivel(1);
        else if (ev.code === 'PageDown') window.AtlasVisao3d.nivel(-1);
        else if (ev.code === 'KeyF') alternarTelaCheia();
      },
      onKeyUp: function (ev) { keys[ev.code] = false; },
      onMouse: function (ev) {
        if (document.pointerLockElement === canvas) {
          estado.yaw += ev.movementX * 0.0022;
          estado.pitch -= ev.movementY * 0.0022;
          var limite = 80 * Math.PI / 180;
          estado.pitch = Math.max(-limite, Math.min(limite, estado.pitch));
          return;
        }
        estado.mouseX = ev.clientX;
        estado.mouseY = ev.clientY;
        apontar(ev.clientX, ev.clientY, false);
      },
      onClick: function (ev) {
        if (ev.target !== canvas) return;
        var travado = document.pointerLockElement === canvas;
        var rect = canvas.getBoundingClientRect();
        var mouse = new THREE.Vector2(
          travado ? 0 : ((ev.clientX - rect.left) / rect.width) * 2 - 1,
          travado ? 0 : -((ev.clientY - rect.top) / rect.height) * 2 + 1
        );
        var ray = new THREE.Raycaster();
        ray.setFromCamera(mouse, camera);
        var hits = ray.intersectObjects(meshes, false);
        if (hits.length) {
          estado.fichaFixa = hits[0].object.userData.item;
          ficha(estado.fichaFixa);
        }
        if (!travado) pedirLock();
      },
      onLock: function () { atualizarModo(); },
    };
    var minX = Infinity;
    var maxX = -Infinity;
    var minZ = Infinity;
    var maxZ = -Infinity;
    var maxY = 0;
    Object.keys(porRua).forEach(function (rua) {
      var g = porRua[rua];
      g.z = g.n ? g.z / g.n : 0;
      minX = Math.min(minX, g.minX);
      maxX = Math.max(maxX, g.maxX);
      minZ = Math.min(minZ, g.z);
      maxZ = Math.max(maxZ, g.z);
    });
    estado.meshes.forEach(function (m) { maxY = Math.max(maxY, Number(m.userData.item.COORD_Y) || 0); });
    estado.maxNivel = Math.max(1, Math.round(maxY / Number(estado.alturaNivel || 1.5)) + 1);
    var meia = 0.6;
    if (estado.meshes[0]) meia = (Number(estado.meshes[0].userData.item.LARGURA_M) || 1.2) / 2;
    estado.fimFace = maxX + meia;
    estado.limite = { minX: -7, maxX: estado.fimFace + 7, minZ: minZ - 6, maxZ: maxZ + 6 };
    estado.deposito = cena.deposito || {};
    var setoresMapa = {};
    var iniciosArea = {};
    (cena.enderecos || []).forEach(function (item) {
      if (!item.SETOR || item.COORD_X == null) return;
      setoresMapa[item.SETOR] = true;
      if (iniciosArea[item.SETOR] == null || Number(item.COORD_X) < iniciosArea[item.SETOR]) {
        iniciosArea[item.SETOR] = Number(item.COORD_X);
      }
    });
    estado.setores = Object.keys(setoresMapa).sort();
    estado.iniciosArea = iniciosArea;
    estado.setor = estado.setores[0] || 'A';
    estado.ruaAtual = estado.centros['01'] ? '01' : (estado.ruas[0] || '01');
    estado.naRua = true;
    estado.ultimaRua = estado.ruaAtual;
    criarSinalizacao();
    colocarEmpilhadeira();
    var centroInicial = estado.centros[estado.ruaAtual];
    camera.position.set(-5, 1.7, centroInicial ? centroInicial.z : 0);
    aplicarOlhar();
    atualizarBotoes();
    atualizarModo();
    window.addEventListener('keydown', estado.onKey, true);
    window.addEventListener('keyup', estado.onKeyUp, true);
    document.addEventListener('mousemove', estado.onMouse);
    canvas.addEventListener('click', estado.onClick);
    document.addEventListener('pointerlockchange', estado.onLock);
    window.addEventListener('resize', tamanho);
    opcoesBusca();
    filtrar();
    ficha(null);
    relogio = new THREE.Clock();
    loop();
  }

  window.AtlasVisao3d = {
    montar: montar,
    filtrar: filtrar,
    irParaArea: function () {
      if (!estado) return;
      filtrar();
      var nome = areaAtual();
      var y = (estado.nivelAtual - 1) * Number(estado.alturaNivel || 1.5) + 1.7;
      var rua = estado.rua ? estado.rua() : '';
      var centro = (rua && estado.centros[rua]) || estado.centros[estado.ruaAtual];
      var x = -5;
      if (nome && estado.iniciosArea && estado.iniciosArea[nome] != null) x = estado.iniciosArea[nome] - 2;
      estado.yaw = 0;
      estado.pitch = 0;
      estado.camera.position.set(x, y, centro ? centro.z : 0);
      aplicarOlhar();
    },
    opcoes: opcoesBusca,
    nivel: function (dir) {
      if (!estado) return;
      var maxNivel = estado.maxNivel || 5;
      estado.nivelAtual = Math.max(1, Math.min(maxNivel, (estado.nivelAtual || 1) + dir));
      estado.camera.position.y = (estado.nivelAtual - 1) * Number(estado.alturaNivel || 1.5) + 1.7;
      atualizarBotoes();
      atualizarHud();
    },
    resumo: function () {
      if (!estado) return null;
      var pos = estado.meshes.map(function (m) {
        return m.position.x + ',' + m.position.y + ',' + m.position.z;
      });
      return {
        n: estado.meshes.length,
        distintos: new Set(pos).size,
        camera: {
          x: estado.camera.position.x,
          y: estado.camera.position.y,
          z: estado.camera.position.z,
        },
        amostra: estado.meshes.slice(0, 2).map(function (m) {
          return m.userData.item.CODIGO + ' @ ' + m.position.x + ',' + m.position.y + ',' + m.position.z;
        }),
        veiculos: estado.veiculos || null,
        logo: !!estado.logoAplicada,
      };
    },
    rua: function (dir) {
      if (!estado || !estado.ruas.length) return;
      var i = estado.ruas.indexOf(estado.ruaAtual);
      if (i < 0) i = 0;
      var prox = estado.ruas[Math.max(0, Math.min(estado.ruas.length - 1, i + dir))];
      if (prox === estado.ruaAtual) return;
      teleportarParaRua(prox);
    },
  };

  function teleportarParaRua(novaRua) {
    var c = estado.centros[novaRua];
    estado.ruaAtual = novaRua;
    estado.naRua = true;
    estado.ultimaRua = novaRua;
    estado.yaw = 0;
    estado.pitch = 0;
    estado.camera.position.set(
      -5,
      (estado.nivelAtual - 1) * Number(estado.alturaNivel || 1.5) + 1.7,
      c ? c.z : 0
    );
    aplicarOlhar();
    piscarRua(novaRua);
    var sel = document.getElementById('visaoRua');
    if (sel) sel.value = '';
    filtrar();
    atualizarBotoes();
    atualizarHud();
    if (estado.timerVisao) clearTimeout(estado.timerVisao);
    estado.timerVisao = setTimeout(function () {
      if (!estado || estado.ruaAtual !== novaRua) return;
      var filtro = document.getElementById('visaoRua');
      if (filtro) filtro.value = '';
      filtrar();
      if (estado.yaw === 0 && estado.pitch === 0) aplicarOlhar();
    }, 500);
  }

  function visaoAtiva() {
    var tab = document.getElementById('tab-visao3d');
    var palco = document.getElementById('visaoPalco');
    if (palco && document.fullscreenElement === palco) return true;
    if (estado && document.pointerLockElement === estado.canvas) return true;
    return !!(tab && tab.classList.contains('active'));
  }

  function podeTecla(ev) {
    if (!visaoAtiva()) return false;
    var tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
    return true;
  }

  function mostrarJogar(mostrar) {
    var j = document.getElementById('visaoJogar');
    if (!j) return;
    j.style.display = mostrar ? 'block' : 'none';
  }

  function atualizarModo() {
    var palco = document.getElementById('visaoPalco');
    var travado = !!(estado && document.pointerLockElement === estado.canvas);
    var cheia = !!(palco && (palco.classList.contains('visao-expandida') || document.fullscreenElement === palco));
    if (palco) {
      palco.classList.toggle('modo-jogar', travado);
      palco.classList.toggle('modo-inspecionar', !travado);
    }
    var mira = document.getElementById('visaoMira');
    if (mira) mira.style.display = travado ? 'block' : 'none';
    mostrarJogar(!travado);
    var fechar = document.getElementById('visaoFechar');
    if (fechar) fechar.style.display = cheia ? 'block' : 'none';
    if (estado && estado.canvas) estado.canvas.style.cursor = travado ? 'none' : 'default';
  }

  function travarTeclaEsc() {
    if (navigator.keyboard && navigator.keyboard.lock) {
      navigator.keyboard.lock(['Escape']).catch(function () {});
    }
  }

  function pedirLock() {
    if (!estado || !estado.canvas || !estado.canvas.requestPointerLock) {
      mostrarJogar(true);
      return;
    }
    var pedido = estado.canvas.requestPointerLock();
    if (pedido && pedido.catch) {
      pedido.catch(function () {
        mostrarJogar(true);
        var j = document.getElementById('visaoJogar');
        if (j) j.textContent = 'O mouse não prendeu. WASD anda mesmo assim. Clique de novo para olhar.';
      });
    }
  }

  function entrarTelaCheia() {
    var palco = document.getElementById('visaoPalco');
    if (!palco) return;
    querTelaCheia = true;
    palco.classList.add('visao-expandida');
    travarTeclaEsc();
    if (palco.requestFullscreen && document.fullscreenElement !== palco) {
      var pedido = palco.requestFullscreen();
      if (pedido && pedido.then) pedido.then(travarTeclaEsc).catch(function () {});
    }
    sincronizarTelaCheia();
  }

  function sairTelaCheia() {
    var palco = document.getElementById('visaoPalco');
    saindoDeProposito = true;
    querTelaCheia = false;
    if (palco) palco.classList.remove('visao-expandida');
    if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
    if (palco && document.fullscreenElement === palco && document.exitFullscreen) document.exitFullscreen();
    sincronizarTelaCheia();
  }

  function alternarTelaCheia() {
    var palco = document.getElementById('visaoPalco');
    var cheia = palco && (palco.classList.contains('visao-expandida') || document.fullscreenElement === palco);
    if (cheia) sairTelaCheia();
    else entrarTelaCheia();
  }

  function sincronizarTelaCheia() {
    var palco = document.getElementById('visaoPalco');
    if (!document.fullscreenElement && querTelaCheia && palco) palco.classList.add('visao-expandida');
    var cheia = palco && (palco.classList.contains('visao-expandida') || document.fullscreenElement === palco);
    var barra = document.getElementById('visaoBarraFs');
    if (barra) barra.style.display = 'flex';
    var mini = document.getElementById('visaoMini');
    if (mini) {
      var lado = cheia ? 120 : 180;
      mini.width = lado;
      mini.height = lado;
      mini.style.width = lado + 'px';
      mini.style.height = lado + 'px';
    }
    if (estado && estado.tamanho) estado.tamanho();
    atualizarModo();
  }

  function ligar(id, fn) {
    var b = document.getElementById(id);
    if (!b) return;
    b.onclick = function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      fn();
    };
  }
  ligar('visaoJogar', pedirLock);
  ligar('btnVisaoExpandir', alternarTelaCheia);
  ligar('btnVisaoSairFs', sairTelaCheia);
  ligar('visaoFechar', sairTelaCheia);
  ligar('btnVisaoSubirFs', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.nivel(1); });
  ligar('btnVisaoDescerFs', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.nivel(-1); });
  ligar('btnVisaoRuaAntFs', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.rua(-1); });
  ligar('btnVisaoRuaProxFs', function () { if (window.AtlasVisao3d) window.AtlasVisao3d.rua(1); });
  if (!window.__atlasVisaoBlur) {
    window.__atlasVisaoBlur = true;
    window.addEventListener('blur', function () {
      Object.keys(keys).forEach(function (k) { keys[k] = false; });
    });
  }
  if (window.__atlasVisaoSincronizar) document.removeEventListener('fullscreenchange', window.__atlasVisaoSincronizar);
  window.__atlasVisaoSincronizar = function () {
    saindoDeProposito = false;
    sincronizarTelaCheia();
  };
  document.addEventListener('fullscreenchange', window.__atlasVisaoSincronizar);
  atualizarModo();
})();
