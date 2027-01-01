// Prepares the Emscripten loader of JSBSim for a page under a strict content security policy.
// Embind builds its call wrappers with `new Function`, which such a policy refuses. The two places
// that do so are replaced by equivalent closures. The WebAssembly file itself is used as published.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const wasmPath = path.join(root, 'node_modules/@0x62/jsbsim-wasm/dist/wasm/jsbsim_wasm.wasm');
const gluePath = wasmPath.replace('.wasm', '.mjs');

function replaceBetween(src, from, to, text) {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`jsbsim glue changed: « ${from} » not found`);
  return src.slice(0, a) + text + src.slice(b);
}

export function patchedGlue({ page = false } = {}) {
  let s = fs.readFileSync(gluePath, 'utf8');
  s = replaceBetween(s, 'function createJsInvoker(', 'function craftInvokerFunction(', `
function createJsInvoker(argTypes,isMethod,returns){
  const scoped=usesDestructorStack(argTypes),n=argTypes.length-2;
  return (humanName,throwBindingError,invoker,fn,runDestructors,fromRetWire,toThisWire,...rest)=>{
    const wire=rest.slice(0,n),dtor=rest.slice(n);
    return function(...args){
      const stack=scoped?[]:null,wired=isMethod?[toThisWire(stack,this)]:[];
      for(let i=0;i<n;i++)wired.push(wire[i](stack,args[i]));
      const rv=invoker(fn,...wired);
      if(scoped)runDestructors(stack);
      else{let k=0;for(let i=isMethod?1:2;i<argTypes.length;i++)if(argTypes[i].destructorFunction!==null)dtor[k++](wired[isMethod?i-1:i-2])}
      if(returns)return fromRetWire(rv);
    }
  }
}
`);
  s = replaceBetween(s, 'var invokerFunction=new Function(', 'var functionName=`methodCaller<', `
var invokerFunction=(handle,methodName,destructorsRef,args)=>{
  const a=argFromPtr.map((f,i)=>f(args+i*GenericWireTypeSize)),t=()=>Emval.toValue(handle);let r;
  switch(kind){case 0:r=t()(...a);break;case 2:r=new(t())(...a);break;case 3:r=a[0];break;case 1:r=t()[getStringOrSymbol(methodName)](...a);break}
  if(!retType.isVoid)return emval_returnValue(toReturnWire,destructorsRef,r);
};`);
  if (/new Function|[^.\w]eval\(/.test(s)) throw new Error('jsbsim glue still builds code at run time');
  // Node-only branch: never taken in a page, and bundlers cannot resolve it
  return !page ? s : s.replace('await import("node:module")', '({createRequire(){}})');
}
