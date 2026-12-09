'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {networkCodes,reasonText}=require('./diagnostics');
const transientCodes=new Set(['EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET']);
// Only exact temporary server messages are retried. Never match a substring of a ban or denial.
const temporaryServerMessages=new Set([
 'an internal server connection error occurred',
 'internal exception: io.netty.handler.timeout.readtimeoutexception',
 'io.netty.handler.timeout.readtimeoutexception',
 'end of stream',
 'disconnect.timeout', 'multiplayer.disconnect.timeout', 'timed out'
]);
const permanent=/\b(?:401|403)\b|unauthori[sz]ed|forbidden|denied|bann?ed|illegal activity|not allowed|whitelist|certificate|invalid credentials|expired.token|invalid session|duplicate login|already connected|packet violation|outdated client|outdated server/i;
function temporaryDisconnect(reason){const text=reasonText(reason).toLowerCase().replace(/[.!]+$/,'').trim();return !permanent.test(text)&&temporaryServerMessages.has(text);}
// The reason enum is additional evidence. Never retry a policy/permission code
// even if the accompanying human-readable text looks like a timeout.
const genericBedrockReasons=new Set(['unknown','legacy_disconnect','no_reason','disconnected','disconnect','disconnect_packet_deprecated','reason_not_set',0]);
const temporaryBedrockReasons=new Set(['cant_connect_no_internet','third_party_no_internet','timeout','no_wifi','connection_lost','loading_state_timeout','conn_negotiation_timeout','conn_inactivity_timeout']);
function temporaryBedrockDisconnect(packet){
 if(!packet||typeof packet!=='object')return temporaryDisconnect(packet);
 const {message,reason,filtered_message:filtered}=packet;
 const text=typeof message==='string'?message.trim():'';
 if(filtered&&permanent.test(reasonText(filtered)))return false;
 if(reason!=null&&!genericBedrockReasons.has(reason)&&!temporaryBedrockReasons.has(reason)&&!temporaryDisconnect(reason))return false;
 return text?temporaryDisconnect(text):temporaryBedrockReasons.has(reason)||temporaryDisconnect(reason);
}
function transient(error){
 const seen=new Set(),queue=[error];let known=false;
 while(queue.length&&seen.size<16){const e=queue.shift();if(!e||typeof e!=='object'||seen.has(e))continue;seen.add(e);
  const message=String(e.message||'');if(permanent.test(message)||[401,403].includes(Number(e.statusCode??e.status))||/CERT|SIGNATURE|SSL|SELF_SIGNED|AUTH|FORBIDDEN|DENIED|^(?:401|403)$/i.test(String(e.code||'')))return false;
  if(/^(?:(?:connect|connection|read|socket) timed out|keepalive timeout(?: after \d+ ?ms)?|socket hang up|read ECONNRESET|write EPIPE|timed out)[.!]?$/i.test(message)||temporaryDisconnect(message))known=true;
  if(e.cause)queue.push(e.cause);if(Array.isArray(e.errors))queue.push(...e.errors.slice(0,8));
 }
 const codes=networkCodes(error);if(codes.some(x=>/CERT|SIGNATURE|SSL|SELF_SIGNED/.test(x)))return false;
 return known||codes.some(x=>transientCodes.has(x));
}
// Retry an unclassified local failure only after established connection or during recovery.
// Authentication, access restrictions, TLS and known incompatibility still require intervention.
function recoverLocal(error){
 const seen=new Set(),queue=[error];
 while(queue.length&&seen.size<16){const e=queue.shift();if(!e||typeof e!=='object'||seen.has(e))continue;seen.add(e);
  if(permanent.test(String(e.message||''))||/invalid tag|missing characters in string|unsupported|version mismatch|not authenticated|sign.in|device code|license|not permitted|whitelist|kicked|disconnect|packet violation|invalid player movement/i.test(String(e.message||'')))return false;
  if([401,403].includes(Number(e.statusCode??e.status))||/CERT|SIGNATURE|SSL|SELF_SIGNED|AUTH|FORBIDDEN|DENIED|^(?:401|403)$/i.test(String(e.code||'')))return false;
  if(e.cause)queue.push(e.cause);if(Array.isArray(e.errors))queue.push(...e.errors.slice(0,8));
 }
 return !!error&&typeof error==='object';
}
function checksum(error){return /^Checksum mismatch\b/i.test(String(error?.message||''));}
// A retired client can still receive a late native callback. Keep EventEmitter's
// ordinary behavior for active clients, but do not throw for a retired client's
// error after the library removes its listeners during close().
function protectRetiredClient(client,isRetired){
 const emit=client.emit;
 if(typeof emit!=='function')return;
 client.emit=function(event,...args){
  if(event==='error'&&isRetired()&&this.listenerCount('error')===0)return false;
  return emit.call(this,event,...args);
 };
}
function fingerprint(account,target){return crypto.createHash('sha256').update(JSON.stringify([account.id,account.edition,account.vpnSlot,account.email,target.host,target.port,target.version])).digest('hex');}
// Only the worker writes its private retry journal. No auth or command contents.
class RecoveryLedger {
 constructor(dir){this.file=path.join(dir,'recoverable-sessions.json');}
 read(){try{const obj=JSON.parse(fs.readFileSync(this.file,'utf8'));return obj&&typeof obj==='object'&&!Array.isArray(obj)?obj:{};}catch(e){if(e.code==='ENOENT')return {};throw Error('Cannot read retry journal; manual intervention required.');}}
 write(obj){const tmp=this.file+'.'+crypto.randomUUID()+'.tmp';try{fs.writeFileSync(tmp,JSON.stringify(obj)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(tmp,this.file);}finally{try{fs.unlinkSync(tmp);}catch{}}}
 set(account,target,attempt){const obj=this.read();obj[account.id]={fingerprint:fingerprint(account,target),attempt};this.write(obj);}
 clear(id){const obj=this.read();if(Object.hasOwn(obj,id)){delete obj[id];this.write(obj);}}
 pending(){return this.read();}
 matches(record,account,target){return record?.fingerprint===fingerprint(account,target)&&Number.isSafeInteger(record.attempt)&&record.attempt>=0;}
}
module.exports={recoverLocal,transient,temporaryDisconnect,temporaryBedrockDisconnect,checksum,protectRetiredClient,RecoveryLedger};
