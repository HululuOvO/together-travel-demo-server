import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GroupService} from '../group-service.mjs';
import {DemoStore} from '../pages/demo-store.mjs';
import {buildOrders} from '../group-engine.mjs';
import {listHandoff,handoffSourceUrl} from '../group-handoff.mjs';

function fixture(options={}){
 const now=Date.parse('2099-05-01T08:00:00+08:00');
 const service=new GroupService({clock:()=>now,...options}),creds=[service.create({name:'甲',friend:'乙',count:2,arrivalMode:'independent'})],rid=creds[0].roomId;
 for(const m of service.rooms[rid].members.filter(m=>!m.joined))creds.push(service.claim(m.inviteToken,m.name));
 const raw=()=>service.rooms[rid],read=(i=0)=>service.read(rid,creds[i].access);
 const act=(i,action,data={})=>service.action(rid,creds[i].access,{revision:read(i).revision,action,data});
 const profile=(i,patch={})=>{const m=read(i).members.find(m=>m.id===creds[i].memberId);act(i,'profile',{name:m.name,profileRevision:m.profileRevision||0,profile:{...m.profile,budget:5000,...patch}});};
 const choose=()=>{act(0,'generate');act(0,'choose',{planId:read().candidates.find(p=>p.variant==='meet').id});};
 for(let i=0;i<creds.length;i++)profile(i);choose();
 const data=(i,key,patch={})=>{const h=read(i).handoff,item=h.items.find(x=>x.key===key);return {planVersion:h.planVersion,conditionVersion:h.conditionVersion,itemKey:key,identity:item.identity,...patch};};
 const save=(i,key,patch={})=>act(i,'handoff-save',data(i,key,patch));
 return {service,creds,rid,raw,read,act,profile,choose,data,save,now};
}
function complete(item){return {total:1234.56,sourceUrl:'https://www.fliggy.com/',checks:Object.fromEntries(item.checks.map(c=>[c.key,true])),note:'在来源页面看到的价格；实际下单前复核。'};}

test('handoff handles old rooms with no plan or handoff fields',()=>{
 const empty=listHandoff({members:[],destination:'杭州'},'nobody');
 assert.equal(empty.status,'no-plan');assert.equal(empty.items.length,0);assert.equal(empty.total,null);assert.deepEqual(empty.history,[]);
 const t=fixture();const h=t.read().handoff;
 assert.equal(h.status,'needs-check');assert.equal(h.items.length,5);assert.ok(h.items.every(i=>i.status==='missing'&&i.record===null));
 assert.ok(h.items.every(i=>i.sourceUrl===''));assert.equal(t.read().handoffRecords,undefined);
 delete t.raw().plan.version;assert.equal(t.read().handoff.status,'stale-plan');
 assert.throws(()=>t.save(0,h.items[0].key),e=>e.status===409);
});

test('partial observations can be completed later without losing earlier records',()=>{
 const t=fixture(),item=t.read().handoff.items[0];
 t.save(0,item.key,{total:1000});let h=t.read().handoff;
 assert.equal(h.status,'partial');assert.equal(h.items[0].status,'partial');assert.ok(h.items[0].missing.includes('飞猪来源链接'));assert.equal(h.total,null);assert.equal(h.knownTotal,1000);
 t.save(0,item.key,{sourceUrl:'https://feizhu.com/',checks:Object.fromEntries(item.checks.map(c=>[c.key,true]))});h=t.read().handoff;
 assert.equal(h.items[0].status,'recorded');assert.equal(h.items[0].record.total,1000);assert.equal(h.items[0].record.at,t.now);assert.equal(h.history.length,1);assert.equal(h.history[0].sourceUrl,'');
 t.save(0,item.key,{checks:{termsChecked:false}});assert.equal(t.read().handoff.items[0].status,'partial');assert.equal(t.read().handoff.history.length,2);
});

test('only the traveler records their transport and only the owner records the shared hotel',()=>{
 const t=fixture(),guestItem=t.read().handoff.items.find(i=>i.memberId===t.creds[1].memberId),hotel=t.read(1).handoff.items.find(i=>i.kind==='hotel');
 assert.equal(guestItem.canEdit,false);assert.equal(hotel.canEdit,false);
 assert.throws(()=>t.save(0,guestItem.key,complete(guestItem)),e=>e.status===403);
 t.raw().members[1].delegation={byId:t.creds[0].memberId,until:t.now+100000,cap:99999};
 assert.throws(()=>t.save(0,guestItem.key,complete(guestItem)),e=>e.status===403);
 assert.throws(()=>t.save(1,hotel.key,complete(hotel)),e=>e.status===403);
 t.save(1,guestItem.key,complete(guestItem));assert.equal(t.read().handoff.items.find(i=>i.key===guestItem.key).record.byId,t.creds[1].memberId);
 t.save(0,hotel.key,complete(hotel));assert.equal(t.read().handoff.items.find(i=>i.key==='hotel').status,'recorded');
});

