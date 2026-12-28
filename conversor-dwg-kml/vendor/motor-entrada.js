// Entrada usada por montar.sh para empacotar o LibreDWG num script comum
import { createModule, LibreDwg, Dwg_File_Type } from './node_modules/@mlightcad/libredwg-web/lib/index.js'; // lib/ usa o wasm/*.js ajustado
let lib, erro = 0;
export async function iniciar(wasmBinary) {
  const m = await createModule({ wasmBinary, locateFile: n => n, print() {}, printErr() {} });
  for (const f of ['dwg_read_file', 'dxf_read_file']) { const ler = m[f]; m[f] = n => { const r = ler(n); erro = r.error; return r; }; }
  lib = LibreDwg.createByWasmInstance(m);
}
export function ler(buffer, dxf) {
  erro = 0;
  const p = lib.dwg_read_data(buffer, dxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
  if (p == null) throw new Error('arquivo ilegível');
  // no LibreDWG, códigos a partir de 128 são erros críticos: parte do arquivo não foi lida
  try { const { database, stats } = lib.convertEx(p); return Object.assign(database, { leituraParcial: erro >= 128, desconhecidos: stats.unknownEntityCount }); } finally { lib.dwg_free(p); }
}
