import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {providerSettings,validateModelEndpoint,modelJSON} from '../integration.mjs';
import {apiReadiness,flightSearchTasks,hotelSearchTasks,officialSearch,collectSearchSnapshot,snapshotMatches} from '../group-provider.mjs';
const room=(count=3)=>({conditionVersion:1,destination:'成都',roomMode:'twin',ideas:[],members:Array.from({length:count},(_,i)=>({id:'m'+i,profileRevision:1,confirmed:true,profile:{origin:['上海','深圳','北京','广州','武汉','南京'][i],start:'2099-10-23',end:'2099-10-25',earliest:'18:30',latest:'22:30',directOnly:true,budget:5000}}))});
const rawFlight=(task,price=600)=>{const a=task.args,get=k=>a[a.indexOf(k)+1],date=get('--dep-date');return {at:'2099-10-01T00:00:00Z',raw:{status:0,data:{itemList:[{ticketPrice:price,journeys:[{segments:[{depCityName:get('--origin'),arrCityName:get('--destination'),depDateTime:date+' 19:00:00',arrDateTime:date+' 21:00:00',marketingTransportNo:'TEST100'}]}]}]}}};};
test('workspace endpoint and legacy endpoint are explicit; secret values never enter readiness results',async()=>{
 const config=providerSettings({DASHSCOPE_API_KEY:'secret-model-value',FLYAI_API_KEY:'secret-travel-value',BAILIAN_WORKSPACE_ID:'test-space',FLYAI_BUNDLE:fileURLToPath(new URL('../package.json',import.meta.url))},{});
 assert.equal(config.base,'https://test-space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1');
 const report=await apiReadiness(config);assert.equal(report.configured,true);assert.equal(report.verifiedCalls,false);assert.ok(!JSON.stringify(report).includes('secret-'));
 const empty=await apiReadiness(providerSettings({},{}));assert.ok(empty.missing.includes('DASHSCOPE_API_KEY'));assert.ok(empty.missing.includes('FLYAI_API_KEY'));
});
test('model request accepts only exact official HTTPS endpoint and refuses redirects',async()=>{
 for(const base of ['http://dashscope.aliyuncs.com/compatible-mode/v1','https://evil.test/compatible-mode/v1','https://dashscope.aliyuncs.com/other','https://x:password@dashscope.aliyuncs.com/compatible-mode/v1'])assert.throws(()=>validateModelEndpoint(base));
 let called=false;
 await modelJSON('JSON',{}, {config:{key:'fixture',model:'qwen-plus',base:'https://test-space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'},fetcher:async(u,o)=>{called=true;assert.equal(o.redirect,'error');return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};}});
 assert.equal(called,true);
});
test('1–6 member query plans use each persons exact dates and deduplicate identical legs',()=>{
 assert.equal(flightSearchTasks(room(1)).length,2);assert.equal(flightSearchTasks(room(6)).length,12);
 const r=room();r.members[2].profile.start='2099-10-24';const tasks=flightSearchTasks(r),third=tasks.find(t=>t.consumers.some(c=>c.memberId==='m2'&&c.direction==='out'));assert.ok(third.args.includes('2099-10-24'));
 r.members[1].profile={...r.members[0].profile};const dedup=flightSearchTasks(r);assert.equal(dedup.length,4);assert.equal(dedup[0].consumers.length,2);
 assert.throws(()=>flightSearchTasks(room(0)));r.members[0].profile.start='2099-02-30';assert.throws(()=>flightSearchTasks(r));
});
test('hotel requests distinguish stay intervals and preserve room count consumers',()=>{
 const stays=[{start:'2099-10-23',end:'2099-10-25',bed:'twin',memberIds:['a','b']},{start:'2099-10-24',end:'2099-10-25',bed:'single',memberIds:['c']},{start:'2099-10-23',end:'2099-10-25',bed:'twin',memberIds:['d','e']}];
 const tasks=hotelSearchTasks('成都',stays);assert.equal(tasks.length,2);assert.equal(tasks[0].stays.length,2);assert.ok(tasks[1].args.includes('2099-10-24'));assert.throws(()=>hotelSearchTasks('成都',[{...stays[0],memberIds:['a','b','c']}]))
});
test('official query fails before execution without a formal Key and never accepts transaction commands',async()=>{
 let calls=0;const executor=async()=>{calls++;return {stdout:'{}'}};
 await assert.rejects(()=>officialSearch('search-flight',[],{}, {config:{flyaiKey:'',bundle:'none'},executor}),e=>e.code==='MISSING_FLYAI_KEY');
 await assert.rejects(()=>officialSearch('create-order',[],{}, {config:{flyaiKey:'fixture'},executor}));assert.equal(calls,0);
});
test('snapshot retains per-leg sources, stable flight identity and incomplete price truth',async()=>{
 const r=room(2),tasks=flightSearchTasks(r);const s=await collectSearchSnapshot(r,tasks,{query:async(command,args,meta)=>rawFlight(tasks.find(t=>t.id===meta.id))});
 assert.equal(s.complete,true);assert.equal(s.results.length,4);assert.equal(s.orders,'simulation');assert.ok(snapshotMatches(r,s));
 const f=s.results[0].items[0];assert.equal(f.completePrice,false);assert.equal(f.source,'FlyAI');assert.equal(f.query,undefined);
 const next=await collectSearchSnapshot(r,tasks,{query:async(command,args,meta)=>rawFlight(tasks.find(t=>t.id===meta.id),500)});assert.equal(next.results[0].items[0].id,f.id);
 r.members[1].profile.budget=100;assert.equal(snapshotMatches(r,s),false);
});
test('masked hotel price, API failure and valid empty search stay distinct, with no fabricated replacements',async()=>{
 const r=room(1),tasks=[...flightSearchTasks(r),...hotelSearchTasks('成都',[{start:'2099-10-23',end:'2099-10-25',bed:'single',memberIds:['m0']}])];let n=0;
 const s=await collectSearchSnapshot(r,tasks,{query:async()=>{n++;if(n===1)throw Error('secret-api-value');if(n===2)return {raw:{status:0,data:{itemList:[]}}};return {raw:{status:0,data:{itemList:[{id:'h1',name:'合成测试酒店',price:'¥2x'}]}}};}});
 assert.deepEqual(s.results.map(x=>x.status),['error','empty','success']);assert.equal(s.results[2].items[0].price,null);assert.equal(s.results[2].items[0].completePrice,false);assert.equal(s.complete,false);assert.ok(!JSON.stringify(s).includes('secret-api-value'));
});
test('cancelled snapshot cannot be applied and malformed responses are errors rather than no-inventory',async()=>{
 const r=room(1),controller=new AbortController();controller.abort();await assert.rejects(()=>collectSearchSnapshot(r,flightSearchTasks(r),{signal:controller.signal}),/取消/);
 const snapshot=await collectSearchSnapshot(r,flightSearchTasks(r),{query:async()=>({raw:{status:0,data:null}})});assert.ok(snapshot.results.every(x=>x.status==='error'));
});
test('Bailian account error is actionable without echoing upstream secrets',async()=>{
 await assert.rejects(()=>modelJSON('JSON',{}, {config:{key:'fixture',model:'qwen-plus',base:'https://dashscope.aliyuncs.com/compatible-mode/v1'},fetcher:async()=>({ok:false,status:400,json:async()=>({error:{code:'Arrearage',message:'do-not-echo-upstream-secret'}})})}),e=>e.code==='BAILIAN_ARREARAGE'&&e.status===503&&e.message.includes('账单')&&!e.message.includes('do-not-echo'));
});
test('model JSON wrapped in a single-element array is unwrapped (qwen4-max)',async()=>{
 const cfg={key:'fixture',model:'qwen4-max',base:'https://dashscope.aliyuncs.com/compatible-mode/v1'};
 const reply=c=>async()=>({ok:true,json:async()=>({choices:[{message:{content:c}}]})});
 const {output}=await modelJSON('JSON',{}, {config:cfg,fetcher:reply('[{"answer":"ok","requirements":{"earliest":"12:00","likes":["灵隐寺"]}}]')});
 assert.equal(output.answer,'ok');assert.deepEqual(output.requirements.likes,['灵隐寺']);
 const plain=await modelJSON('JSON',{}, {config:cfg,fetcher:reply('{"answer":"plain"}')});assert.equal(plain.output.answer,'plain');
 const many=await modelJSON('JSON',{}, {config:cfg,fetcher:reply('[{"a":1},{"a":2}]')});assert.ok(Array.isArray(many.output));
});
