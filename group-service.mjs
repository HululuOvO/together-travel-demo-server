import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import path from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {GroupCore} from './group-core.mjs';
import {CHECK_MS,clone,fail,log,inputsReady} from './group-engine.mjs';
import {officialSearch,tripQueryVersion} from './group-provider.mjs';
import {realPlan,interpretGroup,applyLiveWatch,LIVE_CHECK_MS} from './group-live.mjs';
import {interpretIntake} from './intake-service.mjs';
import {conversationContext,validateTurn} from './conversation.mjs';

const token=()=>randomBytes(32).toString('base64url');
const digest=value=>createHash('sha256').update(String(value||'')).digest('hex');
export class GroupService extends GroupCore {
 constructor({file,clock,liveEnabled=false,liveOnly=false,query=officialSearch,model,liveIntervalMs=LIVE_CHECK_MS,manualCooldownMs=60000,cacheMs=300000,dailyLimit=200}={}) {
  super({clock,token,digest,
   load:()=>file&&existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{},
   save:rooms=>{if(!file)return;mkdirSync(path.dirname(file),{recursive:true,mode:0o700});writeFileSync(file+'.tmp',JSON.stringify(rooms),{mode:0o600});renameSync(file+'.tmp',file);}
  });
  this.file=file;this.liveEnabled=liveEnabled;this.liveOnly=!!liveOnly;this.providerQuery=query;this.model=model;
  this.liveIntervalMs=Math.max(60000,liveIntervalMs);this.manualCooldownMs=manualCooldownMs;this.cacheMs=cacheMs;this.dailyLimit=dailyLimit;
  this.jobs=new Map();this.parses=new Set();this.queue=Promise.resolve();this.cache=new Map();
  this.usageFile=file?file+'.usage.json':null;
  this.usage=this.usageFile&&existsSync(this.usageFile)?JSON.parse(readFileSync(this.usageFile,'utf8')):{};
  for(const r of Object.values(this.rooms))if(r.dataMode==='live'&&['running','queued'].includes(r.liveQuery?.status)){
   r.liveQuery={...r.liveQuery,status:'interrupted',message:'服务曾重启，未完成查询不作成功处理。'};
   if(r.watch&&['watching','waiting-data','waiting-activity','ready'].includes(r.watch.status))r.watch.nextCheckAt=this.clock();
  }
 }
 create(input={}) {
  if(this.liveOnly){
   if(!this.liveEnabled)fail('真实接口尚未开启，请先完成服务端配置。',503);
   if(input.dataMode&&input.dataMode!=='live')fail('当前为正式服务，不支持创建模拟演练房间。',400);
  }
  if(input.dataMode==='live'&&!this.liveEnabled)fail('真实接口尚未开启；原模拟旅行可以继续。',503);
  const result=super.create(input),r=this.rooms[result.roomId];
  r.dataMode=(this.liveOnly||input.dataMode==='live')?'live':'simulation';r.liveIntervalMs=this.liveIntervalMs;
  this.commit(r);result.room=this.project(r,result.memberId);return result;
 }
 project(room,id){const r=super.project(room,id);r.checkIntervalMs=room.dataMode==='live'?this.liveIntervalMs:CHECK_MS;
  delete r.liveSnapshot;delete r.liveQuota;
  for(const m of r.members)if(m.id!==id)delete m.aiDraft;
  return r;
 }
 action(roomId,access,input={}) {
  const auth=this.authenticate(roomId,access),live=auth.room.dataMode==='live';
  if(input.revision!==auth.room.revision)fail('旅行刚有更新，已为你保留输入。请查看最新进度后再提交。',409);
  if((live||this.liveOnly)&&input.action==='scenario')fail('真实数据任务不支持人为降价或班次演练。');
  if(live&&['generate','refresh-live'].includes(input.action)){
   if(!this.liveEnabled)fail('真实接口已关闭，旧报价保留。',503);
   const errors=inputsReady(auth.room);if(errors.length)fail(errors.join('；'));
   if(input.action==='refresh-live'&&(!auth.room.watch||!['watching','waiting-data','waiting-activity','ready'].includes(auth.room.watch.status)))fail('先收齐授权或恢复跟进');
   this.enqueue(roomId,input.action==='refresh-live'?'watch':'generate');return this.project(this.rooms[roomId],auth.member.id);
  }
  const beforeVersion=auth.room.conditionVersion;
  super.action(roomId,access,input);
  const updated=this.rooms[roomId];
  if(live&&['pause','withdraw','end-wait'].includes(input.action))this.jobs.get(roomId)?.controller.abort();
  if(live&&updated.conditionVersion!==beforeVersion){
   this.jobs.get(roomId)?.controller.abort();
   if(updated.plan&&!inputsReady(updated).length&&this.liveEnabled){updated.replanPending=true;log(updated,'条件已确认，正在按新条件重新查询；旧方案及已付记录保留。',this.clock());this.commit(updated);if(!this.jobs.has(roomId))this.enqueue(roomId,'replan',true);}
  }
  return this.project(this.rooms[roomId],auth.member.id);
 }
 async intake(input){
  if(!this.liveEnabled)fail('当前是流程演练；没有启用百炼对话。',503);
  if(this.parses.has('intake'))fail('另一段需求正在整理，请稍后重试。',429);
  this.reserveModelCall('intake');
  this.parses.add('intake');
  try{return await interpretIntake(input,{model:this.model,now:this.clock()});}
  catch(e){if(e.status)throw e;fail('百炼暂时未完成整理，请重试或直接核对条件。',502);}
  finally{this.parses.delete('intake');}
 }
 reserveModelCall(subject){
  const day=new Date(this.clock()).toISOString().slice(0,10);
  if(this.usage.day!==day)this.usage={day,total:0,members:{}};
  if(this.usage.total>=200||(this.usage.members[subject]||0)>=60)fail('今天的对话测试额度已用完，仍可直接核对条件；明天可以继续聊。',429);
  this.usage.total++;this.usage.members[subject]=(this.usage.members[subject]||0)+1;
  if(this.usageFile){mkdirSync(path.dirname(this.usageFile),{recursive:true,mode:0o700});writeFileSync(this.usageFile+'.tmp',JSON.stringify(this.usage),{mode:0o600});renameSync(this.usageFile+'.tmp',this.usageFile);}
 }
 async conversation(roomId,access,input){
  const {room,member}=this.authenticate(roomId,access);validateTurn(member,input);
  if(room.dataMode!=='live')return super.conversation(roomId,access,input);
  if(!this.liveEnabled)fail('百炼暂未开启，仍可直接核对条件。',503);
  const key=roomId+member.id;if(this.parses.has(key))fail('你的上一条消息正在整理，请稍候。',429);
  this.reserveModelCall(key);this.parses.add(key);
  try{
   const context=conversationContext(room,member);
   const result=await interpretIntake({draft:context.draft,turns:[...context.turns,{role:'user',text:input.text}].slice(-19),personal:true},{model:this.model,now:this.clock()});
   return super.conversation(roomId,access,input,result);
  }catch(e){if(e.status)throw e;fail('百炼暂时未完成整理，原文仍在输入框，可以重试。',502);}finally{this.parses.delete(key);}
 }
 async interpret(roomId,access,{text,profileRevision}={}) {
  const {room,member}=this.authenticate(roomId,access);
  if(room.dataMode!=='live'||!this.liveEnabled)fail('此旅行使用流程演练；新建真实数据旅行可调用百炼。',503);
  if(profileRevision!==(member.profileRevision||0))fail('个人条件已更新，请重新打开后整理。',409);
  const key=roomId+member.id;if(this.parses.has(key))fail('正在整理这段需求，请稍候。',429);this.reserveModelCall(key);this.parses.add(key);
  try{const draft=await interpretGroup(text,{model:this.model});const current=clone(this.rooms[roomId]),m=current.members.find(x=>x.id===member.id);
   if(!m||profileRevision!==(m.profileRevision||0))fail('整理期间个人条件改变，草稿已丢弃，请重新整理。',409);
   m.aiDraft={...draft,profileRevision};this.commit(current);return draft;
  }catch(e){if(e.status)throw e;fail('百炼整理失败，请重试或直接填写结构化条件。',502);}finally{this.parses.delete(key);}
 }
 enqueue(roomId,kind,automatic=false){
  const room=this.rooms[roomId];if(this.jobs.has(roomId))return;
  if(!automatic&&room.liveQuery?.startedAt>this.clock()-this.manualCooldownMs)fail('刚刚查询过，请一分钟后再刷新；修改条件会自动重新安排。',429);
  const controller=new AbortController(),job={controller,kind,id:token()};this.jobs.set(roomId,job);
  const draft=clone(room);draft.replanPending=false;draft.liveQuery={status:'queued',kind,startedAt:this.clock(),phase:'queued',done:0,total:0};this.commit(draft);
  job.promise=this.queue.then(()=>this.runLive(roomId,job)).catch(()=>{}).finally(()=>{
   this.jobs.delete(roomId);const r=this.rooms[roomId];if(r?.replanPending&&this.liveEnabled&&!inputsReady(r).length)this.enqueue(roomId,'replan',true);
  });this.queue=job.promise;
 }
 async runLive(roomId,job){
  const original=clone(this.rooms[roomId]),fingerprint=tripQueryVersion(original),watchStart=original.watch?.startedAt;
  const active=()=>{const r=this.rooms[roomId];return !job.controller.signal.aborted&&tripQueryVersion(r)===fingerprint&&(job.kind!=='watch'||(r.watch?.startedAt===watchStart&&['watching','waiting-data','waiting-activity','ready'].includes(r.watch.status)&&r.members.every(m=>m.consent&&m.consent.deadline>this.clock())));};
  try{
   if(!active()){const r=clone(this.rooms[roomId]);r.liveQuery={...r.liveQuery,status:'discarded',finishedAt:this.clock(),message:'条件或授权已变，已取消排队查询。'};this.commit(r);return;}
   const result=await realPlan(original,{clock:this.clock,signal:job.controller.signal,model:this.model,
    query:async(command,args,meta)=>{
     if(!active())throw Error('任务已停止');
     const key=JSON.stringify([command,args]),cached=this.cache.get(key);
     if(job.kind!=='watch'&&cached&&this.clock()-cached.at<this.cacheMs)return {...clone(cached.value),cached:true};
     const day=new Date(this.clock()).toISOString().slice(0,10),used=Object.values(this.rooms).reduce((n,r)=>n+(r.liveQuota?.day===day?r.liveQuota.calls:0),0);
     if(used>=this.dailyLimit)throw Object.assign(Error('本机今日调用预算用尽'),{code:'DAILY_LIMIT_EXCEEDED'});
     const r=clone(this.rooms[roomId]);r.liveQuota={day,calls:(r.liveQuota?.day===day?r.liveQuota.calls:0)+1};this.commit(r);
     const value=await this.providerQuery(command,args,meta);this.cache.set(key,{at:this.clock(),value:clone(value)});return value;
    },onProgress:progress=>{if(!active())return;const r=clone(this.rooms[roomId]);r.liveQuery={...r.liveQuery,status:'running',...progress};this.commit(r);}});
   if(!active()){const r=clone(this.rooms[roomId]);r.liveQuery={...r.liveQuery,status:'discarded',message:'条件或授权已变，旧响应未应用。'};this.commit(r);return;}
   const r=clone(this.rooms[roomId]),receipts=result.snapshots.flatMap(s=>s.results.map(x=>({id:x.id,command:x.command,status:x.status,queriedAt:x.queriedAt,cached:x.cached===true,count:x.items.length,...(x.errorCode?{errorCode:x.errorCode}:{})})));
   const quotaHit=receipts.some(x=>x.errorCode==='DAILY_LIMIT_EXCEEDED');
   const outcome=quotaHit?'quota':result.providerFailed?'provider-error':result.plans.length?'quotes':'empty';
   const message=quotaHit?'今日飞猪查询额度已用尽，保留上次成功方案；未使用模拟替代。':result.providerFailed?'部分飞猪查询失败或超时，保留上次成功方案；未使用模拟替代。':result.plans.length?'真实候选已更新，税费、房型与库存仍待飞猪核价。':'飞猪已返回结果，但本轮无满足全部限制的机酒组合。';
   r.liveQuery={...r.liveQuery,status:result.providerFailed?'error':'done',outcome,finishedAt:this.clock(),message,receipts};
   if(job.kind==='watch'){applyLiveWatch(r,result,this.clock(),this.liveIntervalMs);}
   else if(!result.providerFailed){r.candidates=result.plans;r.planErrors=result.errors;r.narrative=result.narrative?{...result.narrative,conditionVersion:original.conditionVersion,queryVersion:result.queryVersion}:null;log(r,result.plans.length?'已根据全部成员条件生成真实机酒候选，等待大家核对。':'本轮未取得可行组合，原方案保留。',this.clock(),result.plans.length?'info':'decision');}
   else r.planErrors=quotaHit?['今日飞猪查询额度已用尽，请明天或调整日限额后再查，当前未用模拟替代。']:result.errors;
   if(!result.providerFailed){r.liveSnapshot=result.snapshots;r.liveLastSuccessAt=this.clock();}
   this.commit(r);
  }catch{
   const r=clone(this.rooms[roomId]);r.liveQuery={...r.liveQuery,status:job.controller.signal.aborted?'discarded':'error',finishedAt:this.clock(),message:'本轮未完成，原方案保留。'};
   if(job.kind==='watch'&&r.watch&&['watching','waiting-data','waiting-activity','ready'].includes(r.watch.status)){r.watch.error='本轮未完成，保留上次成功报价。';r.watch.status='waiting-data';r.watch.nextCheckAt=this.clock()+this.liveIntervalMs*2;}
   this.commit(r);
  }
 }
 check(){
  super.check();if(!this.liveEnabled)return;
  for(const r of Object.values(this.rooms))if(r.dataMode==='live'&&!this.jobs.has(r.id)){
   if(r.replanPending&&!inputsReady(r).length)this.enqueue(r.id,'replan',true);
   else if(r.watch&&['watching','waiting-data','waiting-activity','ready'].includes(r.watch.status)&&r.watch.nextCheckAt<=this.clock())this.enqueue(r.id,'watch',true);
  }
 }
 async waitForIdle(){while(this.jobs.size)await Promise.all([...this.jobs.values()].map(j=>j.promise));}
}

