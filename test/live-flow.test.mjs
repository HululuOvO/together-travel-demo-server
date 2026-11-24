import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {GroupService} from '../group-service.mjs';
import {buildOrders,tick,clone} from '../group-engine.mjs';
import {transportCandidates,liveFlightValid,applyLiveWatch} from '../group-live.mjs';
import {activeNarrative,resolveShareAction} from '../public/workspace-model.mjs';
import {resolveShareBase} from '../server.mjs';

const model=async()=>({output:{summary:'兼顾偏好，费用待核。',questions:['确认接驳时间'],requirements:{origin:'上海',budget:5000}},receipt:{provider:'阿里云百炼',model:'fixture-model',at:'2099-05-01T00:00:00Z'}});
function fixture(n=2,options={}){
 let now=Date.parse('2099-05-01T08:00:00+08:00'),price=600,failQuery=false,empty=false,missingHotel=false,shift=0,calls=[],rid='';
 const query=async(command,args)=>{
  calls.push({command,args,at:now});if(failQuery)throw Error('secret-do-not-leak');const get=k=>args[args.indexOf(k)+1],dest=service.rooms[rid]?.destination||'杭州';let items=[];
  if(!empty&&command==='search-flight'){
   const day=get('--dep-date'),isOut=get('--destination')===dest,dep=isOut?(shift?'20:00:00':'18:00:00'):'18:00:00',arr=isOut?(shift?'22:00:00':'20:00:00'):'20:00:00';
   items=[{ticketPrice:price,journeys:[{segments:[{depCityName:get('--origin'),arrCityName:get('--destination'),depDateTime:day+' '+dep,arrDateTime:day+' '+arr,depStationName:'测试机场',arrStationName:'目的机场',marketingTransportNo:get('--origin')+'001',stopInfos:[],quantity:null}]}],jumpUrl:'https://router.feizhu.com/fixture'}];
  }else if(!empty)items=[{shId:'fixture-hotel',name:'测试酒店',price:missingHotel?'¥2x':100,detailUrl:'https://router.feizhu.com/hotel'}];
  return {at:new Date(now).toISOString(),raw:{status:0,data:{itemList:items}}};
 };
 const service=new GroupService({clock:()=>now,liveEnabled:true,query,model,cacheMs:0,manualCooldownMs:0,liveIntervalMs:60000,...options});
 const creds=[service.create({name:'甲',friend:'乙',count:n,arrivalMode:'independent',dataMode:'live'})];rid=creds[0].roomId;
 for(const m of service.rooms[rid].members.filter(m=>!m.joined))creds.push(service.claim(m.inviteToken,m.name));
 const raw=()=>service.rooms[rid],read=(i=0)=>service.read(rid,creds[i].access);
 const act=(i,action,data={})=>service.action(rid,creds[i].access,{revision:read(i).revision,action,data});
 const profile=(i,patch={})=>{const m=read(i).members.find(x=>x.id===creds[i].memberId);return act(i,'profile',{name:m.name,profileRevision:m.profileRevision||0,profile:{...m.profile,budget:5000,...patch}});};
 for(let i=0;i<n;i++)profile(i);
 const generate=async()=>{act(0,'generate');await service.waitForIdle();return read().candidates[0];};
 const choose=()=>act(0,'choose',{planId:read().candidates[0].id});
 const consent=()=>{for(let i=0;i<n;i++)act(i,'consent',{accepted:true,planVersion:read().plan.version,cap:5000,strategy:'budget',action:'prepare',maxShift:30,hotelSwap:false,flexGroup:true,advanceCap:15000,deadline:now+3600000});};
 const check=async()=>{now+=60001;service.check();await service.waitForIdle();};
 return {service,raw,read,act,profile,generate,choose,consent,check,creds,rid,calls,setPrice:v=>price=v,setFail:v=>failQuery=v,setEmpty:v=>empty=v,setMissing:v=>missingHotel=v,setShift:v=>shift=v,advance:ms=>now+=ms,get now(){return now;}};
}
test('real pipeline: distinct participants, real candidates, repeated checks, fail-closed order gate',async()=>{
 const t=fixture(3);const third=t.raw().members[2].profile;t.profile(2,{start:third.start.replace(/\d\d$/,d=>String(Number(d)+1).padStart(2,'0')),earliest:'08:00'});
 const p=await t.generate();assert.ok(p,JSON.stringify(t.read().planErrors));assert.equal(p.mode,'live');assert.equal(p.roomNights,3);assert.equal(p.members[2].stayNights,1);assert.equal(t.calls.length,8);assert.ok(t.calls.every(c=>!c.args.includes('双床房')));
 assert.equal(p.total,null);assert.equal(p.feasible,false);assert.ok(p.estimateTotal>0);assert.equal(p.hotel.allocations[1].quote.providerId,'fixture-hotel');
 t.choose();t.consent();const initial=t.read().watch.quote.members[0].out.price;t.setPrice(500);await t.check();
 assert.equal(t.read().watch.checks,1);assert.equal(t.read().watch.quote.members[0].out.price,500);assert.equal(t.read().watch.priceChanges[0].transportDelta,-200);assert.equal(t.read().watch.status,'waiting-data');assert.equal(t.read().batch,null);
 assert.throws(()=>buildOrders(t.raw(),t.now),/完整报价/);const after=t.read().watch.quote.members[0].out.price;tick(t.raw(),t.now+20000,true);assert.equal(t.raw().watch.quote.members[0].out.price,after);
 await t.check();assert.equal(t.read().watch.checks,2);assert.equal(t.read().watch.history.length,2);assert.ok(initial>after);
 assert.equal(t.read(1).members[0].profile.budget,null);assert.equal(t.read(1).liveSnapshot,undefined);
});
test('failed refresh retains last successful quote and backoff; real empty is a separate decision',async()=>{
 const t=fixture();await t.generate();t.choose();t.consent();await t.check();const quote=clone(t.read().watch.quote),last=t.read().watch.lastSuccessAt;
 t.setFail(true);await t.check();assert.deepEqual(t.read().watch.quote,quote);assert.equal(t.read().watch.lastSuccessAt,last);assert.ok(t.read().watch.nextCheckAt>=t.now+120000);assert.equal(t.read().watch.status,'waiting-data');assert.ok(!JSON.stringify(t.read()).includes('secret-do-not-leak'));
 t.setFail(false);t.setEmpty(true);t.advance(120000);await t.check();assert.equal(t.read().stage,'needs-decision');assert.equal(t.read().batch,null);
});
test('condition change automatically re-queries correct date and leaves old plan for comparison',async()=>{
 const t=fixture(3);await t.generate();t.choose();t.consent();const old=clone(t.read().plan);const p=t.raw().members[2].profile;
 const next=new Date(Date.parse(p.start)+86400000).toISOString().slice(0,10);t.profile(2,{start:next,earliest:'08:00'});await t.service.waitForIdle();
 assert.equal(t.read().plan.id,old.id);assert.ok(t.read().plan.conditionVersion<t.read().conditionVersion);assert.equal(t.read().candidates[0].members[2].stayNights,1);assert.ok(t.calls.some(c=>c.command==='search-flight'&&c.args.includes(next)));
 t.choose();assert.ok(t.read().plan.changes.find(c=>c.id===t.creds[2].memberId).outChanged);assert.equal(t.read().members[2].consent,null);
});
test('generation deduplicates identical legs, handles masked prices, and cannot synthesize inventory',async()=>{
 const t=fixture(2);t.profile(1,{origin:'上海'});t.setMissing(true);const p=await t.generate();assert.equal(t.calls.length,3);assert.equal(p.estimateTotal,null);assert.equal(p.hotel.total,null);assert.ok(p.members.every(m=>m.out.source==='FlyAI'));assert.ok(!JSON.stringify(p).includes('SIM-'));
 t.act(0,'choose',{planId:p.id});assert.throws(()=>t.act(0,'scenario',{type:'drop'}),/不支持/);
});
test('in-flight old query is discarded after conditions change, with automatic latest replacement',async()=>{
 const t=fixture(1);await t.generate();t.choose();let release,entered;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r),original=t.service.providerQuery;let once=true;
 t.service.providerQuery=async(...args)=>{if(once){once=false;entered();await gate;}return original(...args);};
 t.act(0,'generate');await started;t.profile(0,{prefs:'新偏好'});release();await t.service.waitForIdle();assert.equal(t.read().candidates[0].conditionVersion,t.read().conditionVersion);assert.equal(t.read().liveQuery.status,'done');
});
test('withdrawal during refresh discards late response, never restores watch or orders',async()=>{
 const t=fixture(1);await t.generate();t.choose();t.consent();let release,entered;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r),original=t.service.providerQuery;
 t.service.providerQuery=async(...args)=>{entered();await gate;return original(...args);};t.act(0,'refresh-live');await started;t.act(0,'withdraw');release();await t.service.waitForIdle();assert.equal(t.read().stage,'stopped');assert.equal(t.read().watch.status,'stopped');assert.equal(t.read().batch,null);
});
test('persistent watch resumes after service restart, expired authorizations stop before network',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'together-live-')),file=path.join(dir,'rooms.json'),t=fixture(1,{file});await t.generate();t.choose();t.consent();
 let calls=0;const s=new GroupService({file,clock:()=>t.now+3600001,liveEnabled:true,query:async()=>{calls++;throw Error('must not call');},model});s.check();await s.waitForIdle();assert.equal(s.rooms[t.rid].watch.status,'expired');assert.equal(calls,0);
});
test('model draft is private and cannot confirm or overwrite constraints; stale model drafts fail',async()=>{
 const t=fixture();const m=t.raw().members[0],before=clone(m.profile);await t.service.interpret(t.rid,t.creds[0].access,{text:'我的需求',profileRevision:m.profileRevision});assert.deepEqual(t.raw().members[0].profile,before);assert.ok(t.read().members[0].aiDraft);assert.equal(t.read(1).members[0].aiDraft,undefined);
 let release;const gate=new Promise(r=>release=r);t.service.model=async()=>{await gate;return model();};const pending=t.service.interpret(t.rid,t.creds[0].access,{text:'新需求',profileRevision:m.profileRevision});t.profile(0,{budget:3000});release();await assert.rejects(pending,/丢弃/);
});
test('hard flight constraints reject wrong cities, multi-segment direct claims and intermediate red-eyes',()=>{
 const p={origin:'上海',start:'2099-05-08',end:'2099-05-10',earliest:'18:00',latest:'22:00',directOnly:true,noRedEye:true};
 const f={from:'上海',to:'成都',startAt:Date.parse(p.start+'T18:00:00+08:00'),endAt:Date.parse(p.start+'T20:00:00+08:00'),segments:1,journeys:1,stops:0};assert.ok(liveFlightValid(f,p,'out','成都'));
 assert.ok(!liveFlightValid({...f,segments:2},p,'out','成都'));assert.ok(!liveFlightValid({...f,to:'杭州'},p,'out','成都'));assert.ok(!liveFlightValid({...f,segmentTimes:[Date.parse(p.start+'T23:30:00+08:00')]},p,'out','成都'));
});
test('real mode is fixed at creation and unavailable while providers disabled',()=>{const s=new GroupService();assert.throws(()=>s.create({name:'甲',dataMode:'live'}),/尚未开启/);const room=s.create({name:'甲'});assert.equal(room.room.dataMode,'simulation');});
test('limited cheapest results trigger a bounded time-oriented pass without relaxing constraints',async()=>{
 const t=fixture(2),original=t.service.providerQuery,dest=t.raw().destination;
 t.profile(1,{start:new Date(Date.parse(t.raw().members[1].profile.start)+86400000).toISOString().slice(0,10),earliest:'08:00'});
 t.service.providerQuery=async(command,args,meta)=>{const r=await original(command,args,meta);if(command==='search-flight'){const get=k=>args[args.indexOf(k)+1],s=r.raw.data.itemList[0].journeys[0].segments[0],day=get('--dep-date');if(get('--destination')===dest&&get('--origin')==='深圳'&&get('--sort-type')==='3'){s.depDateTime=day+' 20:00:00';s.arrDateTime=day+' 22:00:00';}if(get('--origin')===dest&&get('--sort-type')==='3'){s.depDateTime=day+' 07:00:00';s.arrDateTime=day+' 09:00:00';}}return r;};
 const p=await t.generate();assert.ok(p);assert.ok(t.calls.some(c=>c.args.includes('7')));assert.ok(t.calls.some(c=>c.args.includes('6')));assert.ok(p.hours>=12);assert.ok(t.calls.length<=10);
});
test('paid flight ID and amount survive condition replan; incompatible changes block replacement',async()=>{
 const t=fixture(2);await t.generate();t.choose();const p=t.raw().plan,m=p.members[0];t.raw().retainedOrders=[{id:'paid-fixture',kind:'out',travelerId:m.id,ownerId:m.id,status:'paid',amount:600,productKey:m.out.id,product:clone(m.out),label:'甲去程'}];t.service.persist();
 t.setPrice(400);t.profile(1,{prefs:'换个玩法'});await t.service.waitForIdle();let candidate=t.read().candidates[0];assert.equal(candidate.members[0].out.price,600);assert.equal(candidate.members[0].out.paidOrderId,'paid-fixture');t.choose();assert.equal(t.read().retainedOrders[0].id,'paid-fixture');
 t.profile(0,{origin:'广州'});await t.service.waitForIdle();candidate=t.read().candidates[0];assert.ok(candidate.lockedConflicts.some(x=>x.id==='paid-fixture'));assert.throws(()=>t.choose(),/已付款项目冲突/);
});
test('manual query dedupe, daily local budget and paused restoration do not trigger extra calls',async()=>{
 const t=fixture(1,{dailyLimit:2});const p=await t.generate();assert.equal(p,undefined);assert.equal(t.read().liveQuery.status,'error');assert.equal(t.read().liveQuery.outcome,'quota');assert.equal(t.calls.length,2);
 const u=fixture(1);await u.generate();u.choose();u.consent();u.act(0,'pause');const n=u.calls.length;u.advance(360000);u.service.check();await u.service.waitForIdle();assert.equal(u.calls.length,n);assert.equal(u.read().watch.status,'paused');
});
test('unaffected live monitoring consent carries, but unknown price never authorizes orders',async()=>{
 const t=fixture(3);await t.generate();t.choose();t.consent();const p=t.raw().members[2].profile;
 t.profile(2,{start:new Date(Date.parse(p.start)+86400000).toISOString().slice(0,10),earliest:'08:00'});await t.service.waitForIdle();t.choose();
 assert.ok(t.raw().members[0].consent);assert.ok(t.raw().members[1].consent);assert.equal(t.raw().members[2].consent,null);assert.equal(t.raw().plan.completePrice,false);assert.equal(t.raw().batch,null);
});
test('cancelled queued work becomes discarded instead of leaving the UI permanently busy',async()=>{
 const t=fixture(1);let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r),original=t.service.providerQuery;let first=true;
 t.service.providerQuery=async(...args)=>{if(first){first=false;entered();await gate;}return original(...args);};t.act(0,'generate');await started;
 const b=t.service.create({name:'另一趟',count:1,dataMode:'live'}),read=()=>t.service.read(b.roomId,b.access),act=(action,data={})=>t.service.action(b.roomId,b.access,{revision:read().revision,action,data});const m=read().members[0];act('profile',{name:m.name,profileRevision:0,profile:m.profile});act('generate');act('withdraw');release();await t.service.waitForIdle();assert.equal(read().liveQuery.status,'discarded');assert.equal(read().stage,'stopped');
});
test('chosen flight and hotel are explicitly rechecked when absent from ranked search results',async()=>{
 const t=fixture(2);t.profile(1,{origin:'上海'});const base=t.service.providerQuery;let shifted=false;
 t.service.providerQuery=async(command,args,meta)=>{const r=await base(command,args,meta);if(command==='search-flight')r.raw.data.itemList[0].journeys[0].segments[0].marketingTransportNo=shifted&&!args.includes('--transport-no')?'CA101':'CA100';else if(shifted&&!args.includes('--key-words'))r.raw.data.itemList[0].shId='another-hotel';return r;};
 await t.generate();t.choose();t.consent();shifted=true;await t.check();assert.equal(t.read().watch.status,'waiting-data');assert.equal(t.read().watch.quote.members[0].out.flight,'CA100');assert.equal(t.read().watch.quote.hotel.id,t.read().plan.hotel.id);
 assert.equal(t.calls.filter(c=>c.args.includes('--transport-no')).length,2);assert.equal(t.calls.filter(c=>c.args.includes('--key-words')).length,1);
});

