import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {modelJSON} from './integration.mjs';
import {interpretIntake} from './intake-service.mjs';
// Credential-free judge channel: stateless model interpretation for the browser-local rehearsal.
// It never touches trips, FlyAI or orders, and has its own quota separate from invited trials.
export const JUDGE_LIMITS={ipHour:12,ipDay:30,siteDay:300,concurrent:3,timeoutMs:20000,turns:7,chars:500};
const reject=(message,status)=>{throw Object.assign(Error(message),{status});};
export class JudgeLive {
 constructor({enabled=()=>false,clock=()=>Date.now(),file=null,model,limits={}}={}) {
  this.enabledCheck=enabled;this.clock=clock;this.file=file;this.limits={...JUDGE_LIMITS,...limits};
  this.model=model||((system,user)=>modelJSON(system,user,{fetcher:(url,options)=>fetch(url,{...options,signal:AbortSignal.any([options.signal,AbortSignal.timeout(this.limits.timeoutMs)].filter(Boolean))})}));
  this.hours=new Map();this.active=new Set();this.inflight=0;
  this.usage={day:'',total:0,ips:{}};
  try{if(file&&existsSync(file))this.usage=JSON.parse(readFileSync(file,'utf8'));}catch{}
 }
 async enabled(){try{return !!await this.enabledCheck();}catch{return false;}}
 reserve(ip){
  const now=this.clock(),day=new Date(now+8*3600000).toISOString().slice(0,10),hour=Math.floor(now/3600000);
  if(this.usage.day!==day)this.usage={day,total:0,ips:{}};
  const h=this.hours.get(ip);
  if(this.usage.total>=this.limits.siteDay)reject('今日全站体验额度已用完',429);
  if((this.usage.ips[ip]||0)>=this.limits.ipDay)reject('今日个人体验额度已用完',429);
  if(h?.hour===hour&&h.count>=this.limits.ipHour)reject('本小时体验额度已用完',429);
  if(this.active.has(ip))reject('上一条还在整理',429);
  if(this.inflight>=this.limits.concurrent)reject('同时体验的人较多',429);
  if(this.hours.size>2000)this.hours.clear();
  if(Object.keys(this.usage.ips).length>5000)this.usage.ips={};
  this.hours.set(ip,{hour,count:h?.hour===hour?h.count+1:1});
  this.usage.total++;this.usage.ips[ip]=(this.usage.ips[ip]||0)+1;
  try{if(this.file){mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});writeFileSync(this.file+'.tmp',JSON.stringify(this.usage),{mode:0o600});renameSync(this.file+'.tmp',this.file);}}catch{}
 }
 async interpret(input,ip='unknown'){
  if(!await this.enabled())reject('实时对话暂未开启',503);
  const turns=Array.isArray(input?.turns)?input.turns:[];
  if(!turns.length||turns.length>40||turns.at(-1)?.role!=='user'||turns.some(t=>!['user','assistant'].includes(t?.role)||typeof t.text!=='string'||!t.text.trim()||(t.role==='user'&&t.text.length>this.limits.chars)))reject(`每次请说 1–${this.limits.chars} 个字。`,400);
  this.reserve(ip);this.active.add(ip);this.inflight++;
  try{
   const result=await interpretIntake({turns:turns.slice(-this.limits.turns).map(t=>({role:t.role,text:t.text.slice(0,this.limits.chars)})),draft:input.draft,personal:true},{model:this.model,now:this.clock()});
   const {provider,model,at}=result.receipt||{};
   return {draft:result.draft,pending:result.pending,answer:result.answer,source:'bailian',receipt:{provider,model,at}};
  }catch(e){if(e.status===400)throw e;reject('百炼暂未响应',502);}
  finally{this.active.delete(ip);this.inflight--;}
 }
}
// Behind Caddy every socket is loopback; trust the proxy-appended address only then.
export function clientIp(req){
 const peer=req.socket.remoteAddress||'unknown';
 if(/^(::1|127\.|::ffff:127\.)/.test(peer)){const forwarded=String(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean).at(-1);if(forwarded)return forwarded;}
 return peer;
}