export function createGroupHandler(service,{readBody,sendJSON,shareBase}={}) {
 return async(req,res,url)=>{
  if(!url.pathname.startsWith('/api/v4/'))return false;
  const send=(code,value)=>sendJSON(res,code,value);
  try{
   if(url.pathname==='/api/v4/config'&&req.method==='GET'){send(200,{mode:service.liveEnabled?'live-group-travel':'synthetic-group-travel',liveEnabled:service.liveEnabled,orders:'simulation',shareBase:shareBase(req),checkIntervalMs:service.liveIntervalMs||CHECK_MS});return true;}
   if(req.method==='POST'&&url.pathname==='/api/v4/trips'){send(201,service.create(await readBody(req)));return true;}
   if(req.method==='POST'&&url.pathname==='/api/v4/intake'){send(200,await service.intake(await readBody(req)));return true;}
   if(req.method==='POST'&&url.pathname==='/api/v4/invite-info'){const b=await readBody(req);send(200,service.inviteInfo(b.invite));return true;}
   if(req.method==='POST'&&url.pathname==='/api/v4/join'){const b=await readBody(req);send(200,service.claim(b.invite,b.name));return true;}
   const match=url.pathname.match(/^\/api\/v4\/trips\/([a-f0-9-]+)(\/(?:actions|interpret|conversation))?$/);
   if(match){const access=(req.headers.authorization||'').replace(/^Bearer /,'');
    if(req.method==='GET'&&!match[2]){send(200,service.read(match[1],access));return true;}
    if(req.method==='POST'&&match[2]==='/interpret'){send(200,await service.interpret(match[1],access,await readBody(req)));return true;}
    if(req.method==='POST'&&match[2]==='/conversation'){send(200,await service.conversation(match[1],access,await readBody(req)));return true;}
    if(req.method==='POST'&&match[2]==='/actions'){send(200,service.action(match[1],access,await readBody(req)));return true;}
   }
   send(404,{error:'没有这个操作'});
  }catch(e){send(e.status||500,{error:e.status?e.message:'本地协作服务未完成请求，请刷新后重试。'});}
  return true;
 };
}