test('live watch logs verifiable FlyAI flight reference price drops even when hotel is missing, without duplicates or private budgets',async()=>{
 const t=fixture(1);t.setMissing(true);
 await t.generate();t.choose();t.consent();
 const dropEvents=()=>t.read().events.filter(e=>e.message.includes('飞猪参考价下降'));
 // Unchanged price on first check produces no drop notice
 await t.check();assert.equal(dropEvents().length,0);assert.equal(t.read().watch.status,'waiting-data');assert.equal(t.read().batch,null);
 // Reference price drops 600 -> 500 while hotel price is still missing
 t.setPrice(500);await t.check();
 const firstDrops=dropEvents();assert.equal(firstDrops.length,2);
 for(const e of firstDrops){
  assert.ok(e.message.includes('飞猪参考价下降'));
  assert.ok(e.message.includes('最终以飞猪核价为准'));
  assert.ok(!/5000|预算|目标价|整趟达标|下单成功/.test(e.message));
 }
 assert.equal(t.read().watch.status,'waiting-data');assert.equal(t.read().batch,null);
 // Repeat check with same 500 or price rise 550 does not re-emit
 await t.check();assert.equal(dropEvents().length,2);
 t.setPrice(550);await t.check();assert.equal(dropEvents().length,2);
 // New genuine drop 550 -> 480 emits new drop events; replaying identical fact does not duplicate
 t.setPrice(480);await t.check();assert.equal(dropEvents().length,4);
 const snapQuote=clone(t.raw().watch.quote),beforeReplay=dropEvents().length;
 t.raw().watch.quote.members[0].out.price=550;
 applyLiveWatch(t.raw(),{plans:[snapQuote],errors:[],providerFailed:false},t.now+1000,60000);
 assert.equal(dropEvents().length,beforeReplay);
});

