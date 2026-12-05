// Restricted host-side metadata audit; LLVM owns typing/codegen.
// This is NOT a Wasm guest, authenticated package proof or runtime authority.
import {lexicalTokensForPreflight} from './atto-template-preflight-tokens.mjs';
import {rejectRawSourceControls} from '../src/raw-source-control-policy.mjs';
const reserved=new Set('actor as async await bool borrow break case catch class const continue contract copy critical declare define defer else end enum false fnc for guard if implements import int let match mtd mut namespace null pub private receive recover return routine rt select self share state struct suspends take then trait true type use val void while panic raise throw trap init send endWithCleanup tear_down handle_state on_panic on_throw on_throws on_raise on_recover on_start on_stop on_restart unsafe and or xor in dyn'.split(' '));
const deny=reason=>{throw Error('WASM_ACTOR_SCALAR_HEADER: '+reason);};
class Cursor {
  constructor(source) {
    if(typeof source!=='string'||source.length===0||source.length>65536)deny('source budget');
    // Existing tokenizer rejects malformed UTF-16 before byte encoding can replace it.
    const tokens=lexicalTokensForPreflight(source);
    const bytes=new TextEncoder().encode(source);
    if(bytes.length>65536||tokens.length>8192)deny('source or token budget');
    rejectRawSourceControls(bytes);
    this.tokens=tokens;this.i=0;
  }
  peek(){return this.tokens[this.i]?.text;}
  eat(t){if(this.peek()!==t)return false;this.i++;return true;}
  need(t){if(!this.eat(t))deny('expected '+t);}
  name(){
    const token=this.tokens[this.i];
    if(!token?.id||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(token.text)||reserved.has(token.text))deny('invalid identifier');
    this.i++;return token.text;
  }
  namespace(){this.eat('use');this.need('namespace');const name=this.name();this.need(';');return name;}
  finish(){if(this.i!==this.tokens.length)deny('trailing declarations');}
  type(result){for(const type of result?['int','bool','void']:['int','bool'])if(this.eat(type))return type;deny('unsupported scalar or ownership');}
  signature(){
    const name=this.name();this.need('(');
    const params=[],names=new Set();
    if(!this.eat(')'))while(true){
      if(params.length>=32)deny('parameter budget');
      const type=this.type(false),mutable=this.eat('mut'),binding=this.name();
      if(names.has(binding))deny('duplicate parameter');names.add(binding);
      params.push({type,mutable});if(this.eat(')'))break;this.need(',');
    }
    this.need(':');return {name,params,result:this.type(true)};
  }
  body(){
    this.need('{');let depth=1;
    while(depth){
      const t=this.peek();if(t===undefined)deny('unclosed body');
      if(t==='<template>'||t==='</template>')deny('template body outside restricted profile');
      if(t==='{'&&++depth>128)deny('body nesting budget');
      if(t==='}')depth--;this.i++;
    }
  }
}
export function verifyActorScalarHeaders(actor,contract,method){
  const a=new Cursor(actor),ns=a.namespace();
  a.need('declare');a.need('pub');a.need('actor');const owner=a.name();
  a.need('implements');const api=a.name();a.need(';');a.finish();
  const c=new Cursor(contract);if(c.namespace()!==ns)deny('contract namespace mismatch');
  c.need('define');c.need('pub');c.need('contract');if(c.name()!==api)deny('contract identity mismatch');
  c.need('for');c.need('actor');c.need('as');c.need('mtd');const required=c.signature();c.need(';');c.need('end');c.finish();
  const m=new Cursor(method);if(m.namespace()!==ns)deny('method namespace mismatch');
  m.need('pub');m.need('mtd');m.need('(');if(m.name()!==owner)deny('actor identity mismatch');
  m.need('self');m.need(')');const actual=m.signature();m.body();m.finish();
  const same=required.name===actual.name&&required.result===actual.result&&required.params.length===actual.params.length&&required.params.every((p,i)=>p.type===actual.params[i].type&&p.mutable===actual.params[i].mutable);
  return same?'accept_metadata_only':'reject';
}
