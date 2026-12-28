// Núcleo do conversor DWG -> KML. Não depende da tela: roda no navegador e no Node.
// 1) extrair(): banco do LibreDWG -> lista de feições em coordenadas do desenho
// 2) criarProjecao(): coordenadas do desenho -> longitude/latitude
// 3) gerarKML(): feições + projeção -> texto KML
(function (raiz) {
  'use strict';

  const PASSO = Math.PI / 36; // curvas viram segmentos de no máximo 5 graus
  const MAX_VISITAS = 30e6; // proteção contra blocos aninhados que explodem sem fim

  // ---------- Cores ----------
  const BASICAS = { 1: 0xff0000, 2: 0xffff00, 3: 0x00ff00, 4: 0x00ffff, 5: 0x0000ff, 6: 0xff00ff, 7: 0xffffff, 8: 0x808080, 9: 0xc0c0c0,
    250: 0x333333, 251: 0x505050, 252: 0x696969, 253: 0x828282, 254: 0xbebebe, 255: 0xffffff };
  function corACI(i) {
    if (BASICAS[i] !== undefined) return BASICAS[i];
    if (!(i >= 10 && i < 250)) return 0xffffff;
    const matiz = (Math.floor(i / 10) - 1) * 15, v = [1, 0.8, 0.6, 0.5, 0.3][Math.floor((i % 10) / 2)], s = i % 2 ? 0.5 : 1;
    const canal = n => { const k = (n + matiz / 60) % 6; return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))); };
    return (canal(5) << 16) | (canal(3) << 8) | canal(1);
  }

  // ---------- Matrizes afins 3x4 (linha a linha) ----------
  const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  function mult(a, b) {
    const r = new Array(12);
    for (let l = 0; l < 3; l++) for (let c = 0; c < 4; c++)
      r[l * 4 + c] = a[l * 4] * b[c] + a[l * 4 + 1] * b[4 + c] + a[l * 4 + 2] * b[8 + c] + (c === 3 ? a[l * 4 + 3] : 0);
    return r;
  }
  const aplicar = (m, p) => {
    const x = p.x || 0, y = p.y || 0, z = p.z || 0;
    return [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
  };
  const mover = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
  const escalar = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
  const girar = a => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; };
  const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const n = Math.hypot(...v) || 1; return v.map(k => k / n); };
  // "Arbitrary axis algorithm" do AutoCAD: sistema do objeto (OCS) -> sistema mundial
  function ocs(n) {
    if (!n || (!n.x && !n.y) && !(n.z < 0)) return IDENT;
    const z = unit([n.x, n.y, n.z]);
    const x = unit(Math.abs(z[0]) < 1 / 64 && Math.abs(z[1]) < 1 / 64 ? cruz([0, 1, 0], z) : cruz([0, 0, 1], z)), y = cruz(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0];
  }

  // ---------- Curvas ----------
  function arco(cx, cy, z, r, ini, varredura) {
    const n = Math.max(2, Math.ceil(Math.abs(varredura) / PASSO)), pts = [];
    for (let i = 0; i <= n; i++) { const a = ini + varredura * i / n; pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), z }); }
    return pts;
  }
  const varreduraCCW = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d <= 1e-9) d += 2 * Math.PI; return d; };

  function comBulges(vs, fechada, z) {
    const pts = [], n = vs.length;
    for (let i = 0; i < n; i++) {
      const a = vs[i], b = vs[(i + 1) % n];
      pts.push({ x: a.x, y: a.y, z });
      if (!a.bulge || (i === n - 1 && !fechada)) continue;
      const dx = b.x - a.x, dy = b.y - a.y, corda = Math.hypot(dx, dy);
      if (!corda) continue;
      const teta = 4 * Math.atan(a.bulge), h = (1 - a.bulge * a.bulge) / (4 * a.bulge);
      const cx = (a.x + b.x) / 2 - dy * h, cy = (a.y + b.y) / 2 + dx * h;
      pts.push(...arco(cx, cy, z, Math.hypot(a.x - cx, a.y - cy), Math.atan2(a.y - cy, a.x - cx), teta).slice(1, -1));
    }
    if (fechada && n) pts.push({ ...pts[0] });
    return pts;
  }

  function elipse(c, eixo, menor, ini, varredura) {
    const n = Math.max(4, Math.ceil(Math.abs(varredura) / PASSO)), pts = [];
    for (let i = 0; i <= n; i++) {
      const t = ini + varredura * i / n, co = Math.cos(t), se = Math.sin(t);
      pts.push({ x: c.x + eixo.x * co + menor.x * se, y: c.y + eixo.y * co + menor.y * se, z: (c.z || 0) + (eixo.z || 0) * co + (menor.z || 0) * se });
    }
    return pts;
  }

  function spline(grau, nos, ctrl, pesos, ajuste) {
    if (ctrl && ctrl.length > grau && nos && nos.length >= ctrl.length + grau + 1) {
      const n = ctrl.length, ini = nos[grau], fim = nos[n], pts = [];
      const q = Math.min(2000, Math.max(16, (n - grau) * 8));
      for (let i = 0; i <= q; i++) {
        const t = ini + (fim - ini) * i / q;
        let k = grau; while (k < n - 1 && t >= nos[k + 1]) k++;
        const d = [];
        for (let j = 0; j <= grau; j++) { const p = ctrl[j + k - grau], w = (pesos && pesos[j + k - grau]) || p.weight || p.w || 1; d.push([p.x * w, p.y * w, (p.z || 0) * w, w]); }
        for (let r = 1; r <= grau; r++) for (let j = grau; j >= r; j--) {
          const e = j + k - grau, den = nos[e + grau - r + 1] - nos[e], al = den ? (t - nos[e]) / den : 0;
          for (let m = 0; m < 4; m++) d[j][m] = (1 - al) * d[j - 1][m] + al * d[j][m];
        }
        const w = d[grau][3]; pts.push({ x: d[grau][0] / w, y: d[grau][1] / w, z: d[grau][2] / w });
      }
      return pts;
    }
    const f = ajuste && ajuste.length > 1 ? ajuste : ctrl || [];
    if (f.length < 3) return f;
    const pts = [f[0]]; // só pontos de ajuste: Catmull-Rom passando por todos
    for (let i = 0; i < f.length - 1; i++) {
      const a = f[i - 1] || f[i], b = f[i], c = f[i + 1], d = f[i + 2] || c;
      for (let s = 1; s <= 8; s++) {
        const t = s / 8, g = k => 0.5 * (2 * (b[k] || 0) + ((c[k] || 0) - (a[k] || 0)) * t + (2 * (a[k] || 0) - 5 * (b[k] || 0) + 4 * (c[k] || 0) - (d[k] || 0)) * t * t + (3 * (b[k] || 0) - (a[k] || 0) - 3 * (c[k] || 0) + (d[k] || 0)) * t * t * t);
        pts.push({ x: g('x'), y: g('y'), z: g('z') });
      }
    }
    return pts;
  }

  // ---------- Textos ----------
  function limparTexto(t, mtext) {
    let s = String(t ?? '');
    s = s.replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    if (mtext) {
      s = s.replace(/\\\\/g, '\u0001').replace(/\\\{/g, '\u0002').replace(/\\\}/g, '\u0003')
        .replace(/\\P/g, '\n').replace(/\\~/g, ' ')
        .replace(/\\S([^;]*?)[#^\/]([^;]*);/g, '$1/$2')
        .replace(/\\[ACFHQTWacfhqtwp][^;\\{}]*;/g, '').replace(/\\[LlOoKkNX]/g, '').replace(/[{}]/g, '')
        .replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
    }
    return s.replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±').replace(/%%[uok]/gi, '').replace(/%%%/g, '%').trim();
  }

  // ---------- Contornos de hachura: externo + furos ----------
  function area(r) { let s = 0; for (let i = 0; i < r.length - 1; i++) s += (r[i][0] - r[0][0]) * (r[i + 1][1] - r[0][1]) - (r[i + 1][0] - r[0][0]) * (r[i][1] - r[0][1]); return s / 2; }
  function dentro(p, r) {
    let d = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d;
    return d;
  }
  function agruparAneis(aneis) {
    const l = aneis.map(r => ({ r, a: Math.abs(area(r)), pai: null, nivel: 0 })).filter(o => o.a > 0).sort((x, y) => y.a - x.a);
    l.forEach((o, i) => {
      for (let j = i - 1; j >= 0; j--) if (dentro(o.r[0], l[j].r)) { o.pai = l[j]; o.nivel = l[j].nivel + 1; break; }
      o.aneis = [o.r];
      if (o.nivel % 2) o.pai.aneis.push(o.r);
    });
    return l.filter(o => o.nivel % 2 === 0).map(o => o.aneis);
  }
  function aresta(e) {
    if (e.type === 1) return [e.start, e.end];
    if (e.type === 4) return spline(e.degree, e.knots, e.controlPoints, null, e.fitDatum);
    // Em arestas horárias o DWG guarda os ângulos com sinal trocado
    const horario = e.isCCW === false || e.isCCW === 0, v = varreduraCCW(e.startAngle, e.endAngle);
    const ini = horario ? -e.startAngle : e.startAngle, varr = horario ? -v : v;
    if (e.type === 2) return arco(e.center.x, e.center.y, 0, e.radius, ini, varr);
    if (e.type === 3) { const k = e.lengthOfMinorAxis; return elipse(e.center, e.end, { x: -e.end.y * k, y: e.end.x * k }, ini, varr); }
    return [];
  }
  function contorno(c) {
    if (c.vertices) return comBulges(c.vertices, true, 0);
    const pts = [], restantes = (c.edges || []).map(aresta).filter(a => a.length);
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    for (let i = 0; i < restantes.length; i++) {
      let a = restantes[i];
      if (pts.length) { const f = pts[pts.length - 1]; if (d(f, a[a.length - 1]) < d(f, a[0])) a = [...a].reverse(); }
      else if (restantes[1]) { const b = restantes[1], g = p => Math.min(d(p, b[0]), d(p, b[b.length - 1])); if (g(a[0]) < g(a[a.length - 1])) a = [...a].reverse(); }
      pts.push(...a);
    }
    if (pts.length) pts.push({ ...pts[0] });
    return pts;
  }

  // ---------- Extração ----------
  // Feição: {camada, cor, tipo:'linha'|'poligono'|'ponto'|'texto', pts | aneis, nome, dados, cheio}
  // opcoes.limite: quantas feições guardar (as demais só são contadas, sem gastar memória)
  // opcoes.camadas: Set com os nomes a extrair; opcoes.emitir: recebe cada feição em vez de guardá-la, sem limite
  function extrair(db, opcoes) {
    const op = Object.assign({ blocosComoPontos: false, limite: Infinity, camadas: null, emitir: null }, opcoes);
    const camadas = new Map(), blocos = new Map(), feicoes = [], ignorados = {}, xrefs = new Set();
    let cortado = false, interrompido = false, visitas = 0;
    for (const c of db.tables.LAYER.entries) {
      const idx = Math.abs(c.colorIndex);
      camadas.set(c.name, { nome: c.name, cor: idx >= 1 && idx <= 255 ? corACI(idx) : (c.color ?? 0xffffff), oculta: !!(c.frozen || c.off || c.colorIndex < 0), total: 0 });
    }
    for (const b of db.tables.BLOCK_RECORD.entries) blocos.set(b.name.toUpperCase(), b);
    const modelo = blocos.get('*MODEL_SPACE');
    let lista = modelo ? modelo.entities : db.entities.filter(e => !e.isInPaperSpace), folha = false;
    if (!lista.length) { // desenho feito direto no layout: usa a folha com mais elementos
      const f = [...blocos].filter(([n]) => n.startsWith('*PAPER_SPACE')).map(([, b]) => b.entities).sort((a, b) => b.length - a.length)[0];
      if (f && f.some(e => e.type !== 'VIEWPORT')) { lista = f; folha = true; }
    }
    if (db.desconhecidos) ignorados['tipo desconhecido'] = db.desconhecidos;
    const ignorar = t => { ignorados[t] = (ignorados[t] || 0) + 1; };

    function contar(ctx, n) {
      if (!camadas.has(ctx.camada)) camadas.set(ctx.camada, { nome: ctx.camada, cor: ctx.cor, oculta: false, total: 0 });
      camadas.get(ctx.camada).total += n;
    }
    // conta a feição e diz se ela fica de fora (camada desmarcada ou prévia cheia)
    function pular(ctx, n) {
      const naoQuer = op.camadas && !op.camadas.has(ctx.camada), cheia = !op.emitir && feicoes.length >= op.limite;
      contar(ctx, n); if (!naoQuer && cheia) cortado = true;
      return naoQuer || cheia;
    }
    const GEOMETRIA = new Set(['LINE', 'POINT', 'LWPOLYLINE', 'POLYLINE2D', 'POLYLINE3D', 'CIRCLE', 'ARC', 'ELLIPSE', 'SPLINE', 'LEADER', 'MLINE', 'SOLID', 'TRACE', '3DFACE', 'HATCH', 'TEXT', 'MTEXT', 'MULTILEADER', 'MESH']);

    function por(ctx, f) {
      const grupos = f.aneis || [f.pts];
      if (!grupos.every(g => g.length && g.every(p => p.every(Number.isFinite)))) { ignorar('geometria inválida'); return; }
      f.camada = ctx.camada; f.cor = ctx.cor;
      if (!pular(ctx, 1)) op.emitir ? op.emitir(f) : feicoes.push(f);
    }
    const curva = (ctx, m, pts, fechada) => {
      const p = pts.map(q => aplicar(m, q));
      if (p.length === 1) return por(ctx, { tipo: 'ponto', pts: p });
      if (fechada && p.length >= 4) por(ctx, { tipo: 'poligono', aneis: [p] });
      else if (p.length > 1) por(ctx, { tipo: 'linha', pts: p });
    };

    function percorrer(ents, m, pai, pilha) { for (const e of ents) { if (++visitas > MAX_VISITAS) { interrompido = true; return; } entidade(e, m, pai, pilha); } }

    function entidade(e, m, pai, pilha) {
      if (e.isVisible === false) return;
      const camada = pai && (e.layer === '0' || !e.layer) ? pai.camada : e.layer || '0';
      const daCamada = camadas.get(camada)?.cor ?? 0xffffff;
      let cor;
      if (e.color !== undefined && e.color !== null) cor = e.color;
      else if (e.colorIndex === 0) cor = pai ? pai.cor : 0xffffff;
      else if (e.colorIndex >= 1 && e.colorIndex <= 255) cor = corACI(e.colorIndex);
      else cor = daCamada;
      const ctx = { camada, cor }, mo = () => mult(m, ocs(e.extrusionDirection));
      // atalho: nem calcula a geometria do que não vai ser usado
      if (GEOMETRIA.has(e.type) && ((op.camadas && !op.camadas.has(camada)) || (!op.emitir && feicoes.length >= op.limite))) {
        pular(ctx, e.type === 'MESH' ? Math.round(e.faces.length / 5) : 1); return;
      }

      switch (e.type) {
        case 'LINE': return curva(ctx, m, [e.startPoint, e.endPoint]);
        case 'POINT': return por(ctx, { tipo: 'ponto', pts: [aplicar(m, e.position)] });
        case 'LWPOLYLINE': { // o bit 512 marca polilinha fechada (o bit 1, no DWG, só indica extrusão)
          const f = !!(e.flag & 512); return curva(ctx, mo(), comBulges(e.vertices, f, e.elevation || 0), f);
        }
        case 'POLYLINE2D': {
          const f = !!(e.flag & 1), vs = e.vertices.filter(v => !(v.flag & 16));
          return curva(ctx, mo(), comBulges(vs, f, e.elevation || 0), f);
        }
        case 'POLYLINE3D': {
          const vs = e.vertices.filter(v => !(v.flag & 16)).map(v => ({ x: v.x, y: v.y, z: v.z })), f = !!(e.flag & 1);
          if (f && vs.length) vs.push({ ...vs[0] });
          return curva(ctx, m, vs, f);
        }
        case 'CIRCLE': return curva(ctx, mo(), arco(e.center.x, e.center.y, e.center.z || 0, e.radius, 0, 2 * Math.PI), true);
        case 'ARC': return curva(ctx, mo(), arco(e.center.x, e.center.y, e.center.z || 0, e.radius, e.startAngle, varreduraCCW(e.startAngle, e.endAngle)));
        case 'ELLIPSE': {
          const n = unit([e.extrusionDirection?.x || 0, e.extrusionDirection?.y || 0, e.extrusionDirection?.z || 1]), a = e.majorAxisEndPoint;
          const k = cruz(n, [a.x, a.y, a.z || 0]).map(v => v * e.axisRatio), v = varreduraCCW(e.startAngle, e.endAngle);
          return curva(ctx, m, elipse(e.center, a, { x: k[0], y: k[1], z: k[2] }, e.startAngle, v), v > 2 * Math.PI - 1e-6);
        }
        case 'SPLINE': return curva(ctx, m, spline(e.degree, e.knots, e.controlPoints, e.weights, e.fitPoints));
        case 'LEADER': return curva(ctx, m, e.vertices || []);
        case 'MLINE': return curva(ctx, m, (e.vertices || []).map(v => v.vertex));
        case 'SOLID': case 'TRACE': {
          const q = [e.corner1, e.corner2, e.corner4 || e.corner3, e.corner3, e.corner1].map(p => aplicar(mo(), p));
          return por(ctx, { tipo: 'poligono', aneis: [q], cheio: true });
        }
        case '3DFACE': return curva(ctx, m, [e.corner1, e.corner2, e.corner3, e.corner4 || e.corner3, e.corner1], true);
        case 'HATCH': {
          const mm = mult(mo(), mover(0, 0, e.elevationPoint?.z || 0));
          const aneis = (e.boundaryPaths || []).map(contorno).filter(p => p.length >= 4).map(p => p.map(q => aplicar(mm, q)));
          for (const g of agruparAneis(aneis)) por(ctx, { tipo: 'poligono', aneis: g, cheio: true });
          return;
        }
        case 'TEXT': return texto(ctx, mo(), e);
        case 'MTEXT': { const t = limparTexto(e.text, true); if (t) por(ctx, { tipo: 'texto', pts: [aplicar(m, e.insertionPoint)], nome: t }); return; }
        case 'MULTILEADER': {
          for (const sec of e.leaderSections || []) for (const l of sec.leaderLines || [])
            curva(ctx, m, sec.lastLeaderLinePointSet ? [...l.vertices, sec.lastLeaderLinePoint] : l.vertices);
          const t = limparTexto(e.textContent, true);
          if (t && e.textAnchor) por(ctx, { tipo: 'texto', pts: [aplicar(m, e.textAnchor)], nome: t });
          return;
        }
        case 'MESH': { // malhas de terreno: cada face vira um polígono
          for (let i = 0; i < e.faces.length; i += e.faces[i] + 1) {
            const f = [...e.faces.subarray(i + 1, i + 1 + e.faces[i])].map(k => ({ x: e.vertices[k * 3], y: e.vertices[k * 3 + 1], z: e.vertices[k * 3 + 2] }));
            if (f.length > 2) curva(ctx, m, [...f, f[0]], true);
          }
          return;
        }
        case 'INSERT': return inserir(e, m, ctx, pilha);
        case 'DIMENSION': {
          const b = e.name && blocos.get(e.name.toUpperCase());
          return b && b.entities.length ? percorrer(b.entities, m, ctx, pilha) : ignorar('DIMENSION');
        }
        case 'ATTDEF': if (!pai) ignorar('ATTDEF'); return;
        case 'VIEWPORT': return;
        default: ignorar(e.type || 'desconhecido');
      }
    }

    function texto(ctx, m, t, nome) {
      const s = limparTexto(nome ?? t.text);
      if (!s) return;
      // com alinhamento diferente de "esquerda", alguns programas só gravam o segundo ponto
      const usaFim = (t.halign || t.valign) && t.endPoint && !t.startPoint?.x && !t.startPoint?.y;
      const p = usaFim ? t.endPoint : t.startPoint;
      if (p) por(ctx, { tipo: 'texto', pts: [aplicar(m, { x: p.x, y: p.y, z: t.elevation || p.z || 0 })], nome: s });
    }

    function inserir(e, m, ctx, pilha) {
      const chave = (e.name || '').toUpperCase(), b = blocos.get(chave), mo = mult(m, ocs(e.extrusionDirection));
      const atributos = (e.attribs || []).filter(a => a.isVisible !== false && !(a.flags & 1));
      if (op.blocosComoPontos && !chave.startsWith('*')) {
        const dados = {};
        for (const a of e.attribs || []) dados[a.tag || a.attrTag] = limparTexto(typeof a.text === 'object' ? a.text.text : a.text);
        return por(ctx, { tipo: 'ponto', pts: [aplicar(mo, e.insertionPoint)], nome: Object.values(dados).find(Boolean) || e.name, bloco: e.name, dados });
      }
      if (!b) return ignorar('INSERT sem bloco');
      if (!b.entities.length && b.xrefPath) xrefs.add(b.name);
      if (pilha.includes(chave)) return ignorar('bloco recursivo');
      const base = b.basePoint || { x: 0, y: 0, z: 0 }, i = e.insertionPoint, nc = e.columnCount || 1, nl = e.rowCount || 1;
      const pos = mult(mo, mult(mover(i.x, i.y, i.z || 0), girar(e.rotation || 0)));
      const local = mult(escalar(e.xScale || 1, e.yScale || 1, e.zScale || 1), mover(-base.x, -base.y, -(base.z || 0)));
      for (let c = 0; c < nc; c++) for (let l = 0; l < nl; l++)
        percorrer(b.entities, mult(mult(pos, mover(c * (e.columnSpacing || 0), l * (e.rowSpacing || 0), 0)), local), ctx, [...pilha, chave]);
      for (const a of atributos) {
        const t = typeof a.text === 'object' ? a.text : a, cam = a.layer === '0' || !a.layer ? ctx.camada : a.layer;
        texto({ camada: cam, cor: ctx.cor }, mult(m, ocs(t.extrusionDirection)), t);
      }
    }

    percorrer(lista, IDENT, null, []);
    return { feicoes, camadas: [...camadas.values()].filter(c => c.total), ignorados, xrefs: [...xrefs], cortado, interrompido, folha };
  }

  // ---------- Medidas ----------
  const pontoDe = f => (f.aneis ? f.aneis[0] : f.pts)[0];
  const mediana = v => { const s = Float64Array.from(v).sort(); return s.length ? s[s.length >> 1] : 0; };
  // Marca elementos perdidos (ex.: algo esquecido na origem 0,0 de um desenho em UTM)
  function separarDistantes(feicoes, metrosPorUnidade) {
    const cx = mediana(feicoes.map(f => pontoDe(f)[0])), cy = mediana(feicoes.map(f => pontoDe(f)[1]));
    const d = feicoes.map(f => Math.hypot(pontoDe(f)[0] - cx, pontoDe(f)[1] - cy));
    const lim = Math.max(50 * mediana(d), 100000 / (metrosPorUnidade || 1)), perto = [], longe = [];
    feicoes.forEach((f, i) => (d[i] > lim ? longe : perto).push(f));
    return { perto, longe, centro: [cx, cy], limite: lim };
  }
  function limites(feicoes) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const f of feicoes) for (const g of f.aneis || [f.pts]) for (const p of g) {
      if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1];
    }
    return b;
  }
  // Adivinha o tipo de coordenada pelo centro do desenho
  function reconhecer([x, y]) {
    if (x >= -75 && x <= -28 && y >= -35 && y <= 7 && (x || y)) return 'graus';
    for (const k of [1, 0.001, 0.01]) if (x * k > 100000 && x * k < 900000 && y * k > 1000000 && y * k < 10100000) return k === 1 ? 'utm' : k === 0.001 ? 'utm-mm' : 'utm-cm';
    return 'local';
  }

  // ---------- Projeção ----------
  const DATUMS = {
    sirgas: '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0', wgs84: '+datum=WGS84',
    sad69: '+ellps=aust_SA +towgs84=-67.35,3.88,-38.22,0,0,0,0', corrego: '+ellps=intl +towgs84=-206.05,168.28,-3.82,0,0,0,0',
  };
  // cfg: {modo:'utm', datum, fuso:23, sul:true, unidade} | {modo:'graus', datum} | {modo:'proj4', texto, unidade}
  //    | {modo:'local', unidade, p1:{xy,latlon}, p2?:{xy,latlon}, rotacao}
  function criarProjecao(proj4, cfg) {
    const u = cfg.unidade || 1;
    if (cfg.modo === 'local') {
      const [lat, lon] = cfg.p1.latlon, [x0, y0] = cfg.p1.xy;
      const t = proj4(`+proj=tmerc +lat_0=${lat} +lon_0=${lon} +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0 +units=m +no_defs`, 'WGS84');
      let esc = u, ang = (cfg.rotacao || 0) * Math.PI / 180;
      if (cfg.p2) {
        const [e, n] = t.inverse([cfg.p2.latlon[1], cfg.p2.latlon[0]]), dx = cfg.p2.xy[0] - x0, dy = cfg.p2.xy[1] - y0;
        if (!Math.hypot(dx, dy) || !Math.hypot(e, n)) throw new Error('Os dois pontos de referência precisam ser diferentes.');
        esc = Math.hypot(e, n) / Math.hypot(dx, dy); ang = Math.atan2(n, e) - Math.atan2(dy, dx);
      }
      const c = Math.cos(ang) * esc, s = Math.sin(ang) * esc;
      const f = ([x, y]) => t.forward([(x - x0) * c - (y - y0) * s, (x - x0) * s + (y - y0) * c]);
      f.escala = esc; f.rotacao = ang * 180 / Math.PI; return f;
    }
    const def = cfg.modo === 'graus' ? `+proj=longlat ${DATUMS[cfg.datum]} +no_defs`
      : cfg.modo === 'proj4' ? cfg.texto : `+proj=utm +zone=${cfg.fuso}${cfg.sul ? ' +south' : ''} ${DATUMS[cfg.datum]} +units=m +no_defs`;
    const t = proj4(def, 'WGS84'), k = cfg.modo === 'graus' ? 1 : u;
    const f = ([x, y]) => t.forward([x * k, y * k]);
    f.escala = u; f.rotacao = 0; return f;
  }

  // ---------- KML ----------
  const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  const hex = n => n.toString(16).padStart(2, '0');
  const corKML = (c, a) => hex(a) + hex(c & 255) + hex((c >> 8) & 255) + hex((c >> 16) & 255);

  // op: {nome, comAltitude, preencher, espessura}
  function gerarKML(feicoes, proj, op) { const k = criarKML(proj, op); for (const f of feicoes) k.add(f); return k.fim(); }
  // Versão aos poucos, para desenhos enormes: add() a cada feição e fim() no final.
  // Com op.Blob, o texto sai da memória principal a cada 4 MB por camada.
  function criarKML(proj, op) {
    op = Object.assign({ nome: 'Desenho', comAltitude: false, preencher: false, espessura: 2 }, op);
    const estilos = new Set(), pastas = new Map();
    let fora = 0, total = 0; const caixa = [180, 90, -180, -90];
    const altModo = `<altitudeMode>${op.comAltitude ? 'absolute' : 'clampToGround'}</altitudeMode>`;
    const kz = proj.escala || 1;
    const coord = p => {
      const [lon, lat] = proj(p);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new RangeError('fora');
      if (lon < caixa[0]) caixa[0] = lon; if (lat < caixa[1]) caixa[1] = lat; if (lon > caixa[2]) caixa[2] = lon; if (lat > caixa[3]) caixa[3] = lat;
      return lon.toFixed(8) + ',' + lat.toFixed(8) + (op.comAltitude ? ',' + (p[2] * kz).toFixed(3) : '');
    };
    const coords = (l, horario) => `<coordinates>${(horario ? [...l].reverse() : l).map(coord).join(' ')}</coordinates>`;
    const anel = (r, externo) => `<LinearRing>${coords(r, (area(r) > 0) !== externo)}</LinearRing>`; // externo anti-horário
    function add(f) {
      const cheio = f.tipo === 'poligono' && (f.cheio || op.preencher);
      const id = { linha: 'l', poligono: cheio ? 'c' : 'v', ponto: 'p', texto: 't' }[f.tipo] + hex(f.cor >> 16 & 255) + hex(f.cor >> 8 & 255) + hex(f.cor & 255);
      let g;
      try {
        if (f.tipo === 'linha') g = `<LineString><tessellate>1</tessellate>${altModo}${coords(f.pts)}</LineString>`;
        else if (f.tipo === 'poligono') g = `<Polygon><tessellate>1</tessellate>${altModo}<outerBoundaryIs>${anel(f.aneis[0], true)}</outerBoundaryIs>${f.aneis.slice(1).map(r => `<innerBoundaryIs>${anel(r, false)}</innerBoundaryIs>`).join('')}</Polygon>`;
        else g = `<Point>${altModo}${coords(f.pts)}</Point>`;
      } catch (e) { if (!(e instanceof RangeError)) throw e; fora++; return; }
      estilos.add(id); total++;
      const dados = Object.entries(f.dados || {}).concat(f.bloco ? [['Bloco', f.bloco]] : []);
      const ext = dados.length ? `<ExtendedData>${dados.map(([k, v]) => `<Data name="${xml(k)}"><value>${xml(v)}</value></Data>`).join('')}</ExtendedData>` : '';
      if (!pastas.has(f.camada)) pastas.set(f.camada, { prontas: [], partes: [], n: 0 });
      const pasta = pastas.get(f.camada), texto = `<Placemark>${f.nome ? `<name>${xml(f.nome.replace(/\s*\n\s*/g, ' '))}</name>` : ''}<styleUrl>#${id}</styleUrl>${ext}${g}</Placemark>\n`;
      pasta.partes.push(texto); pasta.n += texto.length;
      if (op.Blob && pasta.n > 4e6) { pasta.prontas.push(new op.Blob(pasta.partes)); pasta.partes = []; pasta.n = 0; }
    }
    function fim() {
    const st = [...estilos].map(id => {
      const c = parseInt(id.slice(1), 16), t = id[0], linha = `<LineStyle><color>${corKML(c, 255)}</color><width>${op.espessura}</width></LineStyle>`;
      const corpo = t === 'l' ? linha
        : t === 'c' ? linha + `<PolyStyle><color>${corKML(c, 102)}</color></PolyStyle>`
        : t === 'v' ? linha + '<PolyStyle><fill>0</fill></PolyStyle>'
        : t === 'p' ? `<IconStyle><color>${corKML(c, 255)}</color><scale>0.6</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle>`
        : `<IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${corKML(c, 255)}</color><scale>0.8</scale></LabelStyle>`;
      return `<Style id="${id}">${corpo}</Style>`;
    });
    const nomes = [...pastas.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    // Blob aceita a lista em pedaços; assim desenhos grandes não estouram o tamanho máximo de texto
    const partes = [`<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n<name>${xml(op.nome)}</name>\n${st.join('\n')}\n`];
    for (const n of nomes) { partes.push(`<Folder><name>${xml(n)}</name>\n`); const p = pastas.get(n); for (const l of [p.prontas, p.partes]) for (const t of l) partes.push(t); partes.push('</Folder>\n'); }
    partes.push('</Document>\n</kml>\n');
    return { partes, total, fora, caixa };
    }
    return { add, fim };
  }

  const api = { extrair, criarProjecao, gerarKML, criarKML, separarDistantes, limites, reconhecer, corACI, limparTexto, pontoDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Conversor = api;
})(typeof self !== 'undefined' ? self : globalThis);