test('live watch does not emit flight drop alerts on flight swap, provider failure, or paid legs',async()=>{
 const t=fixture(1);const base=t.service.providerQuery;let flightNo='MU100';
 t.service.providerQuery=async(command,args,meta)=>{const r=await base(command,args,meta);if(command==='search-flight')r.raw.data.itemList[0].journeys[0].segments[0].marketingTransportNo=flightNo;return r;};
 await t.generate();t.choose();t.consent();
 const dropEvents=()=>t.read().events.filter(e=>e.message.includes('飞猪参考价下降'));
 // Provider failure retains quote and emits no drop alert
 t.setPrice(450);t.setFail(true);await t.check();assert.equal(dropEvents().length,0);
 // Flight swap with lower price does not emit false drop alert
 t.setFail(false);flightNo='MU200';t.advance(120000);await t.check();assert.equal(dropEvents().length,0);
 // Paid leg with lower price in applyLiveWatch does not emit drop alert
 const u=fixture(1);await u.generate();u.choose();u.consent();
 const nextQuote=clone(u.raw().watch.quote);
 u.raw().watch.quote.members[0].out.paidOrderId='paid-out-1';
 nextQuote.members[0].out.paidOrderId='paid-out-1';
 nextQuote.members[0].out.price=400;
 applyLiveWatch(u.raw(),{plans:[nextQuote],errors:[],providerFailed:false},u.now+60001,60000);
 assert.equal(u.read().events.filter(e=>e.message.includes('飞猪参考价下降')).length,0);
});

