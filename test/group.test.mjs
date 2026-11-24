import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GroupService} from '../group-service.mjs';
import {CHECK_MS,ORDER_MS} from '../group-engine.mjs';

function setup(n=2,file){
 let now=Date.parse('2099-05-01T08:00:00+08:00');
 const service=new GroupService({file,clock:()=>now});const credentials=[service.create({name:'甲',friend:'乙'})],rid=credentials[0].roomId;
 const read=(i=0)=>service.read(rid,credentials[i].access);
 const action=(i,name,data={})=>service.action(rid,credentials[i].access,{revision:read(i).revision,action:name,data});
 for(let i=2;i<n;i++)action(0,'invite',{name:'同行'+i});
 for(const m of read().members.filter(m=>!m.joined))credentials.push(service.claim(m.inviteToken,m.name));
 for(let i=0;i<n;i++){const m=read(i).members.find(m=>m.id===credentials[i].memberId);action(i,'profile',{name:m.name,profile:m.profile,profileRevision:0});}
 const select=()=>{action(0,'generate');const p=read().candidates.find(p=>p.variant==='meet')||read().candidates[0];assert.ok(p,'共同方案应存在');action(0,'choose',{planId:p.id});return p;};
 const grant=(i,extra={})=>{const r=read(i),m=r.members.find(m=>m.id===r.viewerId),pm=r.plan.members.find(m=>m.id===r.viewerId);return action(i,'consent',{accepted:true,planVersion:r.plan.version,cap:m.profile.budget||3400,target:pm.total-200,action:'prepare',maxShift:30,hotelSwap:false,deadline:now+3600000,...extra});};
 const advance=(ms=CHECK_MS)=>{now+=ms;service.check();};
 return {service,rid,credentials,read,action,select,grant,advance,get now(){return now;}};
}
test('independent, single-use invites; owner cannot recover member credential or write their approval',()=>{
 const s=new GroupService();const owner=s.create({name:'甲'});const token=owner.room.members[1].inviteToken;
 const guest=s.claim(token,'乙');assert.throws(()=>s.claim(token,'冒领'),/已经领取/);
 const r=s.read(owner.roomId,owner.access);assert.equal(r.members[1].inviteToken,undefined);assert.equal(r.members[1].accessHash,undefined);assert.equal(JSON.stringify(r).includes(guest.access),false);
 assert.throws(()=>s.read(owner.roomId,'wrong'),/参与链接/);
 const before=s.read(owner.roomId,guest.access).members[1].profile;
 s.action(owner.roomId,owner.access,{revision:r.revision,action:'profile',data:{memberId:guest.memberId,name:'甲',profile:{...r.members[0].profile,origin:'广州'},profileRevision:0}});
 assert.deepEqual(s.read(owner.roomId,guest.access).members[1].profile,before);
});
test('six independent participants complete private grants and all 13 mock order handoffs',()=>{
 const t=setup(6);const p=t.select();assert.equal(p.members.length,6);assert.equal(p.rooms,3);
 for(let i=0;i<5;i++)t.grant(i);assert.equal(t.read().watch,null);t.grant(5);
 t.advance();t.advance();t.advance();let r=t.read();assert.equal(r.batch.items.length,13);assert.equal(r.stage,'orders');
 const sharedTotal=r.batch.items.reduce((n,i)=>n+i.amount,0);assert.equal(r.batch.plan.total-sharedTotal,6*r.reserve);
 const ids=r.batch.items.map(i=>i.id);t.advance();assert.deepEqual(t.read().batch.items.map(i=>i.id),ids);
 const other=r.batch.items.find(i=>i.ownerId===t.credentials[1].memberId);
 assert.throws(()=>t.action(0,'order',{itemId:other.id,operation:'pay'}),/付款人/);
 for(let i=0;i<6;i++)for(const item of t.read(i).batch.items.filter(item=>item.ownerId===t.credentials[i].memberId))t.action(i,'order',{itemId:item.id,operation:'pay'});
 assert.equal(t.read().stage,'completed');assert.ok(t.read().batch.items.every(i=>i.status==='paid'));
});
test('one private budget violation blocks the whole group even when aggregate money is ample',()=>{
 const t=setup(3);let r=t.read(2),m=r.members[2];t.action(2,'profile',{name:m.name,profile:{...m.profile,budget:1000},profileRevision:m.profileRevision});t.select();
 t.grant(0,{target:3400});t.grant(1,{target:3400});t.grant(2,{cap:1000,target:1000});for(let i=0;i<10;i++)t.advance();
 r=t.read();assert.equal(r.batch,null);assert.equal(r.watch.status,'watching');assert.equal(r.members[2].profile.budget,null);assert.equal(r.members[2].consent.cap,undefined);
 assert.equal(typeof r.watch.quote.members[2].over,'boolean');assert.equal(t.read(2).members[2].consent.cap,1000);
});
test('reminder-only consent does not authorize preparing orders; own update can enable it',()=>{
 const t=setup();t.select();t.grant(0);t.grant(1,{action:'notify'});for(let i=0;i<4;i++)t.advance();
 assert.equal(t.read().watch.status,'ready');assert.equal(t.read().batch,null);
 t.grant(1,{action:'prepare'});for(let i=0;i<3;i++)t.advance();assert.ok(t.read().batch);
});
test('one member changes availability; repair preserves valid return legs and rechecks every consent',()=>{
 const t=setup(3);t.select();t.grant(0);t.grant(1);t.grant(2);const old=t.read().plan;
 const m=t.read(1).members[1];t.action(1,'profile',{name:m.name,profile:{...m.profile,earliest:'21:30'},profileRevision:m.profileRevision});
 assert.equal(t.read().watch.status,'needs-decision');assert.ok(t.read().members.every(m=>!m.consent));
 t.action(0,'generate');const repaired=t.read().candidates.find(p=>p.variant==='meet');assert.ok(repaired);
 assert.equal(repaired.members[0].back.id,old.members[0].back.id);assert.ok(repaired.members[1].out.startAt>old.members[1].out.startAt);assert.equal(repaired.nights,1);
 t.action(0,'choose',{planId:repaired.id});assert.ok(t.read().plan.version>old.version);assert.ok(t.read().plan.changes.some(c=>c.outChanged));
 assert.throws(()=>t.grant(1,{planVersion:old.version}),/版本已变化/);
});
test('in-scope timetable change keeps grants; out-of-scope change stops and excludes obsolete departure',()=>{
 const t=setup();t.select();t.grant(0,{target:1000});t.grant(1,{target:1000});t.action(0,'scenario',{type:'shift-small'});
 assert.equal(t.read().watch.status,'watching');assert.ok(t.read().members.every(m=>m.consent));
 const changedStart=t.read().watch.quote.members[0].out.startAt;t.action(0,'scenario',{type:'shift-large'});
 assert.equal(t.read().watch.status,'needs-decision');assert.equal(t.read().batch,null);
 t.action(0,'generate');assert.ok(t.read().candidates.length);assert.ok(t.read().candidates.every(p=>p.members[0].out.startAt>changedStart));
});
test('real timer checks while no clients poll; persistence survives a service restart',async()=>{
 const file=path.join(mkdtempSync(path.join(os.tmpdir(),'together-v4-')),'rooms.json');const t=setup(2,file);t.select();t.grant(0);t.grant(1);
 const restored=new GroupService({file,clock:()=>t.now+CHECK_MS+1});restored.start();
 await new Promise(resolve=>setTimeout(resolve,1200));restored.stop();
 const data=JSON.parse(readFileSync(file,'utf8'));assert.equal(data[t.rid].watch.checks,1);
 assert.ok(data[t.rid].watch.lastSuccessAt);assert.equal(data[t.rid].members[0].accessHash.includes(t.credentials[0].access),false);
 assert.equal(restored.read(t.rid,t.credentials[1].access).watch.checks,1);
});
test('pause/resume, withdrawal, and earliest deadline prevent later execution',()=>{
 const t=setup();t.select();t.grant(0);t.grant(1);t.action(1,'pause');t.advance();assert.equal(t.read().watch.checks,0);
 assert.throws(()=>t.action(0,'resume'),/暂停的成员/);t.action(1,'resume');t.advance();assert.equal(t.read().watch.checks,1);
 t.action(1,'withdraw');t.advance(10*CHECK_MS);assert.equal(t.read().batch,null);assert.equal(t.read().watch.status,'stopped');
 const u=setup();u.select();u.grant(0,{deadline:u.now+CHECK_MS});u.grant(1);u.advance();assert.equal(u.read().watch.status,'expired');assert.equal(u.read().batch,null);
});
test('missing hotel and failed checks do not produce false budget success; recovery continues',()=>{
 const t=setup();t.select();t.grant(0,{target:3400});t.grant(1,{target:3400});t.action(0,'scenario',{type:'failure'});
 assert.equal(t.read().watch.lastSuccessAt,null);assert.equal(t.read().batch,null);
 t.action(0,'scenario',{type:'missing'});assert.equal(t.read().watch.quote.total,null);assert.equal(t.read().batch,null);
 t.action(0,'scenario',{type:'restore'});assert.ok(t.read().batch);
});
test('mandatory wish requires all votes and fulfillment before orders',()=>{
 const t=setup();t.action(0,'idea-add',{title:'看展'});const id=t.read().ideas[0].id;t.action(0,'idea-vote',{ideaId:id,vote:'must'});
 t.action(0,'generate');assert.ok(t.read().candidates.every(p=>p.preview));t.action(0,'choose',{planId:t.read().candidates[0].id});assert.throws(()=>t.grant(0),/未确认/);
 t.action(1,'idea-vote',{ideaId:id,vote:'avoid'});t.action(0,'generate');assert.equal(t.read().candidates.length,0);
 t.action(1,'idea-vote',{ideaId:id,vote:'like'});t.select();t.grant(0);t.grant(1);for(let i=0;i<4;i++)t.advance();assert.equal(t.read().watch.status,'waiting-activity');
 t.action(0,'idea-ready',{ideaId:id,ready:true});t.advance();assert.ok(t.read().batch);
});
test('partial failure and expiry preserve other items, block payment, and retry only affected order',()=>{
 const t=setup();t.select();t.grant(0);t.grant(1);t.action(0,'scenario',{type:'hotel-fail'});for(let i=0;i<3;i++)t.advance();
 let r=t.read(),hotel=r.batch.items.find(i=>i.kind==='hotel'),flight=r.batch.items.find(i=>i.ownerId===r.ownerId&&i.kind==='out');assert.equal(hotel.status,'failed');
 assert.throws(()=>t.action(0,'order',{itemId:flight.id,operation:'pay'}),/补齐/);
 t.action(0,'order',{itemId:hotel.id,operation:'retry'});assert.equal(t.read().batch.items.find(i=>i.id===hotel.id).attempts,2);
 t.action(0,'order',{itemId:hotel.id,operation:'cancel'});assert.equal(t.read().stage,'needs-decision');
 t.action(0,'order',{itemId:hotel.id,operation:'retry'});assert.equal(t.read().stage,'orders');
 t.action(0,'order',{itemId:flight.id,operation:'pay'});t.advance(ORDER_MS+1);
 r=t.read();assert.equal(r.batch.items.find(i=>i.id===flight.id).status,'paid');assert.ok(r.batch.items.some(i=>i.status==='expired'));
});
test('changing a partly paid trip carries valid paid items instead of requiring blanket cancellation',()=>{
 const t=setup();t.select();t.grant(0);t.grant(1);for(let i=0;i<3;i++)t.advance();
 const first=t.read().batch.items[0];t.action(0,'order',{itemId:first.id,operation:'pay'});
 const m=t.read(1).members[1];t.action(1,'profile',{name:m.name,profile:{...m.profile,earliest:'20:30'},profileRevision:m.profileRevision});
 assert.equal(t.read().batch.items[0].status,'paid');assert.equal(t.read().batch.needsReview,true);
 t.action(0,'generate');const candidate=t.read().candidates.find(p=>!p.lockedConflicts.length);assert.ok(candidate);t.action(0,'choose',{planId:candidate.id});
 assert.equal(t.read().retainedOrders[0].id,first.id);assert.equal(t.read().retainedOrders[0].amount,first.amount);assert.equal(t.read().batch,null);
 assert.equal(t.read().batches.length,1);assert.equal(t.read().batches[0].items[0].status,'paid');
});
test('stale writes, stale own draft, removed credentials and unauthorized group edits are rejected',()=>{
 const t=setup();const r=t.read();t.action(0,'invite',{name:'丙'});
 assert.throws(()=>t.service.action(t.rid,t.credentials[1].access,{revision:r.revision,action:'generate'}),/刚有更新/);
 const m=t.read(1).members[1];assert.throws(()=>t.action(1,'profile',{name:m.name,profile:m.profile,profileRevision:0}),/另一个页面/);
 assert.throws(()=>t.action(1,'settings',{destination:'杭州'}),/发起人/);
 t.action(0,'remove-member',{memberId:t.credentials[1].memberId});assert.throws(()=>t.read(1),/参与链接/);
});
test('updating consent preserves checked quotes and cannot override another member pause',()=>{
 const t=setup();t.select();t.grant(0,{target:1000});t.grant(1,{target:1000});t.action(0,'scenario',{type:'shift-small'});
 const before=t.read().watch;t.action(1,'pause');t.grant(0,{target:1200});
 const after=t.read().watch;assert.equal(after.status,'paused');assert.equal(after.checks,before.checks);assert.equal(after.quote.members[0].out.startAt,before.quote.members[0].out.startAt);
 t.action(1,'resume');t.action(0,'scenario',{type:'shift-large'});assert.throws(()=>t.grant(0),/有效方案/);
});
