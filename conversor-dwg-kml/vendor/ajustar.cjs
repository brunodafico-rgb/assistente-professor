// Usado por montar.sh. Dois ajustes no LibreDWG para ele abrir em qualquer lugar:
// 1) troca "new Function" por funções comuns, pois páginas com política de segurança (CSP) o bloqueiam;
// 2) baixa a memória inicial de 1 GB para 64 MB (ela cresce sozinha), pois celulares recusam a reserva.
const fs = require('fs'), [,, js, wasm] = process.argv;
function trocar(s, ini, fim, novo) {
  const a = s.indexOf(ini), b = s.indexOf(fim, a);
  if (a < 0 || b < 0 || s.indexOf(ini, a + 1) >= 0) throw new Error('trecho não encontrado: ' + ini);
  return s.slice(0, a) + novo + s.slice(b);
}
let s = fs.readFileSync(js, 'utf8');
s = trocar(s, 'function createJsInvoker(', 'function craftInvokerFunction(', `function createJsInvoker(argTypes,isClassMethodFunc,returns){
  const pilha=usesDestructorStack(argTypes),n=argTypes.length-2,ini=isClassMethodFunc?1:2;
  return (humanName,throwBindingError,invoker,fn,runDestructors,fromRetWire,toClassParamWire,...resto)=>{
    const conv=resto.slice(0,n),dtors=resto.slice(n);
    return function(...args){
      const d=pilha?[]:null,w=[];
      if(isClassMethodFunc)w.push(toClassParamWire(d,this));
      for(let i=0;i<n;i++)w.push(conv[i](d,args[i]));
      const rv=invoker(fn,...w);
      if(pilha)runDestructors(d);
      else for(let i=ini,k=0;i<argTypes.length;i++)if(argTypes[i].destructorFunction!==null)dtors[k++](w[i-ini]);
      if(returns)return fromRetWire(rv)
    }
  }
}`);
s = trocar(s, 'var captures={toValue:Emval.toValue}', 'var functionName=`methodCaller<', `var invokerFunction=function(handle,methodName,destructorsRef,args){
  const v=argFromPtr.map((f,i)=>f(args+i*GenericWireTypeSize));let r;
  switch(kind){case 0:r=Emval.toValue(handle)(...v);break;case 2:r=new(Emval.toValue(handle))(...v);break;case 3:r=v[v.length-1];break;case 1:r=Emval.toValue(handle)[getStringOrSymbol(methodName)](...v);break}
  if(!retType.isVoid)return emval_returnValue(toReturnWire,destructorsRef,r)
};`);
if (s.includes('new Function')) throw new Error('ainda há new Function');
fs.writeFileSync(js, s);

const b = fs.readFileSync(wasm); let p = 8, feito = false;
const leb = () => { let r = 0, d = 0, x; do { x = b[p++]; r += (x & 127) * 2 ** d; d += 7; } while (x & 128); return r; };
while (p < b.length) {
  const id = b[p++], tam = leb(), fim = p + tam;
  if (id === 5) { leb(); p++; const ini = p, pag = leb(), n = p - ini; let v = 1024; if (pag <= v) throw new Error('memória inicial inesperada');
    for (let i = 0; i < n; i++) { b[ini + i] = (v & 127) | (i < n - 1 ? 128 : 0); v >>= 7; } feito = true; }
  p = fim;
}
if (!feito) throw new Error('seção de memória não encontrada');
fs.writeFileSync(wasm, b);
