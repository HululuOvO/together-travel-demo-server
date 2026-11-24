import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import os from 'node:os';import path from 'node:path';
import {GroupService} from '../group-service.mjs';import {trialAccess} from '../trial-access.mjs';
const now=()=>Date.parse('2026-10-18T12:00:00Z');
function setup(options={}){const file=path.join(mkdtempSync(path.join(os.tmpdir(),'travel-chat-')),'rooms.json'),service=new GroupService({file,clock:now,...options});const a=service.create({name:'甲',destination:'上海',count:2,dataMode:options.liveEnabled?'live':'simulation'}),b=service.claim(a.room.members[1].inviteToken,'乙');return {service,a,b,file};}
const turn=(text,chatRevision=0,profileRevision=0)=>({text,chatRevision,profileRevision});
const action=(s,a,kind,data)=>s.action(a.roomId,a.access,{revision:s.read(a.roomId,a.access).revision,action:kind,data});
test('own conversation survives restart and is hidden from the other person including organizer',async()=>{
 const {service:s,a,b,file}=setup();const r=await s.conversation(b.roomId,b.access,turn('我从北京出发，预算2500，只坐直飞，不坐红眼。'));
 assert.equal(r.conversation.draft.requirements.origin,'北京');assert.equal(s.read(a.roomId,a.access).members[1].conversation,undefined);assert.equal(s.read(a.roomId,a.access).members[1].confirmed,false);
 const restored=new GroupService({file,clock:now});assert.equal(restored.read(b.roomId,b.access).members[1].conversation.turns.length,2);assert.equal(restored.read(b.roomId,b.access).members[0].conversation,undefined);
 await assert.rejects(()=>restored.conversation(b.roomId,b.access,turn('预算改为3000')),e=>e.status===409);
});
test('late AI response preserves another member write but rejects changed own conditions',async()=>{
 let release;const model=()=>new Promise(resolve=>release=()=>resolve({output:{requirements:{origin:'成都',budget:2500}},receipt:{provider:'fixture'}}));
 const {service:s,a,b}=setup({liveEnabled:true,model});const pending=s.conversation(a.roomId,a.access,turn('我从成都出发，预算2500'));
 const bm=s.read(b.roomId,b.access).members[1];action(s,b,'profile',{name:'乙',profileRevision:0,profile:{...bm.profile,origin:'北京',destinations:['上海']}});release();await pending;
 assert.equal(s.read(a.roomId,a.access).members[1].confirmed,true);
 const next=s.conversation(a.roomId,a.access,turn('改为3000',1));const am=s.read(a.roomId,a.access).members[0];action(s,a,'profile',{name:'甲',profileRevision:0,profile:{...am.profile,origin:'成都',destinations:['上海']}});release();await assert.rejects(()=>next,e=>e.status===409);
 assert.equal(s.read(a.roomId,a.access).members[0].conversation.revision,1);
});
test('confirmed must / avoid conflict blocks a common plan until the people resolve it',()=>{
 const {service:s,a,b}=setup();for(const [person,profile] of [[a,{musts:['迪士尼'],likes:['上博']}],[b,{avoids:['迪士尼']}]]){const m=s.read(person.roomId,person.access).members.find(m=>m.id===person.memberId);action(s,person,'profile',{name:m.name,profileRevision:0,profile:{...m.profile,destinations:['上海'],...profile}});}
 assert.match(s.read(a.roomId,a.access).readyErrors.join(','),/迪士尼.*分歧/);action(s,a,'generate',{});assert.equal(s.read(a.roomId,a.access).candidates.length,0);assert.match(s.read(a.roomId,a.access).planErrors.join(','),/分歧/);
 const m=s.read(b.roomId,b.access).members[1];action(s,b,'profile',{name:m.name,profileRevision:1,profile:{...m.profile,avoids:[],budget:3400}});assert.equal(s.read(a.roomId,a.access).readyErrors.length,0);
});
test('durable model allowance cannot be reset by restarting the service',()=>{
 const {service:s,file}=setup();for(let i=0;i<60;i++)s.reserveModelCall('member');assert.throws(()=>s.reserveModelCall('member'),e=>e.status===429);
 const restored=new GroupService({file,clock:now});assert.throws(()=>restored.reserveModelCall('member'),e=>e.status===429);restored.reserveModelCall('another');
});
test('trial link grants a scoped expiring cookie, not the underlying key',()=>{
 let time=now();const gate=trialAccess({key:'private-test-entry',basePath:'/together',clock:()=>time}),req={headers:{},socket:{remoteAddress:'127.0.0.1'}};
 assert.equal(gate.granted(req),false);assert.throws(()=>gate.open(req,'wrong'),e=>e.status===403);const cookie=gate.open(req,'private-test-entry');assert.ok(cookie.includes('Path=/together/; HttpOnly; Secure; SameSite=Lax'));assert.ok(!cookie.includes('private-test-entry'));
 req.headers.cookie=cookie.split(';')[0];assert.equal(gate.granted(req),true);time+=8*86400000;assert.equal(gate.granted(req),false);
});