test('new conditions and plan versions reject old forms and preserve records as history',()=>{
 const t=fixture(),item=t.read().handoff.items[0],stale=t.data(0,item.key,complete(item));t.save(0,item.key,complete(item));
 const oldId=t.read().handoff.items[0].record.id;t.profile(1,{prefs:'晚一点到'});
 assert.equal(t.read().handoff.status,'stale-plan');assert.ok(t.read().handoff.items.every(i=>!i.canEdit));assert.equal(t.read().handoff.items[0].record,null);
 assert.throws(()=>t.act(0,'handoff-save',stale),e=>e.status===409);t.choose();
 const h=t.read().handoff;assert.equal(h.items[0].status,'stale');assert.equal(h.items[0].previousRecord.id,oldId);assert.ok(h.history.some(r=>r.id===oldId));
 assert.throws(()=>t.act(0,'handoff-save',stale),e=>e.status===409);
});

test('changed product or refreshed price invalidates observations even within the same plan version',()=>{
 const t=fixture(),item=t.read().handoff.items[0];t.save(0,item.key,complete(item));const old=t.data(0,item.key,complete(item));
 t.raw().watch={quote:structuredClone(t.raw().plan),status:'waiting-data'};
 t.raw().watch.quote.members[0].out.price+=10;
 let h=t.read().handoff;assert.equal(h.items[0].status,'stale');assert.equal(h.items[0].record,null);assert.equal(h.history.length,1);
 assert.throws(()=>t.act(0,'handoff-save',old),/已经变化/);t.save(0,item.key,{total:1100});
 assert.equal(t.read().handoff.items[0].status,'partial');assert.equal(t.read().handoff.items[0].record.sourceUrl,'');
 t.raw().watch.quote.members[0].out.id+='-new';assert.equal(t.read().handoff.items[0].status,'stale');
 const hotel=t.read().handoff.items.find(i=>i.kind==='hotel');t.save(0,hotel.key,complete(hotel));
 t.raw().watch.quote.hotel.allocations[0].end='2099-06-01';h=t.read().handoff;
 assert.equal(h.items.find(i=>i.kind==='hotel').status,'stale');assert.equal(h.total,null);
});

test('unchanged refresh metadata does not erase product-bound manual observations',()=>{
 const t=fixture(),item=t.read().handoff.items[0];t.save(0,item.key,complete(item));
 t.raw().watch={quote:structuredClone(t.raw().plan),status:'waiting-data'};
 t.raw().watch.quote.quotedAt=t.now+60000;t.raw().watch.quote.members[0].out.queriedAt=new Date(t.now+60000).toISOString();
 t.service.commit(t.raw());assert.equal(t.read().handoff.items[0].status,'recorded');assert.equal(t.read().handoff.items[0].record.invalidatedAt,null);
});

