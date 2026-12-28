// Rodar: node testes/testar.cjs
const fs = require('fs'), path = require('path'), zlib = require('zlib'), vm = require('vm'), assert = require('assert');
const raiz = path.join(__dirname, '..'), ler = f => fs.readFileSync(path.join(raiz, f), 'utf8');
process.type = 'renderer'; globalThis.self = globalThis.window = globalThis; // o motor é compilado para navegador
self.location = { href: 'http://localhost/' }; // caminho base exigido por ele
vm.runInThisContext(ler('vendor/libredwg-wasm.js')); vm.runInThisContext(ler('vendor/libredwg.js') + ';self.MotorDWG=MotorDWG');
const C = require('../conversor.js'), proj4 = require('../vendor/proj4.js');
const perto = (a, b, t, m) => assert(Math.abs(a - b) <= t, `${m || ''} esperado ${b}, veio ${a}`);

(async () => {
  await self.MotorDWG.iniciar(zlib.gunzipSync(Buffer.from(self.LIBREDWG_WASM, 'base64')));
  for (const f of ['fazenda-2000.dwg', 'fazenda-2018.dwg']) {
    const db = self.MotorDWG.ler(fs.readFileSync(path.join(__dirname, f))), r = C.extrair(db);
    assert.strictEqual(r.feicoes.length, 28); assert.deepStrictEqual(r.ignorados, {});
    assert.strictEqual(r.camadas.find(c => c.nome === 'OCULTA').oculta, true);
    const div = r.feicoes.find(x => x.camada === 'DIVISA');
    assert.deepStrictEqual(div.aneis[0][1], [191620, 8249960, 0]); assert.strictEqual(div.cor, 0xff0000);
    assert.strictEqual(r.feicoes.find(x => x.camada === 'RESERVA' && x.cheio).aneis.length, 2, 'hachura com furo');
    assert.deepStrictEqual(r.feicoes.find(x => x.camada === 'OCULTA').pts[0].map(Math.round), [191500, 8250600, 0], 'extrusão espelhada');
    assert(r.feicoes.some(x => x.nome === 'Gleba São João\nÁrea: 48 ha'), 'formatação do MTEXT');
    const marco = r.feicoes.find(x => x.camada === 'MARCOS' && x.tipo === 'linha'); // bloco com escala 8 e giro de 90 graus
    perto(marco.pts[0][0], 191000, 1e-6); perto(marco.pts[0][1], 8249992, 1e-6); perto(marco.pts[1][1], 8250016, 1e-6);
    assert.strictEqual(C.extrair(db, { blocosComoPontos: true }).feicoes.filter(x => x.bloco === 'MARCO').length, 6);
  }
  // Lago com meia-circunferência: bulge 1 tem raio de meia corda e sai para o lado direito do sentido do traço
  const cam = { tables: { LAYER: { entries: [] }, BLOCK_RECORD: { entries: [] } } };
  const um = e => C.extrair({ ...cam, entities: [{ layer: '0', ...e }] }).feicoes[0];
  const b = C.limites([um({ type: 'LWPOLYLINE', flag: 512, vertices: [{ x: 0, y: 0 }, { x: 10, y: 0, bulge: 1 }, { x: 10, y: 10 }] })]);
  perto(b[2], 15, 0.01); perto(b[3], 10, 0.01);
  const sp = um({ type: 'SPLINE', degree: 2, knots: [0, 0, 0, 1, 1, 1], weights: [1, Math.SQRT1_2, 1], controlPoints: [{ x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] });
  for (const p of sp.pts) perto(Math.hypot(p[0], p[1]), 1, 1e-9, 'spline racional = arco');

  // Desenho grande: a prévia respeita o limite, mas a contagem e a emissão levam tudo
  const bloco = { name: 'B', basePoint: { x: 0, y: 0, z: 0 }, entities: [1, 2, 3].map(i => ({ type: 'POINT', layer: i === 3 ? 'L2' : '0', position: { x: i, y: 0, z: 0 } })) };
  const muitos = { tables: { LAYER: { entries: [] }, BLOCK_RECORD: { entries: [bloco] } }, entities: Array.from({ length: 1000 }, (_, i) => ({ type: 'INSERT', layer: 'L1', name: 'B', insertionPoint: { x: i, y: 0, z: 0 } })) };
  const previa = C.extrair(muitos, { limite: 50 }); let n = 0;
  assert.strictEqual(previa.feicoes.length, 50); assert(previa.cortado); assert.deepStrictEqual(previa.camadas.map(c => c.total), [2000, 1000]);
  C.extrair(muitos, { camadas: new Set(['L1']), emitir: () => n++ }); assert.strictEqual(n, 2000);
  assert.strictEqual(C.extrair(muitos, { limite: 1500, camadas: new Set(['L2']) }).cortado, false);

  // UTM: meridiano central no equador e EPSG:31983 calculado à parte pela fórmula do proj4 em sentido inverso
  const utm = C.criarProjecao(proj4, { modo: 'utm', datum: 'sirgas', fuso: 23, sul: true });
  perto(utm([500000, 10000000])[0], -45, 1e-9); perto(utm([500000, 10000000])[1], 0, 1e-9);
  // SAD 69 fica a dezenas de metros do SIRGAS 2000
  const sad = C.criarProjecao(proj4, { modo: 'utm', datum: 'sad69', fuso: 23, sul: true })([500000, 8000000]), sir = utm([500000, 8000000]);
  const dist = Math.hypot((sad[0] - sir[0]) * 105600, (sad[1] - sir[1]) * 110700); assert(dist > 40 && dist < 90, 'SAD69: ' + dist);
  // Dois pontos: desenho em milímetros e girado 90 graus volta exatamente ao lugar
  const a = utm([200000, 8000000]), c = utm([200000, 8001000]);
  const loc = C.criarProjecao(proj4, { modo: 'local', p1: { xy: [5, 5], latlon: [a[1], a[0]] }, p2: { xy: [1000005, 5], latlon: [c[1], c[0]] } });
  perto(loc.escala, 0.001, 2e-6); perto(loc([1000005, 5])[1], c[1], 1e-9); perto(loc([5, 5])[0], a[0], 1e-9);
  // KML: cor em aabbggrr, caracteres especiais e altitude em metros
  const k = C.gerarKML([{ tipo: 'texto', camada: 'A&B', cor: 0xff8000, nome: '<x>', pts: [[500000, 8000000, 12]] }], utm, { comAltitude: true }).partes.join('');
  assert(k.includes('ff0080ff') && k.includes('A&amp;B') && k.includes('&lt;x&gt;') && k.includes(',12.000<') && k.includes('absolute'));
  console.log('Tudo certo.'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
