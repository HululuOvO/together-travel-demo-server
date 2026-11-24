import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';import os from 'node:os';import path from 'node:path';
test('group HTTP endpoints isolate participants, reject cross-site writes and keep providers paused',async()=>{
 process.env.GROUP_DATA_FILE=path.join(mkdtempSync(path.join(os.tmpdir(),'together-http-')),'rooms.json');process.env.ENABLE_LIVE_PROVIDERS='0';
 const {server}=await import('../server.mjs');await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
 const post=(route,data,access)=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...(access?{Authorization:`Bearer ${access}`}:{})},body:JSON.stringify(data)});
 try{
  const created=await(await post('/api/v4/trips',{name:'甲'})).json();assert.ok(created.access);const guest=await(await post('/api/v4/join',{invite:created.room.members[1].inviteToken,name:'乙'})).json();assert.ok(guest.access);
  assert.equal((await post('/api/v4/join',{invite:created.room.members[1].inviteToken,name:'另一个乙'})).status,410);
  assert.equal((await fetch(base+`/api/v4/trips/${created.roomId}`)).status,401);
  const visible=await(await fetch(base+`/api/v4/trips/${created.roomId}`,{headers:{Authorization:`Bearer ${guest.access}`}})).json();assert.equal(visible.isOwner,false);assert.equal(visible.members[0].profile.budget,null);assert.equal(visible.members[0].accessHash,undefined);
  assert.equal((await post(`/api/v4/trips/${created.roomId}/actions`,{revision:visible.revision,action:'invite',data:{name:'未授权'}},guest.access)).status,403);
  assert.equal((await fetch(base+'/api/v4/trips',{method:'POST',headers:{Origin:'https://example.com'},body:'{}'})).status,403);
  assert.equal((await post('/api/plan',{})).status,503);assert.equal((await post('/api/interpret',{})).status,503);
  assert.equal((await fetch(base+'/runtime/groups-v4.json')).status,404);assert.equal((await fetch(base+'/.env.local')).status,404);
  const html=await(await fetch(base+`/trip/${created.roomId}/${created.memberId}`)).text();assert.ok(html.includes('/group-app.mjs'));
 }finally{await new Promise(resolve=>server.close(resolve));}
});
