import test from 'node:test';
import assert from 'node:assert/strict';
import {renderChangeComparison} from '../public/change-comparison.mjs';
import {GroupService} from '../group-service.mjs';

function setup(){
 const service=new GroupService({clock:()=>Date.parse('2099-05-01T08:00:00+08:00')});
 const a=service.create({name:'甲',friend:'乙'}),b=service.claim(a.room.members[1].inviteToken,'乙');
 const read=person=>service.read(person.roomId,person.access);
 const act=(person,action,data={})=>service.action(person.roomId,person.access,{revision:read(person).revision,action,data});
 for(const person of [a,b]){const m=read(person).members.find(m=>m.id===person.memberId);act(person,'profile',{name:m.name,profileRevision:0,profile:{...m.profile,budget:8765,brief:'PRIVATE-ORIGINAL-WORDS'}});}
 const choose=()=>{act(a,'generate');act(a,'choose',{planId:read(a).candidates.find(p=>p.variant==='meet').id});};
 choose();
 const m=read(b).members.find(m=>m.id===b.memberId);act(b,'profile',{name:m.name,profileRevision:m.profileRevision,profile:{...m.profile,earliest:'21:30'}});choose();
 return {service,a,b,read,act};
}

test('comparison uses projected snapshots without exposing private budgets, original words or grants',()=>{
 const t=setup(),room=t.read(t.a),snapshot=structuredClone(room),html=renderChangeComparison(room);
 assert.equal(room.members[1].profile.budget,null);
 assert.match(html,/改期后，谁的安排变了/);
 assert.match(html,/变更前 v1 → 当前 v2/);
 assert.match(html,/2099-/);
 assert.match(html,/需要重新确认/);
 assert.doesNotMatch(html,/8765|8,765|PRIVATE-ORIGINAL-WORDS/);
 assert.deepEqual(room,snapshot,'rendering must not change room or confirmation state');
});

test('equal cost and a kept marker cannot confer consent to a different plan version',()=>{
 const t=setup(),room=t.read(t.a),id=room.plan.members[0].id;
 room.previousPlan.members[0].total=room.plan.members[0].total;
 room.plan.confirmations.find(c=>c.id===id).kept=true;
 room.members.find(m=>m.id===id).consent={planVersion:room.plan.version-1,cap:999999};
 let html=renderChangeComparison(room);
 assert.match(html,/估算不变/);
 assert.doesNotMatch(html,/已保留同意/);
 assert.match(html,/费用相同也不代表已经同意/);
 room.members.find(m=>m.id===id).consent.planVersion=room.plan.version;
 html=renderChangeComparison(room);assert.match(html,/已保留同意/);
 room.members.find(m=>m.id===id).consent.deadline=Date.now()-1000;
 assert.doesNotMatch(renderChangeComparison(room),/已保留同意/);
 assert.match(renderChangeComparison(room),/原同意已不适用/);
 delete room.members.find(m=>m.id===id).consent.deadline;
 room.conditionVersion++;assert.doesNotMatch(renderChangeComparison(room),/已保留同意/);
});

test('missing live price stays unknown and estimated changes are never represented as paid savings',()=>{
 const t=setup(),room=t.read(t.a);
 for(const plan of [room.previousPlan,room.plan]){plan.mode='live';plan.completePrice=false;plan.total=null;plan.estimateTotal=null;for(const m of plan.members){m.total=null;m.estimateTotal=null;}}
 let html=renderChangeComparison(room);
 assert.match(html,/参考估算 待核价/);assert.match(html,/费用尚不完整，差额待核价/);
 assert.doesNotMatch(html,/NaN|undefined|Infinity|节省实付|参考估算 ¥0/);
 room.previousPlan.members[0].estimateTotal=2000;room.plan.members[0].estimateTotal=1800;
 html=renderChangeComparison(room);assert.match(html,/参考估算减少 ¥200/);
});

test('retained paid items keep original IDs and fixed amounts after moving into the next batch',()=>{
 const t=setup(),room=t.read(t.a);
 const paid={id:'OLD-PAID-UNIQUE',label:'甲 · 去程',ownerId:t.a.memberId,status:'paid',amount:731};
 room.retainedOrders=[paid,{...paid,id:'CANCELLED',status:'cancelled'}];
 room.batch={items:[{...paid,retained:true},{...paid,id:'NEW-PAID',retained:false}]};
 const html=renderChangeComparison(room);
 assert.equal(html.match(/OLD-PAID-UNIQUE/g)?.length,1);assert.match(html,/¥731/);
 assert.match(html,/原金额固定 · 已模拟付款/);assert.doesNotMatch(html,/CANCELLED|NEW-PAID/);
 room.retainedOrders=[];assert.match(renderChangeComparison(room),/OLD-PAID-UNIQUE/);
});

test('external names and malformed or absent data cannot inject markup or fabricate a comparison',()=>{
 assert.equal(renderChangeComparison({plan:{}}),'');
 assert.equal(renderChangeComparison({plan:{id:'same',version:1},previousPlan:{id:'same',version:1}}),'');
 const t=setup(),room=t.read(t.a),payload='<img src=x onerror="alert(1)">';
 room.plan.members[0].name=payload;room.plan.members[0].out.from=payload;room.plan.hotel.name=payload;
 room.plan.confirmations[0].reason=payload;room.plan.members[0].out.startAt='invalid';
 room.retainedOrders=[{id:payload,label:payload,status:'paid',amount:null}];
 const html=renderChangeComparison(room);
 assert.doesNotMatch(html,/<img|onerror="/);assert.match(html,/&lt;img/);assert.match(html,/时间待核对/);
 delete room.previousPlan.members[0].back;assert.doesNotThrow(()=>renderChangeComparison(room));
});