test('live watch logs comparable FlyAI hotel nightly starting-price drops and ignores non-comparable changes',async()=>{
 const t=fixture(2);let hotelPrice=180;const base=t.service.providerQuery;
 t.service.providerQuery=async(command,args,meta)=>{const r=await base(command,args,meta);if(command==='search-hotel')r.raw.data.itemList[0].price=hotelPrice;return r;};
 await t.generate();t.choose();t.consent();
 const hotelDrops=()=>t.read().events.filter(e=>e.message.includes('酒店每晚起价下降'));
 // Comparable same providerId, same stay interval & allocation, same starting-price basis: 180 -> 140
 hotelPrice=140;await t.check();
 assert.equal(hotelDrops().length,1);
 assert.ok(hotelDrops()[0].message.includes('最终以飞猪核价为准'));
 assert.ok(!/5000|预算|目标价|整趟达标|下单成功/.test(hotelDrops()[0].message));
 assert.equal(t.read().watch.status,'waiting-data');assert.equal(t.read().batch,null);
 // Repeat check at 140 does not duplicate
 await t.check();assert.equal(hotelDrops().length,1);
 // Non-comparable quoteKind, comparable=false, different providerId, or different stay range do not trigger alerts
 const cases=[
  q=>{q.hotel.allocations[0].quote.quoteKind='reference';q.hotel.allocations[0].quote.price=120;},
  q=>{q.hotel.allocations[0].quote.comparable=false;q.hotel.allocations[0].quote.price=120;},
  q=>{q.hotel.allocations[0].quote.providerId='other-hotel';q.hotel.allocations[0].quote.price=120;},
  q=>{q.hotel.allocations[0].end='2099-05-11';q.hotel.allocations[0].quote.price=120;}
 ];
 for(const mutate of cases){
  const roomCopy=clone(t.raw()),nextQuote=clone(roomCopy.watch.quote);mutate(nextQuote);
  const before=roomCopy.events.filter(e=>e.message.includes('酒店每晚起价下降')).length;
  applyLiveWatch(roomCopy,{plans:[nextQuote],errors:[],providerFailed:false},t.now+60001,60000);
  assert.equal(roomCopy.events.filter(e=>e.message.includes('酒店每晚起价下降')).length,before);
 }
});

