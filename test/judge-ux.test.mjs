import test from 'node:test';import assert from 'node:assert/strict';
import {placeWishes,wishList,sleepsIn} from '../public/workspace-model.mjs';
import {renderChangeComparison} from '../public/change-comparison.mjs';
import {DemoStore} from '../pages/demo-store.mjs';
import {interpretIntake} from '../intake-service.mjs';
const clock=()=>Date.parse('2099-10-10T10:00:00+08:00');
const memory=()=>{const v=new Map();return {getItem:k=>v.get(k)||null,setItem:(k,x)=>v.set(k,x)};};
test('musts and likes land in a slot of the shared window, or stay marked as pending',()=>{
 const room={ideas:[],members:[{name:'甲',confirmed:true,profile:{musts:['灵隐寺'],likes:['西湖'],prefs:'别太早起',avoids:[]}}]};
 const plan={meetAt:Date.parse('2099-10-23T20:00:00+08:00'),leaveAt:Date.parse('2099-10-25T17:00:00+08:00')};
 const r=placeWishes(room,plan);
 assert.equal(r.late,true);assert.deepEqual(r.items.map(i=>[i.title,i.kind]),[['灵隐寺','must'],['西湖','like']]);assert.ok(r.items.every(i=>/^周[日一二三四五六](上午|下午)$/.test(i.slot)));
 const tight=placeWishes(room,{meetAt:plan.meetAt,leaveAt:plan.meetAt+3600000});assert.ok(tight.items.every(i=>i.slot===null));
 assert.equal(sleepsIn({members:[{confirmed:true,profile:{prefs:'慢慢逛'}}]}),false);
 room.members[0].profile.avoids=['西湖'];assert.deepEqual(wishList(room).map(w=>w.title),['灵隐寺']);
});
test('a paid conflict is settled inline by its payer: loss is recorded and the plan is proposed in one step',async()=>{
 const store=new DemoStore(memory(),{clock}),host=await store.sample('partial'),core=store.core();
 const read=()=>core.read(host.roomId,host.access),act=(action,data)=>core.action(host.roomId,host.access,{revision:core.rooms[host.roomId].revision,action,data});
 const me=read().members.find(m=>m.id===host.memberId);
 act('profile',{name:me.name,profileRevision:me.profileRevision,profile:{...me.profile,start:new Date(Date.parse(me.profile.start+'T12:00:00Z')+86400000).toISOString().slice(0,10),earliest:'12:00'}});
 act('generate');
 const candidate=read().candidates.find(c=>c.lockedConflicts?.length);assert.ok(candidate,'a candidate conflicts with the paid outbound');
 assert.throws(()=>act('choose',{planId:candidate.id}),/冲突/);
 act('choose',{planId:candidate.id,confirmLoss:true});
 const room=read();assert.equal(room.plan.id,candidate.id);assert.ok(room.plan.members.some(m=>m.lossShare>0));
 assert.ok(renderChangeComparison(room).includes('comparison-track'));
});
test('a successful model answer does not append the rule-based "ready" boilerplate; missing fields still prompt',async()=>{
 const model=async()=>({output:{answer:'好的。',requirements:{origin:'上海',start:'2099-12-05',end:'2099-12-07',budget:2500,directOnly:true,noRedEye:true},setup:{destination:'杭州'}},receipt:{}});
 const done=await interpretIntake({turns:[{role:'user',text:'x'}],personal:true},{model,now:Date.parse('2099-01-01T00:00:00+08:00')});
 assert.equal(done.answer,'好的。');
 const partial=await interpretIntake({turns:[{role:'user',text:'x'}],personal:true},{model:async()=>({output:{answer:'好的。'},receipt:{}}),now:Date.parse('2099-01-01T00:00:00+08:00')});
 assert.ok(partial.answer.split('\n').length>1);
});
test('preset cases accept only Hangzhou',async()=>{
 const store=new DemoStore(memory(),{clock}),host=await store.sample('partial'),core=store.core();
 for(const m of core.rooms[host.roomId].members)assert.deepEqual(m.profile.destinations,['杭州']);
});
