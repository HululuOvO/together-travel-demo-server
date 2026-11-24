import test from 'node:test';
import assert from 'node:assert/strict';
import {DemoStore} from '../pages/demo-store.mjs';
const memory=()=>{const data=new Map();return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};};
test('Pages sample uses the shared rules, persists, switches personas and keeps private budgets scoped',async()=>{
 const storage=memory(),store=new DemoStore(storage);const host=await store.sample();
 assert.equal(host.room.plan.version,1);assert.equal(host.room.members.length,2);assert.equal(host.room.watch,null);
 const guestId=host.room.members.find(m=>m.id!==host.memberId).id;
 const guest=await new DemoStore(storage).persona(host.roomId,guestId);
 assert.equal(guest.room.viewerId,guestId);assert.equal(guest.room.members.find(m=>m.id===host.memberId).profile.budget,null);
 assert.equal(guest.room.members.find(m=>m.id===guestId).profile.budget,3400);
 assert.equal((await new DemoStore(memory()).sample()).room.id===host.roomId,false);
});
test('Pages can create a blank room and claim its example invitation in the same browser',async()=>{
 const store=new DemoStore(memory());const host=await store.request('/api/v4/trips',{method:'POST',data:{name:'A',friend:'B'}});
 const other=host.room.members.find(m=>!m.joined);const guest=await store.persona(host.roomId,other.id);
 assert.equal(guest.room.members.find(m=>m.id===other.id).joined,true);
 assert.equal(guest.room.members.some(m=>m.confirmed),false);
});
test('Pages keeps versioned consent, simulated monitoring and payer protection through reloads',async()=>{
 let now=Date.parse('2099-10-10T10:00:00+08:00');const storage=memory(),store=new DemoStore(storage,{clock:()=>now}),host=await store.sample();
 const guest=await store.persona(host.roomId,host.room.members.find(m=>m.id!==host.memberId).id);
 const read=a=>store.request('/api/v4/trips/'+a.roomId,{credential:a.access});
 const act=async(a,action,data)=>{const room=await read(a);return store.request('/api/v4/trips/'+a.roomId+'/actions',{method:'POST',credential:a.access,data:{revision:room.revision,action,data}});};
 for(const a of [host,guest])await act(a,'consent',{planVersion:1,accepted:true,cap:3400,target:3400,action:'prepare',maxShift:30,hotelSwap:false,deadline:now+3600000});
 now+=16000;const ready=await read(host);assert.equal(ready.batch.items.length,5);
 const item=ready.batch.items.find(i=>i.ownerId===guest.memberId);
 await assert.rejects(()=>act(host,'order',{itemId:item.id,operation:'pay'}),e=>e.status===403);
 const reloaded=await new DemoStore(storage,{clock:()=>now}).persona(host.roomId,guest.memberId);assert.equal(reloaded.room.batch.id,ready.batch.id);
 for(const a of [host,guest]){for(const i of ready.batch.items.filter(i=>i.ownerId===a.memberId))await act(a,'order',{itemId:i.id,operation:'pay'});}
 assert.equal((await read(host)).stage,'completed');
});

test('judge changed scenario uses a real second plan and keeps original paid IDs and amounts',async()=>{
 const store=new DemoStore(memory()),{room}=await store.sample('changed');
 assert.equal(room.plan.version,2);assert.equal(room.previousPlan.version,1);
 assert.equal(room.retainedOrders.length,2);assert.equal(room.batch,null);
 for(const paid of room.retainedOrders){const old=room.batches.flatMap(b=>b.items).find(i=>i.id===paid.id);assert.equal(old.amount,paid.amount);assert.equal(paid.status,'paid');}
 assert.equal(room.plan.changes.filter(c=>c.outChanged).length,1);
 assert.equal(room.plan.changes.filter(c=>c.backChanged).length,0);
 assert.ok(room.plan.confirmations.some(c=>!c.kept));
});
test('judge missing-price scenario persists, stays incomplete and gives independent manual tasks',async()=>{
 let now=Date.parse('2099-10-10T10:00:00+08:00');const data=memory(),store=new DemoStore(data,{clock:()=>now}),host=await store.sample('pricing');
 assert.equal(host.room.watch.status,'waiting-data');assert.equal(host.room.watch.quote.total,null);assert.equal(host.room.batch,null);
 const identities=host.room.handoff.items.map(i=>i.identity);now+=16000;
 const loaded=await new DemoStore(data,{clock:()=>now}).persona(host.roomId,host.memberId);
 assert.deepEqual(loaded.room.handoff.items.map(i=>i.identity),identities);
 assert.equal(loaded.room.handoff.items.filter(i=>i.canEdit).length,3);
 assert.equal(loaded.room.handoff.items.length,5);
});