test('live narrative tags conditionVersion and hides stale interpretation after condition changes',async()=>{
 const t=fixture(2);
 await t.generate();
 const fresh=t.read();
 assert.equal(fresh.narrative.conditionVersion,fresh.conditionVersion);
 const shown=activeNarrative(fresh);
 assert.ok(shown);
 assert.equal(shown.summary,'兼顾偏好，费用待核。');
 assert.deepEqual(shown.questions,['确认接驳时间']);
 assert.equal(activeNarrative({...fresh,conditionVersion:fresh.conditionVersion+1}),null);
 assert.equal(activeNarrative({...fresh,candidates:[],plan:null}),null);
 assert.equal(activeNarrative({...fresh,dataMode:'simulation'}),null);
});

test('share action copies pending one-time invite or guides owner to add member',()=>{
 const s=new GroupService({liveEnabled:true});
 const created=s.create({name:'甲',friend:'乙',count:2,dataMode:'live'});
 const pending=created.room.members.find(m=>!m.joined);
 const base=resolveShareBase({host:'localhost',port:4319});
 const ownerPending=resolveShareAction(created.room,{isShowcase:false,shareBase:base});
 assert.equal(ownerPending.kind,'invite');
 assert.equal(ownerPending.name,'乙');
 const parsed=new URL(ownerPending.url);
 assert.equal(parsed.pathname,'/join');
 assert.equal(new URLSearchParams(parsed.hash.slice(1)).get('invite'),pending.inviteToken);
 const guest=s.claim(pending.inviteToken,'乙');
 assert.equal(resolveShareAction(s.read(created.roomId,created.access),{isShowcase:false,shareBase:base}).kind,'add-member');
 assert.equal(resolveShareAction(s.read(created.roomId,guest.access),{isShowcase:false,shareBase:base}).kind,'guest-notice');
 assert.equal(resolveShareAction(created.room,{isShowcase:true,shareBase:base}).kind,'snapshot');
});

