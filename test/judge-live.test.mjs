import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,readFileSync} from 'node:fs';import os from 'node:os';import path from 'node:path';
import {JudgeLive,JUDGE_LIMITS} from '../judge-live.mjs';
import {DemoStore} from '../pages/demo-store.mjs';
const now=Date.parse('2099-05-01T08:00:00+08:00');
const model=async(system,user)=>({output:{answer:'已整理。',requirements:{start:'2099-05-02',earliest:'12:00',musts:['灵隐寺'],prefs:'别太早起'}},receipt:{provider:'阿里云百炼',model:'qwen-test',requestId:'secret-id',at:'x',usage:{total_tokens:9}}});
const turns=text=>[{role:'user',text}];
test('judge channel returns bailian result with model name only, no request id or usage',async()=>{
 const judge=new JudgeLive({enabled:()=>true,clock:()=>now,model});
 const r=await judge.interpret({turns:turns('周六中午才能走，想去灵隐寺'),draft:{setup:{destination:'杭州'},requirements:{origin:'上海'}}},'1.1.1.1');
 assert.equal(r.source,'bailian');assert.equal(r.receipt.model,'qwen-test');assert.equal(r.receipt.requestId,undefined);assert.equal(r.receipt.usage,undefined);
 assert.equal(r.draft.requirements.earliest,'12:00');assert.deepEqual(r.draft.requirements.musts,['灵隐寺']);
});
test('judge channel is closed when live providers or key are missing',async()=>{
 const judge=new JudgeLive({enabled:()=>false,clock:()=>now,model});
 await assert.rejects(judge.interpret({turns:turns('你好')},'a'),e=>e.status===503);
 assert.equal(await judge.enabled(),false);
});
test('judge channel limits per IP hour, per IP day and whole site, and persists the day total',async()=>{
 let t=now;const file=path.join(mkdtempSync(path.join(os.tmpdir(),'judge-')),'u.json');
 const make=limits=>new JudgeLive({enabled:()=>true,clock:()=>t,model,file,limits});
 let judge=make({ipHour:2,ipDay:3,siteDay:4});
 await judge.interpret({turns:turns('一')},'a');await judge.interpret({turns:turns('二')},'a');
 await assert.rejects(judge.interpret({turns:turns('三')},'a'),e=>e.status===429&&/本小时/.test(e.message));
 t+=3600000;await judge.interpret({turns:turns('四')},'a');
 await assert.rejects(judge.interpret({turns:turns('五')},'a'),e=>e.status===429&&/今日个人/.test(e.message));
 await judge.interpret({turns:turns('六')},'b');
 await assert.rejects(judge.interpret({turns:turns('七')},'c'),e=>e.status===429&&/全站/.test(e.message));
 judge=make({ipHour:2,ipDay:3,siteDay:4});
 await assert.rejects(judge.interpret({turns:turns('重启后')},'d'),e=>e.status===429&&/全站/.test(e.message));
 t+=86400000;await judge.interpret({turns:turns('次日')},'a');
 assert.equal(JSON.parse(readFileSync(file,'utf8')).total,1);
});
test('judge channel limits concurrency, input size and surfaces model failure as 502',async()=>{
 let release;const slow=new Promise(r=>release=r);
 const judge=new JudgeLive({enabled:()=>true,clock:()=>now,limits:{concurrent:1},model:async(...a)=>{await slow;return model(...a)}});
 const first=judge.interpret({turns:turns('一')},'a');
 await assert.rejects(judge.interpret({turns:turns('二')},'a'),e=>e.status===429);
 await assert.rejects(judge.interpret({turns:turns('三')},'b'),e=>e.status===429&&/同时/.test(e.message));
 release();await first;
 await assert.rejects(judge.interpret({turns:turns('长'.repeat(JUDGE_LIMITS.chars+1))},'z'),e=>e.status===400);
 await assert.rejects(judge.interpret({turns:[{role:'assistant',text:'x'}]},'z'),e=>e.status===400);
 const broken=new JudgeLive({enabled:()=>true,clock:()=>now,model:async()=>{throw Error('Arrearage account secret')}});
 await assert.rejects(broken.interpret({turns:turns('你好')},'a'),e=>e.status===502&&e.message==='百炼暂未响应');
});
test('rehearsal conversation uses the model result and changes the draft; failure falls back to rules and says so',async()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const seen=[];
 const store=new DemoStore(storage,{clock:()=>Date.parse('2099-10-10T10:00:00+08:00'),interpret:async p=>{seen.push(p);return {draft:{setup:{destination:'杭州'},requirements:{origin:'上海',start:'2099-10-24',earliest:'12:00',musts:['灵隐寺']}},pending:'ready',answer:'已整理。',source:'bailian',receipt:{provider:'阿里云百炼',model:'qwen-test',at:'x'}}}});
 const host=await store.sample('partial');
 const sent=await store.request(`/api/v4/trips/${host.roomId}/conversation`,{method:'POST',credential:host.access,data:{text:'我周六中午才能走，想去灵隐寺',chatRevision:0,profileRevision:host.room.members[0].profileRevision||0}});
 assert.equal(seen[0].personal,true);assert.equal(sent.conversation.source,'bailian');assert.equal(sent.conversation.receipt.model,'qwen-test');assert.equal(sent.conversation.draft.requirements.earliest,'12:00');
 const down=new DemoStore(storage,{clock:()=>Date.parse('2099-10-10T10:00:00+08:00'),interpret:async()=>{throw Error('今日全站体验额度已用完')}});
 const fell=await down.request(`/api/v4/trips/${host.roomId}/conversation`,{method:'POST',credential:host.access,data:{text:'预算3000',chatRevision:sent.conversation.revision,profileRevision:host.room.members[0].profileRevision||0}});
 assert.equal(fell.conversation.source,'rules');assert.equal(fell.conversation.fallback,'今日全站体验额度已用完');assert.match(fell.conversation.turns.at(-1).text,/改用规则整理/);assert.equal(fell.conversation.draft.requirements.budget,3000);
});
test('without a judge channel (Pages) the rehearsal stays rule-based and never calls out',async()=>{
 const values=new Map(),store=new DemoStore({getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)});
 assert.equal(store.interpret,null);const host=await store.sample('partial');
 const r=await store.request(`/api/v4/trips/${host.roomId}/conversation`,{method:'POST',credential:host.access,data:{text:'预算3000',chatRevision:0,profileRevision:host.room.members[0].profileRevision||0}});
 assert.equal(r.conversation.source,'rules');assert.equal(r.conversation.fallback,undefined);
});
test('production live entry (PUBLIC_ORIGIN + ENABLE_LIVE_PROVIDERS=1) disables judge/rehearsal routes, enforces live-only rooms, and preserves secure cookie & invite flow',async()=>{
 const origin='https://'+['my-mac','tailnet','ts','net'].join('.');
 process.env.BASE_PATH='';process.env.PUBLIC_ORIGIN=origin;process.env.TRIAL_ACCESS_KEY='prod-entry-key';process.env.ENABLE_LIVE_PROVIDERS='1';process.env.DASHSCOPE_API_KEY='fake';process.env.BAILIAN_MODEL='qwen-fake';process.env.GROUP_DATA_FILE=path.join(mkdtempSync(path.join(os.tmpdir(),'prod-srv-')),'rooms.json');
 const {server}=await import('../server.mjs');await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 const hostHeader=new URL(origin).host;
 const post=(route,data,headers={})=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',Host:hostHeader,Origin:origin,'X-Forwarded-For':'9.9.9.9',...headers},body:JSON.stringify(data)});
 const get=(route,headers={})=>fetch(base+route,{headers:{Host:hostHeader,...headers}});
 try{
  const cfg=await(await get('/api/v4/config')).json();
  assert.equal(cfg.productionLive,true);assert.equal(cfg.liveOnly,true);assert.equal(cfg.judgeLive,false);assert.equal(cfg.shareBase,origin);
  // Rehearsal routes and unauthenticated judge API are cut off
  assert.equal((await post('/api/v4/judge/intake',{turns:[{role:'user',text:'周六中午才能走'}]})).status,404);
  assert.equal((await get('/rehearsal/index.html')).status,404);
  assert.equal((await get('/review.html')).status,404);
  assert.equal((await get('/studio.html')).status,404);
  assert.equal((await post('/api/plan',{})).status,404);
  // Unauthorized trip creation is blocked without leaking third-party names
  const unauth=await post('/api/v4/trips',{name:'甲'});assert.equal(unauth.status,403);
  assert.ok(!(await unauth.json()).error.includes('Max'));
  const badKey=await post('/api/v4/session',{key:'wrong'});assert.equal(badKey.status,403);
  assert.ok(!(await badKey.json()).error.includes('Max'));
  // Organizer opens session -> receives Secure HttpOnly SameSite=Lax cookie
  const opened=await post('/api/v4/session',{key:'prod-entry-key'});assert.equal(opened.status,200);
  const setCookie=opened.headers.get('set-cookie')||'';
  assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/Secure/);assert.match(setCookie,/SameSite=Lax/);
  const cookie=setCookie.split(';')[0];
  // Cross-origin POST is rejected
  assert.equal((await post('/api/v4/trips',{name:'甲'},{Cookie:cookie,Origin:'https://'+['evil','example'].join('.')})).status,403);
  // Simulation room creation is rejected; default room creation is live-only
  assert.equal((await post('/api/v4/trips',{name:'甲',dataMode:'simulation'},{Cookie:cookie})).status,400);
  const created=await(await post('/api/v4/trips',{name:'甲',friend:'乙',destination:'成都'},{Cookie:cookie})).json();
  assert.equal(created.room.dataMode,'live');assert.ok(created.access);
  // One-time invite lets friend join without organizer cookie; reusing invite returns 410
  const invToken=created.room.members[1].inviteToken;
  const joined=await(await post('/api/v4/join',{name:'乙',invite:invToken})).json();
  assert.equal(joined.room.dataMode,'live');assert.equal(joined.room.isOwner,false);
  assert.equal((await post('/api/v4/join',{name:'丙',invite:invToken})).status,410);
 }finally{await new Promise(r=>server.close(r));}
});
test('intake prompt tells the model to put a "can only leave after X" time into earliest',async()=>{
 const {interpretIntake}=await import('../intake-service.mjs');let system='';
 await interpretIntake({turns:turns('周六中午才能走'),personal:true},{model:async s=>{system=s;return {output:{},receipt:{}}},now});
 assert.match(system,/才能走[^。]*earliest/);
});
