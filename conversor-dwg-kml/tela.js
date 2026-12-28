// Tela do conversor: abre o arquivo, mostra o desenho e gera o download.
{
  const $ = id => document.getElementById(id), C = self.Conversor;
  const ESTADOS = {
    18: 'Acre (oeste) e extremo oeste do Amazonas', 19: 'Acre e oeste do Amazonas', 20: 'Rondônia, Amazonas, Roraima e oeste de Mato Grosso',
    21: 'Mato Grosso, Mato Grosso do Sul, oeste do Pará, leste do Amazonas e oeste do RS',
    22: 'RS, SC, PR, oeste de SP, Goiás, Tocantins, Pará, Amapá, Triângulo Mineiro e leste de MT e MS',
    23: 'Leste de SP, RJ, MG, DF, Maranhão, Piauí, oeste da Bahia e leste de GO e TO', 24: 'ES, Bahia, Sergipe, Alagoas, Ceará e oeste de PE, PB e RN',
    25: 'Leste de RN, PB, PE e AL' };
  const CAPITAIS = [['Rio Branco (AC)', -9.97, -67.81], ['Maceió (AL)', -9.67, -35.74], ['Macapá (AP)', 0.03, -51.07], ['Manaus (AM)', -3.12, -60.02], ['Salvador (BA)', -12.97, -38.5], ['Fortaleza (CE)', -3.73, -38.53], ['Brasília (DF)', -15.79, -47.88], ['Vitória (ES)', -20.32, -40.34], ['Goiânia (GO)', -16.69, -49.26], ['São Luís (MA)', -2.53, -44.3], ['Cuiabá (MT)', -15.6, -56.1], ['Campo Grande (MS)', -20.44, -54.65], ['Belo Horizonte (MG)', -19.92, -43.94], ['Belém (PA)', -1.46, -48.49], ['João Pessoa (PB)', -7.12, -34.86], ['Curitiba (PR)', -25.43, -49.27], ['Recife (PE)', -8.05, -34.9], ['Teresina (PI)', -5.09, -42.8], ['Rio de Janeiro (RJ)', -22.91, -43.2], ['Natal (RN)', -5.79, -35.21], ['Porto Alegre (RS)', -30.03, -51.23], ['Porto Velho (RO)', -8.76, -63.9], ['Boa Vista (RR)', 2.82, -60.67], ['Florianópolis (SC)', -27.6, -48.55], ['São Paulo (SP)', -23.55, -46.63], ['Aracaju (SE)', -10.91, -37.07], ['Palmas (TO)', -10.18, -48.33]];
  const NOMES = { DIMENSION: 'cota', ATTDEF: 'definição de atributo', IMAGE: 'imagem', '3DSOLID': 'sólido 3D', REGION: 'região', XLINE: 'linha infinita', RAY: 'linha infinita', ACAD_TABLE: 'tabela', WIPEOUT: 'máscara', OLE2FRAME: 'objeto OLE', ACAD_PROXY_ENTITY: 'objeto de outro programa', 'INSERT sem bloco': 'bloco não encontrado', 'bloco recursivo': 'bloco que contém a si mesmo' };
  const est = { db: null, nome: '', dados: null, perto: [], longe: [], ligadas: new Set(), exemplo: false };
  const tela = $('tela'), ctx = tela.getContext('2d'), vista = { x: 0, y: 0, k: 1 };
  let mira = 0, proj = null, claudeDownloads = null, desenhar = 0;
  // Diagnóstico: cada etapa fica registrada para a pessoa poder copiar e mandar
  const diario = [], anotar = t => { diario.push(new Date().toLocaleTimeString('pt-BR') + ' ' + t); };
  const estado = (t, falha) => { $('estado').textContent = t; $('estado').className = falha ? 'erro' : ''; anotar(t); };
  addEventListener('error', e => anotar('erro: ' + e.message)); addEventListener('unhandledrejection', e => anotar('erro: ' + (e.reason?.message || e.reason)));
  const num = n => n.toLocaleString('pt-BR');
  const guardar = () => { try { localStorage.dwgkml = JSON.stringify(Object.fromEntries(['fuso', 'hemisferio', 'datum', 'espessura', 'proj4'].map(i => [i, $(i).value]))); } catch {} };

  $('fuso').innerHTML = '<option value="">Escolha</option>' + Object.keys(ESTADOS).map(z => `<option value="${z}">${z}</option>`).join('');
  const restaurar = () => { $('fuso').value = ''; try { for (const [i, v] of Object.entries(JSON.parse(localStorage.dwgkml || '{}'))) if ($(i)) $(i).value = v; } catch {} };
  restaurar();

  // ---------- Leitura ----------
  async function bytesWasm() {
    const bin = Uint8Array.from(atob(self.LIBREDWG_WASM), c => c.charCodeAt(0));
    return new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  const respirar = () => new Promise(r => setTimeout(r, 40));

  async function abrir(buffer, nome, exemplo) {
    $('legenda').textContent = `Lendo ${nome}…`; estado(`Lendo ${nome}${buffer.byteLength > 5e6 ? '. Arquivo grande: pode levar um minuto e a tela para de responder' : ''}…`); await respirar();
    const cab = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(6, buffer.byteLength)));
    const dxf = !/^(AC|MC)\d/.test(cab);
    const detalhe = `${dxf ? 'DXF' : 'versão ' + cab}, ${num(Math.ceil(buffer.byteLength / 1000))} KB`;
    try {
      if (dxf && !/\.dxf$/i.test(nome)) throw new Error(/^PK/.test(cab) ? 'Este arquivo é um .zip. Extraia o DWG de dentro dele e abra de novo.' : `“${nome}” não é um DWG: o conteúdo não começa com a marca do AutoCAD. Confira se é o arquivo certo.`);
      let db;
      try { db = self.MotorDWG.ler(buffer, dxf); } catch (e) { console.error(e); throw new Error(`Não consegui ler “${nome}” (${detalhe}). Salve-o no AutoCAD como DWG 2013 ou DXF e abra de novo. Erro: ${e.message}`); }
      const dados = extrairPrevia(db);
      if (!dados.feicoes.length) {
        const ig = Object.entries(dados.ignorados).map(([t, n]) => `${num(n)} ${NOMES[t] || t}`).join(', ');
        throw new Error(`Nada para converter em “${nome}” (${detalhe}). ` + (ig ? `Só há objetos sem suporte: ${ig}. No AutoCAD, use EXPLODE ou exporte para DWG simples.` : db.leituraParcial ? 'O arquivo parece incompleto ou danificado. Baixe-o de novo ou use o comando RECOVER do AutoCAD.' : 'O espaço Model está vazio.'));
      }
      Object.assign(est, { db, dados, nome: nome.replace(/\.(dwg|dxf)$/i, ''), exemplo });
      est.ligadas = new Set(dados.camadas.filter(c => !c.oculta).map(c => c.nome));
      if (!exemplo) restaurar();
      $('usa2').checked = false; for (const i of ['xy1', 'xy2', 'll1', 'll2']) $(i).value = ''; $('rotacao').value = '0';
      const tipo = C.reconhecer(C.separarDistantes(dados.feicoes, 1).centro);
      $('modo').value = tipo === 'graus' ? 'graus' : tipo === 'local' ? 'local' : 'utm';
      $('unidade').value = tipo === 'utm-mm' ? '0.001' : tipo === 'utm-cm' ? '0.01' : tipo === 'local' ? ({ 1: '0.0254', 2: '0.3048', 4: '0.001', 5: '0.01', 7: '1000' }[db.header?.INSUNITS] || '1') : '1';
      if (exemplo) { $('fuso').value = '23'; $('hemisferio').value = 'S'; $('datum').value = 'sirgas'; }
      listarCamadas(); atualizar(); enquadrar();
      estado(exemplo ? 'Pronto. Escolha o seu arquivo; na tela está um exemplo.' : `${nome} aberto: ${num(dados.camadas.reduce((s, c) => s + c.total, 0))} elementos.` + (proj ? '' : ' Agora informe abaixo onde ele fica no mapa.'));
      anotar(detalhe + ', coordenadas ' + tipo);
    } catch (e) {
      $('legenda').textContent = est.dados ? titulo() : 'Nenhum desenho aberto';
      $('avisos').innerHTML = ''; aviso(e.message, true); estado(`${nome} não abriu.` + (est.dados ? ' O desenho na tela ainda é o anterior.' : ''), true); anotar(detalhe + ': ' + e.message);
    }
  }
  // A tela guarda só uma parte dos desenhos enormes; o download percorre o arquivo inteiro de novo.
  const PREVIA = (navigator.deviceMemory || 8) <= 4 || matchMedia('(pointer: coarse)').matches ? 120000 : 400000;
  function extrairPrevia(db) { // conta tudo; se passar do limite, guarda só as camadas ligadas no DWG
    const op = { blocosComoPontos: $('blocos').checked, limite: PREVIA }, d = C.extrair(db, op);
    d.grande = d.cortado;
    if (d.grande) encher(db, d, new Set(d.camadas.filter(c => !c.oculta).map(c => c.nome)));
    return d;
  }
  function encher(db, d, ligadas) { // camadas leves inteiras primeiro; as pesadas dividem o espaço que sobra
    const op = { blocosComoPontos: $('blocos').checked }, leves = new Set(), pesadas = new Set(); let n = 0;
    for (const c of d.camadas.filter(c => ligadas.has(c.nome)).sort((a, b) => a.total - b.total)) if (n + c.total <= PREVIA) { n += c.total; leves.add(c.nome); } else pesadas.add(c.nome);
    if (!leves.size && !pesadas.size) return;
    const f = C.extrair(db, { ...op, camadas: leves }).feicoes;
    d.cortado = pesadas.size > 0;
    if (d.cortado) for (const x of C.extrair(db, { ...op, camadas: pesadas, limite: PREVIA - f.length }).feicoes) f.push(x);
    d.feicoes = f;
  }
  async function mudarCamadas() { // no desenho grande, a prévia é refeita só com as camadas marcadas
    if (est.dados?.grande) {
      estado('Atualizando a prévia…'); await respirar();
      encher(est.db, est.dados, est.ligadas);
      estado('Prévia atualizada.');
    }
    atualizar();
  }
  const titulo = () => est.exemplo ? 'Desenho de exemplo (fazenda fictícia)' : est.nome;
  function aviso(t, erro) { const li = document.createElement('li'); li.textContent = t; if (erro) { li.className = 'erro'; li.setAttribute('role', 'alert'); } $('avisos').append(li); }

  // ---------- Camadas ----------
  function listarCamadas() {
    const l = [...est.dados.camadas].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    $('camadas').replaceChildren(...l.map(c => {
      const r = document.createElement('label'); r.className = 'check';
      const i = Object.assign(document.createElement('input'), { type: 'checkbox', checked: est.ligadas.has(c.nome) });
      i.onchange = () => { est.ligadas[i.checked ? 'add' : 'delete'](c.nome); mudarCamadas(); };
      const cor = document.createElement('i'); cor.style.background = '#' + c.cor.toString(16).padStart(6, '0');
      const n = document.createElement('span'); n.textContent = c.nome + (c.oculta ? ' (desligada no DWG)' : '');
      const q = document.createElement('small'); q.textContent = num(c.total);
      r.append(i, cor, n, q); return r;
    }));
  }

  // ---------- Coordenadas ----------
  function par(texto) { // aceita "-15.80, -47.88", "-15,80; -47,88" e "-15,80 -47,88"
    const t = texto.trim().replace(/[°()]/g, '');
    let p = t.split(/\s*;\s*|,\s+|\s+/).filter(Boolean);
    if (p.length === 1) p = t.split(',');
    const n = p.map(v => Number(v.replace(',', '.')));
    return n.length === 2 && n.every(Number.isFinite) && p.every(Boolean) ? n : null;
  }
  function latlon(id) { const v = par($(id).value); if (!v || Math.abs(v[0]) > 90 || Math.abs(v[1]) > 180) return null; return v; }

  function montarProjecao() {
    const modo = $('modo').value, unidade = +$('unidade').value;
    if (modo === 'utm') { if (!$('fuso').value) throw new Error('Escolha o fuso UTM. Ele costuma estar no carimbo ou no memorial descritivo.'); return C.criarProjecao(proj4, { modo, unidade, datum: $('datum').value, fuso: +$('fuso').value, sul: $('hemisferio').value === 'S' }); }
    if (modo === 'graus') return C.criarProjecao(proj4, { modo, datum: $('datum').value });
    if (modo === 'proj4') {
      if (!/\+proj=/.test($('proj4').value)) throw new Error('Cole a definição proj4 do sistema de coordenadas.');
      try { return C.criarProjecao(proj4, { modo, texto: $('proj4').value.trim(), unidade }); } catch { throw new Error('Essa definição proj4 não foi reconhecida.'); }
    }
    const p = [1, 2].slice(0, $('usa2').checked ? 2 : 1).map(i => {
      const xy = par($('xy' + i).value), ll = latlon('ll' + i);
      if (!xy) throw new Error(`Marque o ponto ${i} no desenho.`);
      if (!ll) throw new Error(`Informe a latitude e a longitude do ponto ${i}.`);
      return { xy, latlon: ll };
    });
    const rotacao = Number($('rotacao').value.replace(',', '.'));
    if (!p[1] && !Number.isFinite(rotacao)) throw new Error('A rotação precisa ser um número.');
    return C.criarProjecao(proj4, { modo, unidade, p1: p[0], p2: p[1], rotacao });
  }
  const km = (a, b) => { const r = Math.PI / 180, s = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(s)); };

  function escolhidas() { return ($('longe').checked ? est.perto : est.dados.feicoes).filter(f => est.ligadas.has(f.camada) && ($('textos').checked || f.tipo !== 'texto')); }

  function atualizar() {
    if (!est.dados) return;
    const modo = $('modo').value, mostra = (id, v) => { $(id).hidden = !v; };
    mostra('g-utm', modo === 'utm'); mostra('estados', modo === 'utm' && $('fuso').value); mostra('g-datum', modo === 'utm' || modo === 'graus');
    mostra('g-proj4', modo === 'proj4'); mostra('g-local', modo === 'local'); mostra('g-p2', $('usa2').checked);
    mostra('g-rot', !$('usa2').checked); mostra('g-unidade', modo !== 'graus' && !(modo === 'local' && $('usa2').checked));
    $('estados').textContent = ESTADOS[$('fuso').value] ? 'Cobre: ' + ESTADOS[$('fuso').value] + '.' : '';

    const mpu = modo === 'graus' ? 111000 : +$('unidade').value, s = C.separarDistantes(est.dados.feicoes, mpu);
    est.perto = s.perto; est.longe = s.longe; est.centro = s.centro; est.raio = s.limite;
    $('legenda').textContent = titulo();
    $('avisos').innerHTML = '';
    if (est.db.leituraParcial) aviso('O arquivo tem trechos com defeito e pode ter sido lido só em parte. Compare com o original antes de usar o KML.', true);
    const ig = Object.entries(est.dados.ignorados);
    if (ig.length) aviso('Não convertidos: ' + ig.map(([t, n]) => `${num(n)} ${NOMES[t] || t}`).join(', ') + '.');
    if (est.dados.xrefs.length) aviso('O desenho depende de arquivos externos (XREF) que não vêm dentro dele: ' + est.dados.xrefs.join(', ') + '. Converta-os separadamente.');
    if (est.dados.folha) aviso('O espaço Model está vazio. Estou usando o desenho do layout (folha), que normalmente não tem coordenadas reais.');
    const marcadas = est.dados.camadas.filter(c => est.ligadas.has(c.nome)), qtd = marcadas.reduce((t, c) => t + c.total, 0);
    if (est.dados.interrompido) aviso('O desenho tem blocos dentro de blocos que passam de 30 milhões de peças, e a leitura parou aí. Marque “Cada bloco vira um ponto” para converter tudo.', true);
    if (est.dados.cortado) aviso(`Desenho muito grande: a tela mostra só uma parte, mas o download leva todos os ${num(qtd)} elementos marcados.`);
    if (qtd > 150000) {
      const pesadas = [...marcadas].sort((a, b) => b.total - a.total).slice(0, 3).map(c => `${c.nome} (${num(c.total)})`).join(', ');
      aviso(`O Google Earth costuma travar com tantos elementos. Desmarque o que não precisa, começando pelas camadas mais pesadas: ${pesadas}.` + ($('blocos').checked ? '' : ' Transformar cada bloco em um ponto também ajuda.'));
    }
    if (s.longe.length) aviso(`${num(s.longe.length)} elemento(s) muito longe do restante do desenho ${$('longe').checked ? 'ficarão de fora' : 'serão incluídos'}.`);

    proj = null; let msg = '', centro = null;
    const f = est.visiveis = escolhidas();
    try {
      proj = montarProjecao();
      const b = C.limites(f.length ? f : est.perto), [lon, lat] = proj([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Com esses ajustes o desenho cai fora do mapa. Confira as coordenadas e a unidade.');
      centro = [lat, lon];
    } catch (e) { proj = null; msg = e.message; }
    const L = $('local'); L.className = msg ? 'erro' : ''; L.textContent = msg;
    if (centro) {
      const [n, d] = CAPITAIS.map(c => [c[0], km(centro, [c[1], c[2]])]).sort((a, b) => a[1] - b[1])[0], c = centro.map(v => v.toFixed(6)).join(',');
      L.textContent = `Centro do desenho a ${d < 1 ? 'menos de 1' : num(Math.round(d))} km de ${n}. `;
      if ($('usa2').checked && modo === 'local') L.append(`Escala ${proj.escala.toPrecision(5).replace('.', ',')} m por unidade, rotação ${proj.rotacao.toFixed(2).replace('.', ',')}°. `);
      L.append(Object.assign(document.createElement('a'), { href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c), target: '_blank', rel: 'noopener', textContent: 'Conferir no Google Maps' }));
    }
    $('resumo').textContent = msg ? 'Falta definir onde fica no mapa.' : f.length ? `${num(est.dados.grande ? qtd : f.length)} elementos em ${num(marcadas.length)} camada(s).` : 'Marque ao menos uma camada.';
    $('baixar').disabled = $('baixarkmz').disabled = !proj || !f.length;
    pintar();
  }

  // ---------- Desenho ----------
  function enquadrar() {
    const f = est.dados && est.visiveis; if (!f) return;
    const b = C.limites(f.length ? f : est.dados.feicoes), w = tela.clientWidth, h = tela.clientHeight;
    vista.x = (b[0] + b[2]) / 2; vista.y = (b[1] + b[3]) / 2;
    vista.k = Math.min(w / ((b[2] - b[0]) || 1), h / ((b[3] - b[1]) || 1)) * 0.8 || 1; pintar();
  }
  const paraTela = p => [(p[0] - vista.x) * vista.k + tela.clientWidth / 2, tela.clientHeight / 2 - (p[1] - vista.y) * vista.k];
  const paraDesenho = (x, y) => [(x - tela.clientWidth / 2) / vista.k + vista.x, (tela.clientHeight / 2 - y) / vista.k + vista.y];
  function pintar() { if (!desenhar) desenhar = requestAnimationFrame(() => { desenhar = 0; quadro(); }); }
  let parou = 0;
  function mexendo() { clearTimeout(parou); parou = setTimeout(() => { parou = 0; pintar(); }, 180); pintar(); }
  function quadro() {
    const r = Math.min(2, devicePixelRatio || 1), w = tela.clientWidth, h = tela.clientHeight;
    if (tela.width !== Math.round(w * r) || tela.height !== Math.round(h * r)) { tela.width = Math.round(w * r); tela.height = Math.round(h * r); }
    ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, w, h);
    if (!est.dados) return;
    const cores = new Map(), passo = parou ? Math.ceil(est.visiveis.length / 40000) : 1, preencher = $('preencher').checked;
    for (let i = 0; i < est.visiveis.length; i += passo) { const f = est.visiveis[i]; if (!cores.has(f.cor)) cores.set(f.cor, []); cores.get(f.cor).push(f); }
    ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.font = '13px system-ui, sans-serif';
    const traco = g => g.forEach((p, i) => { const q = paraTela(p); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
    let nomes = 0;
    for (const [c, l] of cores) {
      ctx.strokeStyle = ctx.fillStyle = c === 0 ? '#8a8a84' : '#' + c.toString(16).padStart(6, '0'); // preto não aparece no fundo escuro
      for (const f of l) if (f.tipo === 'poligono' && (f.cheio || preencher)) { ctx.globalAlpha = 0.35; ctx.beginPath(); f.aneis.forEach(traco); ctx.fill('evenodd'); ctx.globalAlpha = 1; }
      ctx.beginPath(); for (const f of l) if (f.tipo === 'linha') traco(f.pts); else if (f.tipo === 'poligono') f.aneis.forEach(traco); ctx.stroke();
      for (const f of l) if (f.tipo === 'ponto' || f.tipo === 'texto') {
        const [x, y] = paraTela(f.pts[0]); if (x < -200 || y < -20 || x > w + 20 || y > h + 20) continue;
        if (f.tipo === 'ponto') ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
        if (f.nome && nomes++ < 400) f.nome.split('\n').forEach((t, i) => ctx.fillText(t.slice(0, 60), x + (f.tipo === 'ponto' ? 6 : 0), y + i * 16));
      }
    }
    if ($('modo').value === 'local') for (const i of $('usa2').checked ? [1, 2] : [1]) {
      const v = par($('xy' + i).value); if (!v) continue; const [x, y] = paraTela(v);
      ctx.strokeStyle = ctx.fillStyle = '#ffe600'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y); ctx.moveTo(x, y - 14); ctx.lineTo(x, y + 14); ctx.stroke(); ctx.fillText('Ponto ' + i, x + 14, y - 10);
    }
  }
  function zoom(f, x = tela.clientWidth / 2, y = tela.clientHeight / 2) { const a = paraDesenho(x, y); vista.k *= f; const b = paraDesenho(x, y); vista.x += a[0] - b[0]; vista.y += a[1] - b[1]; mexendo(); }
  function vertice(x, y) { // gruda no vértice mais próximo, até 16 px
    let m = 16, r = paraDesenho(x, y);
    for (const f of est.visiveis) for (const g of f.aneis || [f.pts]) for (const p of g) { const q = paraTela(p), d = Math.hypot(q[0] - x, q[1] - y); if (d < m) { m = d; r = p; } }
    return r;
  }
  const dedos = new Map(); let andou = 0;
  const local = e => { const b = tela.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  tela.onpointerdown = e => { tela.setPointerCapture(e.pointerId); if (!dedos.size) andou = 0; dedos.set(e.pointerId, local(e)); };
  tela.onpointermove = e => {
    const p = local(e);
    if (est.dados && e.pointerType === 'mouse') { const d = paraDesenho(...p); $('pos').textContent = `X ${d[0].toFixed(2)}   Y ${d[1].toFixed(2)}`; }
    const a = dedos.get(e.pointerId); if (!a) return;
    if (dedos.size === 1) { vista.x -= (p[0] - a[0]) / vista.k; vista.y += (p[1] - a[1]) / vista.k; andou += Math.hypot(p[0] - a[0], p[1] - a[1]); }
    else { const o = [...dedos].find(([i]) => i !== e.pointerId)[1], d0 = Math.hypot(a[0] - o[0], a[1] - o[1]), d1 = Math.hypot(p[0] - o[0], p[1] - o[1]); andou += 99; if (d0 && d1) zoom(d1 / d0, o[0], o[1]); }
    dedos.set(e.pointerId, p); mexendo();
  };
  tela.onpointerup = tela.onpointercancel = e => {
    const p = local(e), unico = dedos.size === 1; dedos.delete(e.pointerId);
    if (!mira || !unico || andou > 6 || e.type !== 'pointerup' || !est.dados) return;
    const v = vertice(...p); $('xy' + mira).value = v[0].toFixed(3) + '; ' + v[1].toFixed(3); const i = mira; mirar(0); atualizar(); $('ll' + i).focus({ preventScroll: innerWidth > 680 });
  };
  tela.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), ...local(e)); }, { passive: false });
  function mirar(i) { mira = i; tela.classList.toggle('mira', !!i); $('legenda').textContent = i ? `Toque no desenho para marcar o ponto ${i}` : titulo(); if (i) $('palco').scrollIntoView({ block: 'nearest' }); }
  $('mais').onclick = () => zoom(1.4); $('menos').onclick = () => zoom(1 / 1.4); $('tudo').onclick = enquadrar;
  $('marca1').onclick = () => mirar(1); $('marca2').onclick = () => mirar(2);
  const ro = new ResizeObserver(() => pintar()); ro.observe(tela);

  // ---------- Download ----------
  const tabela = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  async function compactar(nome, blob) { // zip com um único arquivo; um KMZ é exatamente isso
    let crc = ~0; // aos poucos, para não carregar um KML enorme inteiro na memória
    const somar = new TransformStream({ transform(b, c) { for (let i = 0; i < b.length; i++) crc = tabela[(crc ^ b[i]) & 255] ^ (crc >>> 8); c.enqueue(b); } });
    const comp = await new Response(blob.stream().pipeThrough(somar).pipeThrough(new CompressionStream('deflate-raw'))).blob();
    crc = ~crc >>> 0;
    const n = new TextEncoder().encode(nome);
    const cab = central => { const v = new DataView(new ArrayBuffer(central ? 46 : 30)); let o = 0; const u2 = x => { v.setUint16(o, x, true); o += 2; }, u4 = x => { v.setUint32(o, x, true); o += 4; };
      u4(central ? 0x02014b50 : 0x04034b50); if (central) u2(20); u2(20); u2(0x800); u2(8); u2(0); u2(0x21); u4(crc); u4(comp.size); u4(blob.size); u2(n.length); u2(0); if (central) { u2(0); u2(0); u2(0); u4(0); u4(0); } return v.buffer; };
    const fim = new DataView(new ArrayBuffer(22)); fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, 1, true); fim.setUint16(10, 1, true); fim.setUint32(12, 46 + n.length, true); fim.setUint32(16, 30 + n.length + comp.size, true);
    return new Blob([cab(false), n, comp, cab(true), n, fim.buffer], { type: 'application/vnd.google-earth.kmz' });
  }
  async function baixar(kmz) {
    const botoes = [$('baixar'), $('baixarkmz')]; botoes.forEach(b => { b.disabled = true; });
    $('resumo').textContent = est.dados.grande ? 'Gerando o arquivo. Pode levar alguns minutos e a tela para de responder…' : 'Gerando o arquivo…'; await respirar();
    try {
      const opcoes = { nome: est.nome, comAltitude: $('altitude').checked, preencher: $('preencher').checked, espessura: +$('espessura').value, Blob };
      let r;
      if (est.dados.grande) {
        const k = C.criarKML(proj, opcoes), semTexto = !$('textos').checked, perto = $('longe').checked, [cx, cy] = est.centro;
        C.extrair(est.db, { blocosComoPontos: $('blocos').checked, camadas: est.ligadas, emitir: f => {
          if (semTexto && f.tipo === 'texto') return;
          const p = C.pontoDe(f); if (perto && Math.hypot(p[0] - cx, p[1] - cy) > est.raio) return;
          k.add(f);
        } });
        r = k.fim();
      } else r = C.gerarKML(est.visiveis, proj, opcoes);
      if (!r.total) throw new Error('Nenhum elemento caiu dentro do mapa. Confira o fuso e a unidade.');
      const base = est.nome.replace(/[\\/:*?"<>|]/g, '_') || 'desenho', kml = new Blob(r.partes, { type: 'application/vnd.google-earth.kml+xml' });
      let nome = base + (kmz ? '.kmz' : '.kml'), blob = kmz ? await compactar(base + '.kml', kml) : kml;
      if (claudeDownloads) { // dentro do Claude só alguns formatos podem ser salvos: o KML vai dentro de um .zip
        nome = base + '.zip'; blob = await compactar(base + '.kml', kml); await claudeDownloads.save({ filename: nome, data: blob });
      } else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nome }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      const tam = blob.size > 1e6 ? (blob.size / 1e6).toFixed(1).replace('.', ',') + ' MB' : num(Math.ceil(blob.size / 1000)) + ' KB';
      $('resumo').textContent = `${nome} pronto: ${num(r.total)} elementos, ${tam}.` + (r.fora ? ` ${num(r.fora)} ficaram de fora por cair fora do mapa.` : '') + (claudeDownloads ? ' Extraia o KML do .zip para abrir no Google Earth.' : '');
    } catch (e) { $('resumo').textContent = e?.code === 'declined' ? 'Download cancelado.' : e?.code ? 'Não foi possível salvar aqui. Abra esta página no navegador do computador.' : e.message; }
    botoes.forEach(b => { b.disabled = false; });
  }
  $('baixar').onclick = () => baixar(false); $('baixarkmz').onclick = () => baixar(true);

  // ---------- Eventos ----------
  for (const i of ['modo', 'fuso', 'hemisferio', 'datum', 'unidade', 'usa2', 'textos', 'preencher', 'altitude', 'longe', 'espessura']) $(i).addEventListener('change', () => { if (!est.exemplo) guardar(); atualizar(); });
  for (const i of ['proj4', 'xy1', 'xy2', 'll1', 'll2', 'rotacao']) $(i).addEventListener('input', atualizar);
  $('blocos').onchange = () => {
    if (!est.db) return; const antes = new Set(est.dados.camadas.map(c => c.nome));
    est.dados = extrairPrevia(est.db);
    for (const c of est.dados.camadas) if (!antes.has(c.nome) && !c.oculta) est.ligadas.add(c.nome);
    listarCamadas(); mudarCamadas();
  };
  $('todas').onclick = () => { est.dados?.camadas.forEach(c => est.ligadas.add(c.nome)); if (est.dados) listarCamadas(); mudarCamadas(); };
  $('nenhuma').onclick = () => { est.ligadas.clear(); if (est.dados) listarCamadas(); mudarCamadas(); };
  async function receber(f) {
    if (!f || $('arquivo').disabled) return;
    $('avisos').innerHTML = ''; $('legenda').textContent = `Lendo ${f.name}…`;
    let b; estado(`Recebendo ${f.name}…`); await respirar();
    try { b = await f.arrayBuffer(); if (!b.byteLength) throw new Error('vazio'); } catch (e) {
      console.error(e); $('legenda').textContent = titulo(); estado(`${f.name} não abriu.`, true); anotar('leitura: ' + e.message);
      return aviso(`O aparelho não entregou o conteúdo de “${f.name}”. Se ele está no Google Drive, OneDrive, iCloud ou WhatsApp, salve-o antes na memória do aparelho e abra de lá.`, true);
    }
    await abrir(b, f.name, false);
  }
  // limpar o campo só depois da leitura: em alguns celulares, limpar antes invalida o arquivo
  $('arquivo').onchange = async e => { const c = e.target; await receber(c.files[0]); c.value = ''; };
  addEventListener('dragover', e => { e.preventDefault(); $('palco').classList.add('solta'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('palco').classList.remove('solta'); });
  addEventListener('drop', e => { e.preventDefault(); $('palco').classList.remove('solta'); receber(e.dataTransfer.files[0]); });

  $('copiar').onclick = async () => {
    const t = [navigator.userAgent, 'memória ' + (navigator.deviceMemory || '?') + ' GB', ...diario].join('\n');
    try { await navigator.clipboard.writeText(t); $('copiar').textContent = 'Copiado. Cole na conversa'; } catch { const p = document.createElement('textarea'); p.value = t; p.rows = 8; p.readOnly = true; p.style.width = '100%'; $('copiar').replaceWith(p); p.select(); }
  };
  self.claude?.use?.('downloads').then(d => { if (d) { claudeDownloads = d; $('baixar').textContent = 'Baixar KML (em .zip)'; $('baixarkmz').hidden = true; } }).catch(() => {});

  (async () => {
    try {
      if (!self.DecompressionStream) throw new Error('Este navegador é antigo demais. Atualize-o ou use o Chrome, Edge, Firefox ou Safari recentes.');
      await respirar(); await self.MotorDWG.iniciar(await bytesWasm()); $('arquivo').disabled = false; $('abrir').classList.remove('espera');
      await abrir(Uint8Array.from(atob(self.EXEMPLO_DWG), c => c.charCodeAt(0)).buffer, 'exemplo.dwg', true);
    } catch (e) { console.error(e); $('legenda').textContent = 'O leitor de DWG não abriu'; estado('O leitor não iniciou.', true); anotar(e.message); aviso('O leitor não iniciou neste aparelho. Atualize o navegador ou use o computador. Erro: ' + e.message, true); }
  })();
}
