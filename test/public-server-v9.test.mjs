import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync} from 'node:fs';import os from 'node:os';import path from 'node:path';
test('public subpath keeps keys and legacy routes private; invited members have independent conversations',async()=>{
 process.env.BASE_PATH='/together';process.env.PUBLIC_ORIGIN='https://travel.example';process.env.TRIAL_ACCESS_KEY='test-entry-key';process.env.ENABLE_LIVE_PROVIDERS='0';process.env.GROUP_DATA_FILE=path.join(mkdtempSync(path.join(os.tmpdir(),'travel-public-')),'rooms.json');
 const {server}=await import('../server.mjs');await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
 const post=(route,data={},headers={})=>fetch(base+'/together'+route,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://travel.example',...headers},body:JSON.stringify(data)});
 try{
  const page=await(await fetch(base+'/together/')).text();assert.match(page,/<base href="\/together\/">/);assert.equal((await fetch(base+'/together/.env.local')).status,404);assert.equal((await post('/api/interpret')).status,404);
  assert.equal((await post('/api/v4/trips',{name:'甲'})).status,403);const opened=await post('/api/v4/session',{key:'test-entry-key'});const cookie=opened.headers.get('set-cookie').split(';')[0];assert.equal(opened.status,200);
  assert.equal((await post('/api/v4/trips',{name:'甲'},{Cookie:cookie,Origin:'http://travel.example'})).status,403);
  const a=await(await post('/api/v4/trips',{name:'甲',destination:'上海'},{Cookie:cookie})).json();assert.ok(a.access);
  const b=await(await post('/api/v4/join',{name:'乙',invite:a.room.members[1].inviteToken})).json();assert.ok(b.access);
  const chatted=await(await post(`/api/v4/trips/${b.roomId}/conversation`,{text:'我从北京出发，预算2500',chatRevision:0,profileRevision:0},{Authorization:`Bearer ${b.access}`})).json();assert.equal(chatted.conversation.draft.requirements.budget,2500);
  const config=await(await fetch(base+'/together/api/v4/config')).json();assert.equal(config.shareBase,'https://travel.example/together');assert.equal(config.accessGranted,false);assert.equal(config.key,undefined);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
