// Server-only provider preparation. This module does not mutate trips or create orders.
import {createHash} from 'node:crypto';
import {access} from 'node:fs/promises';
import {settings,flyaiQuery,validateModelEndpoint} from './integration.mjs';
import {flights,hotels} from './public/planner.mjs';

const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dateOK=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const clockOK=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value||'');
const cityOK=value=>/^\p{Script=Han}{2,12}$/u.test(value||'');
const incompleteKeys=['税费及退改待核','多人同价与足量库存待核'];
export function tripQueryVersion(room){return fingerprint([room.conditionVersion,room.destination,room.roomMode,room.roomGroups,room.splitMode,room.minHours,room.maxWait,room.arrivalMode,room.reserve,room.members.map(m=>[m.id,m.profileRevision,m.confirmed,m.profile]),room.ideas]);}

export async function apiReadiness(config){
 const cfg=config||await settings();let bundle=false,baseValid=false;
 try{await access(cfg.bundle);bundle=true;}catch{}
 try{validateModelEndpoint(cfg.base);baseValid=true;}catch{}
 const missing=[];
 if(!cfg.key)missing.push('DASHSCOPE_API_KEY');
 if(!cfg.flyaiKey)missing.push('FLYAI_API_KEY');
 if(!bundle)missing.push('FLYAI_BUNDLE');
 if(!baseValid)missing.push('BAILIAN_BASE_URL');
 return {configured:missing.length===0,missing,model:cfg.model,workspaceConfigured:!!cfg.workspace,officialEndpointValid:baseValid,bundleAvailable:bundle,
  verifiedCalls:false,orders:'simulation',note:'只检查本机配置，不调用外部服务；配置齐全不等于真实权限或整条流程已验证。'};
}
export function flightSearchTasks(room){
 if(!room||!Array.isArray(room.members)||room.members.length<1||room.members.length>6||!cityOK(room.destination))throw Error('真实机酒查询需要1–6名成员和中文目的地');
 const map=new Map();
 for(const m of room.members){
  const p=m.profile||{};
  if(!cityOK(p.origin)||!dateOK(p.start)||!dateOK(p.end)||p.start>=p.end||!clockOK(p.earliest)||!clockOK(p.latest))throw Error('成员城市、日期或时间尚未核对完整');
  for(const direction of ['out','back']){
   const out=direction==='out',args=['--origin',out?p.origin:room.destination,'--destination',out?room.destination:p.origin,'--dep-date',out?p.start:p.end,'--sort-type','3'];
   // Only coarse filters go to FlyAI; the solver must verify exact minutes and red-eye rules.
   if(out)args.push('--dep-hour-start',String(Number(p.earliest.slice(0,2))));
   else args.push('--arr-hour-end',String(Math.min(24,Number(p.latest.slice(0,2))+(p.latest.endsWith(':00')?0:1))));
   if(p.directOnly)args.push('--journey-type','1');
   const id='flight-'+fingerprint(args).slice(0,20);
   if(!map.has(id))map.set(id,{id,command:'search-flight',args,label:'机票搜索',consumers:[]});
   map.get(id).consumers.push({memberId:m.id,direction});
  }
 }
 return [...map.values()];
}
// Stays come from candidate flights, not a guessed common date range.
// A different check-in/out interval requires a separate quote; never reuse another interval's price.
export function hotelSearchTasks(destination,stays){
 if(!cityOK(destination)||!Array.isArray(stays)||stays.length<1||stays.length>6)throw Error('请传入候选交通对应的真实入住区间');
 const map=new Map();
 for(const s of stays){
  if(!dateOK(s.start)||!dateOK(s.end)||s.start>=s.end||!['single','twin'].includes(s.bed)||!Array.isArray(s.memberIds)||s.memberIds.length<1||s.memberIds.length>2)throw Error('房间与入住区间不完整');
  const args=['--dest-name',destination+'市','--check-in-date',s.start,'--check-out-date',s.end,'--sort','price_asc'];
  args.push('--hotel-bed-types',s.bed==='twin'?'twin':'king');
  const id='hotel-'+fingerprint(args).slice(0,20);
  if(!map.has(id))map.set(id,{id,command:'search-hotel',args,label:'酒店搜索',stays:[]});
  map.get(id).stays.push({...s});
 }
 return [...map.values()];
}
export async function officialSearch(command,args,meta,{config,executor}={}){
 const cfg=config||await settings();
 if(!cfg.flyaiKey){const e=Error('请配置正式 FLYAI_API_KEY，真实多人流程不使用内置试用凭证。');e.code='MISSING_FLYAI_KEY';throw e;}
 if(!['search-flight','search-hotel'].includes(command))throw Error('本轮只开放机票与酒店只读搜索');
 return flyaiQuery(command,args,meta,{config:cfg,...(executor?{executor}:{})});
}
function normalizeItems(task,response){
 if(!response?.raw||response.raw.status!==undefined&&response.raw.status!==0||!Array.isArray(response.raw.data?.itemList))throw Error('供应方响应格式未通过检查');
 const meta={id:task.id,at:response.at};
 if(task.command==='search-flight')return flights(response.raw,meta).map((f,index)=>{
  const {query,...item}=f;
  const segments=response.raw.data.itemList[index].journeys?.flatMap(j=>j.segments||[])||[];
  const segmentTimes=segments.flatMap(s=>[s.depDateTime,s.arrDateTime]).map(t=>Date.parse(String(t).replace(' ','T')+'+08:00')).filter(Number.isFinite);
  return {...item,id:'FLYAI-FLIGHT-'+fingerprint([f.from,f.to,f.flight,f.departure,f.arrival,f.fromStation,f.toStation]).slice(0,24),
   segmentTimes,comparable:!!f.flight&&Number.isFinite(f.startAt)&&Number.isFinite(f.endAt),quoteKind:'reference',completePrice:false,unknowns:[...incompleteKeys]};
 });
 return hotels(response.raw,meta).map((h,index)=>{
  const {query,...item}=h,raw=response.raw.data.itemList[index],providerId=raw.shId??raw.hotelId??raw.id??null;
  return {...item,id:'FLYAI-HOTEL-'+fingerprint([providerId,h.name,h.address]).slice(0,24),providerId,comparable:providerId!==null,
   quoteKind:h.price===null?'missing':'starting-price',completePrice:false,
   unknowns:['目标房型、入住区间全程含费价及房数库存待核']};
 });
}
export async function collectSearchSnapshot(room,tasks,{query=officialSearch,clock=()=>Date.now(),signal,onProgress=()=>{}}={}){
 const version=tripQueryVersion(room),startedAt=clock(),results=[];
 // Serial requests avoid multiplying traffic for 6 people. Caller owns quota and polling schedule.
 for(const task of tasks){
  if(signal?.aborted)throw Error('本轮查询已取消');
  try{
   const response=await query(task.command,task.args,{id:task.id,label:task.label});
   if(signal?.aborted)throw Error('本轮查询已取消');
   const items=normalizeItems(task,response);
   results.push({id:task.id,command:task.command,args:task.args,consumers:task.consumers,stays:task.stays,status:items.length?'success':'empty',queriedAt:response.at,cached:response.cached===true,items});
  }catch(e){
   if(signal?.aborted)throw Error('本轮查询已取消');
   // Provider error bodies may contain credentials or private inputs; never persist them.
   results.push({id:task.id,command:task.command,consumers:task.consumers,stays:task.stays,status:'error',errorCode:['MISSING_FLYAI_KEY','DAILY_LIMIT_EXCEEDED'].includes(e.code)?e.code:'PROVIDER_QUERY_FAILED',items:[]});
  }
  onProgress({done:results.length,total:tasks.length});
 }
 return {source:'FlyAI',queryVersion:version,startedAt,finishedAt:clock(),results,complete:results.length>0&&results.every(r=>r.status==='success'),orders:'simulation'};
}
export const snapshotMatches=(room,snapshot)=>tripQueryVersion(room)===snapshot.queryVersion;