for(const recordedDuringChange of [false,true])test(`price rebound never revives old observations (${recordedDuringChange?'with':'without'} an intermediate record)`,()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'together-handoff-rebound-'));
 try{
  const file=path.join(dir,'rooms.json'),t=fixture({file});
  t.raw().watch={quote:structuredClone(t.raw().plan),status:'waiting-data'};t.raw().watch.quote.members[0].out.price=600;t.service.commit(t.raw());
  const item=t.read().handoff.items[0];t.save(0,item.key,complete(item));const first=t.read().handoff.items[0].record.id;
  t.raw().watch.quote.members[0].out.price=700;t.service.commit(t.raw());
  assert.equal(t.read().handoff.items[0].status,'stale');assert.equal(t.raw().handoffRecords.find(r=>r.id===first).invalidatedAt,t.now);
  if(recordedDuringChange)t.save(0,item.key,{...complete(item),total:1400});
  t.raw().watch.quote.members[0].out.price=600;t.service.commit(t.raw());
  const h=t.read().handoff;assert.equal(h.items[0].status,'stale');assert.equal(h.items[0].record,null);assert.equal(h.total,null);
  assert.ok(h.history.every(r=>Number.isFinite(r.invalidatedAt)));
  const restored=new GroupService({file,clock:()=>t.now});assert.equal(restored.read(t.rid,t.creds[0].access).handoff.items[0].status,'stale');
  const before=JSON.stringify(t.raw());t.read();t.read(1);assert.equal(JSON.stringify(t.raw()),before,'projection must not write invalidation state');
  t.save(0,item.key,{note:'重新开始核对'});let current=t.read().handoff.items[0];assert.equal(current.status,'partial');assert.equal(current.record.total,null);assert.equal(current.record.sourceUrl,'');assert.ok(Object.values(current.record.checks).every(v=>v===false));
  t.save(0,item.key,complete(current));current=t.read().handoff.items[0];assert.equal(current.status,'recorded');assert.notEqual(current.record.id,first);assert.equal(current.record.invalidatedAt,null);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('timer-driven synthetic changes persist irreversible handoff invalidation',()=>{
 const t=fixture();
 for(let i=0;i<t.creds.length;i++)t.act(i,'consent',{accepted:true,planVersion:t.read().plan.version,cap:5000,strategy:'budget',action:'notify',maxShift:30,hotelSwap:false,flexGroup:true,advanceCap:12000,deadline:t.now+3600000});
 const item=t.read().handoff.items[0];t.save(0,item.key,complete(item));
 t.service.clock=()=>t.now+16000;t.service.check();
 assert.equal(t.raw().handoffRecords[0].invalidatedAt,t.now+16000);assert.equal(t.read().handoff.items[0].status,'stale');
});

test('live refresh commits invalidate records without calls to external providers',async()=>{
 let price=600;
 const query=async(command,args)=>{
  const get=key=>args[args.indexOf(key)+1],day=get('--dep-date');
  const item=command==='search-flight'?{ticketPrice:price,journeys:[{segments:[{depCityName:get('--origin'),arrCityName:get('--destination'),depDateTime:day+' 18:00:00',arrDateTime:day+' 20:00:00',depStationName:'测试机场',arrStationName:'目的机场',marketingTransportNo:'CA100',stopInfos:[]}]}],jumpUrl:'https://router.feizhu.com/fixture'}:{shId:'fixture-hotel',name:'测试酒店',price:100,detailUrl:'https://router.feizhu.com/hotel'};
  return {at:'2099-05-01T00:00:00Z',raw:{status:0,data:{itemList:[item]}}};
 };
 const t=fixture({liveEnabled:true,query,model:async()=>({output:{summary:'测试候选',questions:[]},receipt:{model:'fixture'}}),manualCooldownMs:0,cacheMs:0});
 t.raw().dataMode='live';t.act(0,'generate');await t.service.waitForIdle();t.act(0,'choose',{planId:t.read().candidates[0].id});
 for(let i=0;i<t.creds.length;i++)t.act(i,'consent',{accepted:true,planVersion:t.read().plan.version,cap:5000,strategy:'budget',action:'notify',maxShift:30,hotelSwap:false,flexGroup:true,advanceCap:12000,deadline:t.now+3600000});
 const item=t.read().handoff.items[0];t.save(0,item.key,complete(item));
 price=700;t.act(0,'refresh-live');await t.service.waitForIdle();assert.equal(t.read().handoff.items[0].status,'stale');assert.equal(t.raw().handoffRecords[0].invalidatedAt,t.now);
 price=600;t.act(0,'refresh-live');await t.service.waitForIdle();assert.equal(t.read().handoff.items[0].status,'stale');assert.equal(t.raw().batch,null);assert.equal(t.raw().watch.quote.completePrice,false);
});

test('hotel export only includes the checklist applicable to accommodation',()=>{
 const t=fixture(),hotel=t.read().handoff.items.find(i=>i.kind==='hotel');
 t.save(0,hotel.key,complete(hotel));t.raw().handoffRecords[0].checks.baggageChecked=false;
 const h=t.read().handoff,exported=h.export.items.find(i=>i.key==='hotel');
 assert.equal(exported.status,'recorded');assert.deepEqual(Object.keys(exported.record.checks),hotel.checks.map(c=>c.key));
 assert.equal('baggageChecked' in exported.record.checks,false);assert.equal('baggageChecked' in h.items.find(i=>i.key==='hotel').record.checks,false);
});

test('manual total, source and checks are validated and timestamps are server-owned',()=>{
 const t=fixture(),item=t.read().handoff.items[0];
 for(const total of [0,-1,NaN,Infinity,'NaN',false,{},1.001,10000001])assert.throws(()=>t.save(0,item.key,{total}),/总额/);
 for(const sourceUrl of ['http://fliggy.com/','https://fliggy.com.evil.test/','https://fliggy.com@evil.test/','https://name:pass@feizhu.com/','javascript:alert(1)','https://fliggy.com:8080/'])assert.throws(()=>t.save(0,item.key,{sourceUrl}),/来源/);
 assert.throws(()=>t.save(0,item.key,{checks:{productMatched:'true'}}),/明确/);
 t.save(0,item.key,{...complete(item),at:1,byId:'fake',checks:{...complete(item).checks,untrusted:true}});
 const r=t.read().handoff.items[0].record;assert.equal(r.at,t.now);assert.equal(r.byId,t.creds[0].memberId);assert.equal(r.checks.untrusted,undefined);
 t.save(0,item.key,{total:null,sourceUrl:''});assert.equal(t.read().handoff.items[0].status,'partial');
 for(const url of ['https://feizhu.com/','https://fliggy.com/','https://router.feizhu.com/path','https://www.fliggy.com/'])assert.equal(handoffSourceUrl(url),url);
});

test('fully recorded manual observations never complete live quotes, authorize budgets or create orders',()=>{
 const t=fixture({query:async()=>{throw Error('must not query');},model:async()=>{throw Error('must not call model');}});
 t.raw().dataMode='live';t.raw().plan.mode='live';t.raw().plan.completePrice=false;t.raw().plan.total=null;t.raw().plan.feasible=false;
 t.raw().watch={quote:structuredClone(t.raw().plan),status:'waiting-data'};
 const before={plan:structuredClone(t.raw().plan),watch:structuredClone(t.raw().watch),members:structuredClone(t.raw().members)};
 for(let i=0;i<t.creds.length;i++)for(const item of t.read(i).handoff.items.filter(x=>x.canEdit))t.save(i,item.key,complete(item));
 assert.equal(t.read().handoff.status,'recorded');assert.equal(t.read().handoff.total,6172.8);assert.equal(t.read().batch,null);
 assert.deepEqual(t.raw().plan,before.plan);assert.deepEqual(t.raw().watch,before.watch);assert.deepEqual(t.raw().members,before.members);
 assert.throws(()=>buildOrders(t.raw(),t.now),/完整报价/);
});

test('handoff projection and export only contain shared facts and allowlisted manual fields',()=>{
 const t=fixture();t.raw().members[1].profile.brief='PRIVATE ORIGINAL WORDS';t.raw().members[1].profile.budget=987654;
 t.raw().members[1].conversation={turns:[{role:'user',text:'PRIVATE CHAT'}]};t.raw().members[1].consent={cap:765432,target:654321};
 const item=t.read(1).handoff.items.find(i=>i.memberId===t.creds[1].memberId);t.save(1,item.key,complete(item));
 t.raw().handoffRecords[0].rawRoom={private:'PRIVATE INJECTED'};
 const h=t.read().handoff,exported=JSON.stringify(h.export),projected=JSON.stringify(h);
 for(const secret of ['PRIVATE ORIGINAL WORDS','PRIVATE CHAT','987654','765432','654321','PRIVATE INJECTED']){assert.ok(!exported.includes(secret));assert.ok(!projected.includes(secret));}
 assert.equal(h.export.items.find(i=>i.key===item.key).record.byName,'乙');assert.equal(t.read().handoffRecords,undefined);
});

test('manual records survive Node service restoration and remain writable without live accounts',()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'together-handoff-'));
 try{
  const file=path.join(dir,'rooms.json'),t=fixture({file}),item=t.read().handoff.items[0];t.save(0,item.key,complete(item));
  const restored=new GroupService({file,clock:()=>t.now,liveEnabled:false}),room=restored.read(t.rid,t.creds[0].access);
  assert.equal(room.handoff.items[0].status,'recorded');
  const after=restored.action(t.rid,t.creds[0].access,{revision:room.revision,action:'handoff-save',data:{...t.data(0,item.key),note:'继续人工核价'}});
  assert.equal(after.handoff.items[0].record.note,'继续人工核价');assert.equal(after.handoff.history.length,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('Pages uses the same ownership and persistence rules for manual handoff',async()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},store=new DemoStore(storage),host=await store.sample('shared');
 const item=host.room.handoff.items[0],h=host.room.handoff;
 await store.request(`/api/v4/trips/${host.roomId}/actions`,{method:'POST',credential:host.access,data:{revision:host.room.revision,action:'handoff-save',data:{planVersion:h.planVersion,conditionVersion:h.conditionVersion,itemKey:item.key,identity:item.identity,...complete(item)}}});
 const reloaded=await new DemoStore(storage).persona(host.roomId,host.memberId);assert.equal(reloaded.room.handoff.items[0].status,'recorded');
 const guest=await store.persona(host.roomId,host.room.members[1].id);
 await assert.rejects(()=>store.request(`/api/v4/trips/${host.roomId}/actions`,{method:'POST',credential:guest.access,data:{revision:guest.room.revision,action:'handoff-save',data:{planVersion:h.planVersion,conditionVersion:h.conditionVersion,itemKey:item.key,identity:item.identity,...complete(item)}}}),e=>e.status===403);
});
