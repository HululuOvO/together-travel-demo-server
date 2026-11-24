import http from 'node:http';
import {readFile,access,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import {GroupService,createGroupHandler} from './group-service.mjs';
import {normalize} from './provider.mjs';
import {settings,parseMember,flyaiQuery,buildJointPlan} from './integration.mjs';
import {jointInput} from './public/planner.mjs';
import {trialAccess} from './trial-access.mjs';
import {JudgeLive,clientIp} from './judge-live.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),port=Number(process.env.PORT||4319);
const basePath=(process.env.BASE_PATH||'').replace(/\/$/,''),publicOrigin=process.env.PUBLIC_ORIGIN||'';
if(basePath&&!/^\/[a-z0-9-]+$/.test(basePath))throw Error('BASE_PATH must be one path component');
if(publicOrigin&&!/^https:\/\/[^/]+$/.test(publicOrigin))throw Error('PUBLIC_ORIGIN must be an HTTPS origin');
if(publicOrigin&&!process.env.TRIAL_ACCESS_KEY)throw Error('Public live deployment requires a trial access key');
const liveEnabled=process.env.ENABLE_LIVE_PROVIDERS==='1';
const productionLive=!!publicOrigin&&liveEnabled;
const trial=trialAccess({key:process.env.TRIAL_ACCESS_KEY,basePath});
const jobs=new Map();let busy=false;
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function body(req){let text='';for await(const p of req){text+=p;if(text.length>26000){const e=Error('输入过长');e.status=413;throw e}}try{return JSON.parse(text||'{}')}catch{const e=Error('请使用有效 JSON');e.status=400;throw e}}
const addresses=Object.entries(networkInterfaces()).sort(([a],[b])=>a.startsWith('en')?-1:b.startsWith('en')?1:0).flatMap(([,items])=>items.filter(x=>x.family==='IPv4'&&!x.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address)).map(x=>x.address));
export const groups=new GroupService({liveEnabled,liveOnly:productionLive,file:process.env.GROUP_DATA_FILE||path.join(root,'runtime','groups-v4.json')});
export const judge=new JudgeLive({enabled:async()=>!productionLive&&liveEnabled&&!!(await settings()).key,file:groups.file?groups.file+'.judge-usage.json':null});
export function resolveShareBase({publicOrigin='',basePath='',host='',boundAddress='',addresses=[],port=4319}={}){
 if(publicOrigin)return publicOrigin+basePath;
 const listen=boundAddress||host||'';
 const loopback=['127.0.0.1','localhost','::1'].includes(listen);
 const addr=loopback?'127.0.0.1':(addresses[0]||'127.0.0.1');
 return `http://${addr}:${port}${basePath}`;
}
const listenHost=process.env.HOST||'0.0.0.0';
const shareBase=()=>resolveShareBase({publicOrigin,basePath,host:listenHost,boundAddress:server.address()?.address,addresses,port:server.address()?.port||port});
const groupHandler=createGroupHandler(groups,{readBody:body,sendJSON:json,shareBase});
export const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://127.0.0.1');const listeningPort=server.address()?.port||port;
 const allowedHosts=new Set(['127.0.0.1','localhost',...addresses].map(x=>`${x}:${listeningPort}`));
 if(publicOrigin)allowedHosts.add(new URL(publicOrigin).host);
 if(!allowedHosts.has(req.headers.host))return json(res,403,{error:'本地服务仅接受 localhost'});
 if(req.method==='POST'&&req.headers.origin&&(publicOrigin?req.headers.origin!==publicOrigin:!allowedHosts.has(new URL(req.headers.origin).host)))return json(res,403,{error:'不接受跨站请求'});
 if(basePath){if(url.pathname===basePath){res.writeHead(308,{Location:basePath+'/'});return res.end();}if(!url.pathname.startsWith(basePath+'/'))return json(res,404,{error:'Not found'});url.pathname=url.pathname.slice(basePath.length);}
 res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Robots-Tag','noindex, nofollow');
 if(url.pathname==='/api/v4/session'&&req.method==='POST'){const b=await body(req);res.setHeader('Set-Cookie',trial.open(req,b.key));return json(res,200,{ok:true});}
 if(url.pathname==='/api/v4/config'&&req.method==='GET')return json(res,200,{mode:groups.liveEnabled?'live-group-travel':'synthetic-group-travel',liveEnabled:groups.liveEnabled,liveOnly:productionLive,productionLive,orders:productionLive?'handoff-only':'simulation',shareBase:shareBase(),publicServer:!!publicOrigin,accessRequired:trial.required,accessGranted:trial.granted(req),judgeLive:productionLive?false:await judge.enabled(),checkIntervalMs:groups.liveIntervalMs});
 if(url.pathname==='/api/v4/judge/intake'){if(productionLive)return json(res,404,{error:'Not found'});if(req.method==='POST'){try{return json(res,200,await judge.interpret(await body(req),clientIp(req)))}catch(e){return json(res,e.status||502,{error:e.status?e.message:'百炼暂未响应'})}}}
 if(req.method==='POST'&&['/api/v4/trips','/api/v4/intake'].includes(url.pathname)&&!trial.granted(req))return json(res,403,{error:'请使用发起人提供的访问链接开始创建旅行；收到邀请链接的朋友可以直接加入。'});
 if(publicOrigin&&url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/api/v4/')&&url.pathname!=='/api/health')return json(res,404,{error:'Not found'});
 if(await groupHandler(req,res,url))return;
 if(req.method==='POST'&&['/api/requirements','/api/interpret','/api/plan','/api/search'].includes(url.pathname)&&!liveEnabled)return json(res,503,{error:'本轮先演练产品逻辑，外部 API 调用已暂停。'});
 if(url.pathname==='/api/health'){
  const cfg=await settings();let flyai=true;try{await access(cfg.bundle)}catch{flyai=false}
  return json(res,200,{bailian:!!cfg.key,flyai,flyaiKey:!!cfg.flyaiKey,model:cfg.model,mode:productionLive?'production-live':(liveEnabled?'live-joint-planning':'offline-rehearsal'),orders:productionLive?'handoff-only':'mock-only',note:productionLive?'已配置不等于调用成功；完整核价前不自动下单。':'已配置不等于调用成功；成功凭据在每次结果中显示。'});
 }
 if(['/api/requirements','/api/interpret'].includes(url.pathname)&&req.method==='POST'){
  const b=await body(req);try{return json(res,200,await parseMember(b.text))}catch(e){return json(res,e.status||502,{error:e.message})}
 }
 if(url.pathname==='/api/plan'&&req.method==='POST'){
  const input=await body(req),v=jointInput(input);if(v.errors.length)return json(res,400,{error:v.errors.join(' ')});
  if(busy)return json(res,429,{error:'上一趟仍在查询，请等它结束。'});
  for(const [id,j] of jobs)if(Date.now()-j.startedAt>3600000)jobs.delete(id);
  if(jobs.size>=5)jobs.delete(jobs.keys().next().value);
  const id=randomUUID(),job={id,status:'running',startedAt:Date.now(),progress:[]};jobs.set(id,job);busy=true;
  buildJointPlan(input,p=>{job.progress=p}).then(result=>{job.result=result;job.status='done'}).catch(e=>{job.error=e.message;job.status='error'}).finally(()=>{busy=false});
  return json(res,202,{id,status:job.status});
 }
 if(url.pathname.startsWith('/api/plan/')&&req.method==='GET'){
  const job=jobs.get(url.pathname.slice('/api/plan/'.length));return job?json(res,200,job):json(res,404,{error:'这轮查询已过期或服务已重启，请重新生成。'});
 }
 // Preserve the original read-only single-leg probe for old acceptance material.
 if(url.pathname==='/api/search'&&req.method==='POST'){
  const b=await body(req);if(!['上海','深圳','北京','杭州'].includes(b.origin)||!['成都','长沙'].includes(b.destination)||!/^\d{4}-\d{2}-\d{2}$/.test(b.date))return json(res,400,{error:'请选择支持的城市和日期'});
  if(busy)return json(res,429,{error:'上一笔查询尚未结束'});busy=true;
  try{const r=await flyaiQuery('search-flight',['--origin',b.origin,'--destination',b.destination,'--dep-date',b.date,'--sort-type','3'],{label:'单程航班'});return json(res,200,{source:'FlyAI 本次查询',queriedAt:r.at,...b,items:normalize(r.raw)})}finally{busy=false}
 }

 if(req.method==='GET'&&url.pathname.startsWith('/rehearsal/')){
  if(productionLive)return json(res,404,{error:'Not found'});
  const relative=url.pathname.slice('/rehearsal/'.length)||'index.html';
  const allowed=['group-handoff.mjs','review.html','review.mjs','review.css','change-comparison.mjs','change-comparison.css','handoff-ui.mjs','handoff.css','index.html','intake-model.mjs','intake-ui.mjs','conversation.mjs','studio.html','studio.mjs','guide.html','group-app.mjs','group.css','workspace-model.mjs','transport.mjs','demo-store.mjs','group-core.mjs','group-engine.mjs','group-policy.mjs','ai-itinerary.mjs','destinations.mjs','booking-hook.mjs','assets/ink-hero-bg.svg','assets/ink-cover-bg.svg','assets/page-ink-bg.svg','assets/hero-travel-bg.svg','assets/cover-banner-bg.svg'];
  if(!allowed.includes(relative))return json(res,404,{error:'Not found'});
  try{let bytes=await readFile(path.join(root,'dist',relative));if(relative.endsWith('.html')&&await judge.enabled())bytes=bytes.toString().replace('<head>',`<head><meta name="together-judge-live" content="${basePath}/api/v4/judge/intake">`);res.writeHead(200,{'Content-Type':relative.endsWith('.mjs')?'text/javascript':relative.endsWith('.css')?'text/css':relative.endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(bytes);}catch{return json(res,404,{error:'先运行 npm run build:pages 生成本地角色演练'});}return;
 }
 if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
 const files={'/':'index.html','/intake-model.mjs':'intake-model.mjs','/intake-ui.mjs':'intake-ui.mjs','/join':'index.html','/app.mjs':'app.mjs','/group-app.mjs':'group-app.mjs','/group.css':'group.css','/workspace-model.mjs':'workspace-model.mjs','/transport.mjs':'transport.mjs','/engine.mjs':'engine.mjs','/planner.mjs':'planner.mjs','/flow.mjs':'flow.mjs','/commit.mjs':'commit.mjs','/style.css':'style.css','/ai-itinerary.mjs':'ai-itinerary.mjs','/destinations.mjs':'destinations.mjs','/booking-hook.mjs':'booking-hook.mjs','/assets/ink-hero-bg.svg':'assets/ink-hero-bg.svg','/assets/ink-cover-bg.svg':'assets/ink-cover-bg.svg','/assets/page-ink-bg.svg':'assets/page-ink-bg.svg','/assets/hero-travel-bg.svg':'assets/hero-travel-bg.svg','/assets/cover-banner-bg.svg':'assets/cover-banner-bg.svg'};
 for(const name of ['change-comparison.mjs','change-comparison.css','handoff-ui.mjs','handoff.css'])files['/'+name]=name;
 if(!productionLive){
  for(const name of ['guide.html','review.html','review.mjs','review.css','studio.html','studio.mjs'])files['/'+name]=name;
  files['/mobile-preview']='mobile-preview.html';
 }
 if(/^\/trip\/[a-f0-9-]+\/[a-f0-9-]+$/.test(url.pathname))files[url.pathname]='index.html';
 if(!files[url.pathname])return json(res,404,{error:'Not found'});
 const file=files[url.pathname];res.writeHead(200,{'Content-Type':file.endsWith('.css')?'text/css':file.endsWith('.mjs')?'text/javascript':file.endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});let bytes=await readFile(path.join(root,'public',file));if(file.endsWith('.html'))bytes=bytes.toString().replace('<head>','<head><base href="'+(basePath||'')+'/">');res.end(bytes);
}catch(e){json(res,e.status||500,{error:e.status?e.message:'请求未完成。请检查本地服务、输入或接口配置。'})}});
if(process.argv[1]===fileURLToPath(import.meta.url))server.listen(port,process.env.HOST||'0.0.0.0',()=>{groups.start();console.log(`一起去玩 http://127.0.0.1:${port}${basePath}/ · ${productionLive?'正式多人服务 / 真实百炼与飞猪 / 仅核价不下单':'v10 旅行委托 / '+(liveEnabled?'真实候选':'模拟行情')+' / 模拟订单'}`);});