test('resolveShareBase keeps loopback local and honors public origin when configured',()=>{
 const lan='192.168.1.20';
 assert.equal(new URL(resolveShareBase({host:'127.0.0.1',boundAddress:'127.0.0.1',addresses:[lan],port:4319})).hostname,'127.0.0.1');
 assert.equal(new URL(resolveShareBase({host:'localhost',addresses:[lan],port:4319})).hostname,'127.0.0.1');
 assert.equal(new URL(resolveShareBase({host:'0.0.0.0',boundAddress:'0.0.0.0',addresses:[lan],port:4319})).hostname,lan);
 const origin='https://'+['travel','example'].join('.');
 assert.equal(resolveShareBase({publicOrigin:origin,basePath:'/play',host:'0.0.0.0',port:4319}),origin+'/play');
});

test('liveOnly production service defaults to live rooms, rejects simulation, and preserves live watch without orders',async()=>{
 const t=fixture(2,{liveOnly:true});
 const defaultRoom=t.service.create({name:'丙',friend:'丁',count:2});
 assert.equal(defaultRoom.room.dataMode,'live');
 assert.throws(()=>t.service.create({name:'丙',dataMode:'simulation'}),/不支持创建模拟/);
 await t.generate();t.choose();t.consent();
 assert.throws(()=>t.act(0,'scenario',{type:'drop'}),/不支持/);
 t.setPrice(500);await t.check();
 assert.equal(t.read().watch.status,'waiting-data');
 assert.equal(t.read().batch,null);
 assert.ok(t.read().events.some(e=>e.message.includes('飞猪参考价下降')));
});
