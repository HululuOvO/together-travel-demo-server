import test from 'node:test';
import assert from 'node:assert/strict';
import {GroupService} from '../group-service.mjs';
import {DemoStore} from '../pages/demo-store.mjs';
import {CHECK_MS} from '../group-engine.mjs';
function fixture(n=3,{join=true}={}) {
 let now=Date.parse('2099-05-01T08:00:00+08:00');
 const service=new GroupService({clock:()=>now}),creds=[service.create({name:'甲',friend:'乙',count:n,arrangement:'organizer',arrivalMode:'independent'})];
 const rid=creds[0].roomId,raw=()=>service.rooms[rid],read=(i=0)=>service.read(rid,creds[i].access);
 const act=(i,action,data={})=>service.action(rid,creds[i].access,{revision:read(i).revision,action,data});
 const joinAll=()=>{for(const m of raw().members.filter(m=>!m.joined))creds.push(service.claim(m.inviteToken,m.name));};
 if(join)joinAll();
 const profile=(i,patch={},grant=false)=>{const m=read(i).members.find(m=>m.id===creds[i].memberId);return act(i,'profile',{name:m.name,profileRevision:m.profileRevision||0,profile:{...m.profile,budget:4500,...patch},allowOrganizer:grant,delegateFlex:grant});};
 const choose=(variant='meet')=>{act(0,'generate');const p=read().candidates.find(p=>p.variant===variant);assert.ok(p,JSON.stringify(read().planErrors));act(0,'choose',{planId:p.id});return p;};
 const grant=(i,extra={})=>act(i,'consent',{accepted:true,planVersion:read().plan.version,cap:4500,target:4500,strategy:'budget',action:'prepare',maxShift:30,hotelSwap:false,flexGroup:true,advanceCap:15000,deadline:now+3600000,...extra});
 const tick=(ms=CHECK_MS)=>{now+=ms;service.check();};
 const prepare=()=>{for(let i=0;i<creds.length;i++)profile(i);choose();for(let i=0;i<creds.length;i++)grant(i);tick();assert.ok(read().batch);};
 return {service,creds,raw,read,act,profile,choose,grant,tick,joinAll,prepare,get now(){return now;}};
}
test('solo completes without an invite and only three mock items',()=>{
 const t=fixture(1);t.prepare();assert.equal(t.read().members.length,1);assert.equal(t.read().batch.items.length,3);
 for(const item of t.read().batch.items)t.act(0,'order',{itemId:item.id,operation:'pay'});
 assert.equal(t.read().stage,'completed');
});
test('organizer draft is discussable before join but cannot authorize any booking',()=>{
 const t=fixture(2,{join:false});t.profile(0);const m=t.raw().members[1];
 t.act(0,'draft-profile',{memberId:m.id,name:'乙',profileRevision:0,profile:{...m.profile,budget:3500}});
 const p=t.choose();assert.equal(p.preview,true);assert.ok(p.pendingConfirmations.some(x=>x.includes('领取')));
 assert.throws(()=>t.grant(0),/未确认/);assert.equal(t.read().watch,null);
 t.joinAll();t.profile(1);t.choose();t.grant(0);t.grant(1);t.tick();assert.ok(t.read().batch);
});
test('organizer proposal cannot overwrite confirmed personal data or private budget',()=>{
 const t=fixture(2);t.profile(0);t.profile(1);const before=structuredClone(t.raw().members[1].profile),m=t.raw().members[1];
 assert.equal(t.read().members[1].profile.budget,null);
 t.act(0,'draft-profile',{memberId:m.id,name:m.name,profileRevision:m.profileRevision,profile:{...before,origin:'广州'}});
 assert.deepEqual(t.raw().members[1].profile,before);assert.equal(t.read(1).members[1].proposal.profile.origin,'广州');
 const proposal=t.read(1).members[1].proposal;t.profile(1,proposal.profile);assert.equal(t.raw().members[1].profile.origin,'广州');assert.equal(t.raw().members[1].proposal,undefined);
});
test('finite delegation lets organizer grant inside scope and cannot widen or retain revoked authority',()=>{
 const t=fixture(2);t.profile(0);t.profile(1,{payer:'organizer'},true);t.choose();t.grant(0);
 const memberId=t.creds[1].memberId,data={memberId,accepted:true,planVersion:t.read().plan.version,cap:4500,target:4500,strategy:'budget',action:'prepare',maxShift:30,deadline:t.now+3600000,flexGroup:true};
 assert.throws(()=>t.act(0,'consent-for',{...data,cap:5000}),/超出/);
 assert.throws(()=>t.act(0,'consent-for',{...data,maxShift:60}),/超出/);
 t.act(0,'consent-for',data);assert.equal(t.raw().members[1].consent.byId,t.creds[0].memberId);t.tick();
 assert.ok(t.read().batch.items.every(i=>i.ownerId===t.creds[0].memberId));
 t.act(1,'delegation-revoke');assert.throws(()=>t.act(0,'consent-for',data),/没有有效/);
 t.choose();assert.equal(t.raw().members[1].consent,null);
});
test('delegation and expiry cannot be inferred from an organizer draft',()=>{
 const t=fixture(2);t.profile(0);t.profile(1);t.choose();
 const data={memberId:t.creds[1].memberId,accepted:true,planVersion:1,cap:4500,target:4000,maxShift:0,deadline:t.now+3600000};
 assert.throws(()=>t.act(0,'consent-for',data),/没有有效/);
 t.profile(1,{},true);t.choose();t.raw().members[1].delegation.until=t.now-1;
 assert.throws(()=>t.act(0,'consent-for',{...data,planVersion:t.read().plan.version}),/没有有效/);
});
test('different arrival/departure dates produce actual room nights and balanced per-person costs',()=>{
 const t=fixture(3);t.profile(0);t.profile(1);const m=t.raw().members[2],next=new Date(Date.parse(m.profile.start+'T12:00:00Z')+86400000).toISOString().slice(0,10);t.profile(2,{start:next,earliest:'08:00'});
 const p=t.choose();assert.equal(p.members[0].stayNights,2);assert.equal(p.members[2].stayNights,1);assert.equal(p.roomNights,3);
 assert.equal(p.members.reduce((n,m)=>n+m.hotelShare,0),p.hotel.total);
 assert.equal(p.cash.reduce((n,m)=>n+m.amount,0),p.total-3*t.raw().reserve);
 assert.equal(p.members[0].out.startAt<t.read().plan.members[2].out.startAt,true);
});
test('room assignments cap occupancy at two and equal split is explicit',()=>{
 const t=fixture(3);for(let i=0;i<3;i++)t.profile(i);
 const settings={settingsVersion:0,destination:t.raw().destination,roomMode:'assigned',reserve:700,minHours:12,maxWait:120,arrivalMode:'independent',splitMode:'equal'};
 for(const m of t.raw().members)settings['room-'+m.id]='A';assert.throws(()=>t.act(0,'settings',settings),/最多两人/);
 settings['room-'+t.creds[2].memberId]='B';t.act(0,'settings',settings);const p=t.choose();assert.equal(p.hotel.allocations.length,2);assert.ok(Math.max(...p.members.map(m=>m.hotelShare))-Math.min(...p.members.map(m=>m.hotelShare))<=1);
});
test('budget-ready and target-wait policies remain distinct, deadline never widens budget',()=>{
 const t=fixture(1);t.profile(0);t.choose();t.grant(0,{strategy:'target',target:1});t.tick();assert.equal(t.read().batch,null);
 t.tick(3600000);assert.equal(t.read().watch.status,'expired');assert.equal(t.read().batch,null);assert.equal(t.raw().members[0].consent.cap,4500);
 t.grant(0,{strategy:'budget'});t.tick();assert.ok(t.read().batch);
});
test('organizer advance cap includes others transport and shared hotel',()=>{
 const t=fixture(2);t.profile(0);t.profile(1,{payer:'organizer'});t.choose();
 const amount=t.read().plan.cash[0].amount;assert.ok(amount>t.read().plan.members[0].transport);
 assert.throws(()=>t.grant(0,{advanceCap:amount-1}),/垫付上限不足/);t.grant(0,{advanceCap:amount});t.grant(1);t.tick();
 const item=t.read().batch.items.find(i=>i.travelerId===t.creds[1].memberId);assert.equal(item.ownerId,t.creds[0].memberId);
 assert.throws(()=>t.act(1,'order',{itemId:item.id,operation:'pay'}),/付款人/);
});
test('two paid departures survive a third member arriving late, only affected consent resets',()=>{
 const t=fixture(3);t.prepare();const originals=[];
 for(let i=0;i<2;i++){const item=t.read().batch.items.find(x=>x.travelerId===t.creds[i].memberId&&x.kind==='out');t.act(i,'order',{itemId:item.id,operation:'pay'});originals.push({...item,status:'paid'});}
 const m=t.raw().members[2],next=new Date(Date.parse(m.profile.start+'T12:00:00Z')+86400000).toISOString().slice(0,10);t.profile(2,{start:next,earliest:'08:00'});t.choose();
 assert.equal(t.read().retainedOrders.length,2);assert.ok(t.raw().members[0].consent);assert.ok(t.raw().members[1].consent);assert.equal(t.raw().members[2].consent,null);
 t.grant(2);t.tick();const batch=t.read().batch;assert.equal(batch.items.length,7);
 for(const item of originals){const kept=batch.items.find(x=>x.id===item.id);assert.ok(kept);assert.equal(kept.amount,item.amount);assert.equal(kept.status,'paid');}
 const before=batch.items.map(x=>x.id);t.tick();assert.deepEqual(t.read().batch.items.map(x=>x.id),before);
 for(let i=0;i<3;i++)for(const item of t.read().batch.items.filter(x=>x.status==='pending'&&x.ownerId===t.creds[i].memberId))t.act(i,'order',{itemId:item.id,operation:'pay'});
 assert.equal(t.read().stage,'completed');
});
test('member who did not allow shared-window changes must confirm again',()=>{
 const t=fixture(3);for(let i=0;i<3;i++)t.profile(i);t.choose();for(let i=0;i<3;i++)t.grant(i,{flexGroup:i!==0});
 const m=t.raw().members[2],next=new Date(Date.parse(m.profile.start+'T12:00:00Z')+86400000).toISOString().slice(0,10);t.profile(2,{start:next,earliest:'08:00'});t.choose();assert.equal(t.raw().members[0].consent,null);assert.ok(t.raw().members[1].consent);
});
test('paid flight conflict cannot silently replace purchase, explicit refund loss enters new budget',()=>{
 const t=fixture(1);t.prepare();const item=t.read().batch.items.find(x=>x.kind==='out');t.act(0,'order',{itemId:item.id,operation:'pay'});
 t.profile(0,{earliest:'21:30'});t.act(0,'generate');const p=t.read().candidates[0];assert.ok(p.lockedConflicts.some(x=>x.id===item.id));
 assert.throws(()=>t.act(0,'choose',{planId:p.id}),/已付款项目冲突/);
 assert.throws(()=>t.act(0,'order',{itemId:item.id,operation:'cancel'}),/确认模拟退订损失/);
 t.act(0,'order',{itemId:item.id,operation:'cancel',confirmLoss:true});t.choose();
 const fee=Math.ceil(item.amount*.2);assert.equal(t.read().plan.members[0].lossShare,fee);assert.equal(t.read().refunds[0].refundedAmount,item.amount-fee);
 const pm=t.read().plan.members[0];assert.equal(pm.total,pm.transport+pm.hotelShare+pm.reserve+fee);
});
test('paid hotel blocks silent lodging changes and remains correctly priced when quote feed is missing',()=>{
 const t=fixture(2);t.prepare();const hotel=t.read().batch.items.find(x=>x.kind==='hotel');t.act(0,'order',{itemId:hotel.id,operation:'pay'});
 t.profile(1,{prefs:'多逛一个展'});t.choose();t.grant(1);t.act(0,'scenario',{type:'missing'});
 assert.equal(t.read().batch.items.find(i=>i.id===hotel.id).amount,hotel.amount);
 t.act(0,'settings',{settingsVersion:0,destination:t.raw().destination,roomMode:'single',reserve:700,minHours:12,maxWait:120,arrivalMode:'independent',splitMode:'nights'});t.act(0,'generate');
 assert.ok(t.read().candidates.length>0);assert.ok(t.read().candidates.every(p=>p.lockedConflicts.some(i=>i.id===hotel.id)));
});
test('prior consents and other travelers proposals do not leak private caps to a third participant',()=>{
 const t=fixture(3);t.prepare();t.profile(1,{prefs:'变更'});const view=t.read(2);assert.equal(view.priorConsents,undefined);assert.equal(view.members[0].profile.budget,null);assert.equal(view.members[0].delegation,undefined);
});
test('all three sandbox examples open in their intended phase',async()=>{
 const values=new Map(),store=new DemoStore({getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},{clock:()=>Date.parse('2099-05-01T08:00:00+08:00')});
 const solo=await store.sample('solo');assert.equal(solo.room.members.length,1);assert.ok(solo.room.plan);
 const pair=await store.sample('organizer');assert.equal(pair.room.plan.preview,true);assert.equal(pair.room.members[1].joined,false);
 const group=await store.sample('partial');assert.equal(group.room.batch.items.filter(i=>i.status==='paid').length,2);assert.ok(group.room.members[2].proposal);
});
test('changing a shared agreement invalidates consents even when personal fares happen to match',()=>{
 const t=fixture(2);for(let i=0;i<2;i++)t.profile(i);t.choose();for(let i=0;i<2;i++)t.grant(i);
 t.act(0,'settings',{settingsVersion:0,destination:t.raw().destination,roomMode:'twin',reserve:700,minHours:10,maxWait:120,arrivalMode:'independent',splitMode:'nights'});t.choose();assert.ok(t.raw().members.every(m=>m.consent===null));
});
test('budget strategy ignores an irrelevant target and paid records survive service restoration',()=>{
 const t=fixture(1);t.profile(0);t.choose();t.grant(0,{target:99999});t.tick();const item=t.read().batch.items[0];t.act(0,'order',{itemId:item.id,operation:'pay'});
 const data=structuredClone(t.raw());const restored=new GroupService({clock:()=>t.now});restored.rooms[data.id]=data;
 const after=restored.read(data.id,t.creds[0].access);assert.equal(after.batch.items[0].id,item.id);assert.equal(after.batch.items[0].status,'paid');
});
