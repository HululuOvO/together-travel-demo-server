import {renderChangeComparison} from './change-comparison.mjs';
import {renderHandoff,downloadHandoff} from './handoff-ui.mjs';
import {renderAiItinerary,summarizeDays,quickWishesFor,getStops} from './ai-itinerary.mjs';
import {TogetherTravelHooks} from './booking-hook.mjs';
import {ALL_DESTINATIONS,QUICK_PICKS} from './destinations.mjs';
import {nextTask,journeyProgress,placeWishes,activeNarrative,resolveShareAction} from './workspace-model.mjs';
import {transport} from './transport.mjs';
import {mountIntake,intakeState,seedIntake} from './intake-ui.mjs';
import {draftSummary,nextQuestion} from './intake-model.mjs';
let startMode='live',startReview=false,deskPane='chat',profileEditing=false,aiStyle='relaxed',aiStop=0;
const storagePrefix=transport.storagePrefix;
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>v===null||v===undefined?'待核价':`¥${Math.round(v).toLocaleString('zh-CN')}`;
const stamp=t=>t?new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'尚未检查';
const hm=t=>t?new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'}):'—';
const dtInput=t=>new Date(t+8*3600000).toISOString().slice(0,16);
const parseDT=v=>Date.parse(v+':00+08:00');
const icons={overview:'M3 3h7v7H3V3m11 0h7v7h-7V3M3 14h7v7H3v-7m11 0h7v7h-7v-7',mine:'M8 9a4 4 0 1 0 8 0 4 4 0 0 0-8 0M4 21a8 8 0 0 1 16 0',team:'M4 4h16v13H9l-5 4V4m4 5h8m-8 4h5',plan:'M4 4v16l8-4 8 4V4l-8 4-8-4m8 4v9',watch:'M21 12a9 9 0 1 1-3-7M12 7v5l3 2m3-12v4h-4',book:'M6 3h12v18l-3-2-3 2-3-2-3 2Zm3 5h6m-6 4h6',arrow:'M4 12h16m-6-6 6 6-6 6',check:'m5 12 4 4L19 6',plus:'M12 5v14M5 12h14',link:'m9 15 6-6M8 16l-2 2a4 4 0 0 1-5-5l5-5a4 4 0 0 1 5 0m2 0 2-2a4 4 0 0 1 5 5l-5 5a4 4 0 0 1-5 0',plane:'m3 9 8 2V3l3 2v7l6 3v2l-6-1v4l-3 1v-6l-8-3Z',hotel:'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9h.01M9 13h.01M9 17h.01',bell:'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0'};
const icon=k=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]||icons.check}"/></svg>`;
const btn=(label,action,cls='',disabled=false,extra='')=>`<button type="button" data-action="${action}" class="${cls}" ${disabled?'disabled':''} ${extra}>${label}</button>`;
const field=(label,name,value,type='text',attrs='')=>`<label class="field"><span>${esc(label)}</span><input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`;
const select=(label,name,value,options)=>`<label class="field"><span>${esc(label)}</span><select name="${name}">${options.map(([v,l])=>`<option value="${v}" ${String(v)===String(value)?'selected':''}>${l}</option>`).join('')}</select></label>`;
const checkbox=(name,label,checked=false,extra='')=>`<label class="check"><input type="checkbox" name="${name}" ${checked?'checked':''} ${extra}><span>${label}</span></label>`;
const note=(text,type='')=>`<div class="note ${type}">${text}</div>`;
const pill=(text,cls='')=>`<span class="pill ${cls}">${text}</span>`;
const avatar=(m,i=0)=>`<span class="avatar color-${i%6}">${esc(m.name.slice(-1))}</span>`;
const section=(k,title,sub='')=>`<header class="section-head"><p class="eyebrow">${k}</p><h1>${title}</h1>${sub?`<p class="lead">${sub}</p>`:''}</header>`;
const steps=[['overview','总览'],['mine','想法'],['team','大家的愿望'],['plan','方案'],['route','AI 路线图'],['watch','委托跟进'],['handoff','核价交接'],['book','清单']];
const primaryTabs=[['overview','总览',['overview']],['mine','想法',['mine','team']],['plan','方案',['plan','route']],['book','清单',['book','watch','handoff']]];
const stageNames={collecting:'先听听每个人的想法','awaiting-consent':'等大家确认委托',watching:'正在替大家跟进',paused:'这趟委托已暂停','needs-decision':'有变化，需要一起决定',ready:'条件满足，等大家决定',orders:'清单已准备，逐项确认',completed:'都安排好了，准备出发',stopped:'委托已撤回',expired:'已到决策时间'};
const statusNames={pending:'待模拟付款',paid:'已模拟付款',failed:'准备失败',expired:'模拟单已过期',cancelled:'已模拟取消'};
const voteNames={must:'一定要去',like:'很想去',neutral:'都可以',avoid:'不想去',pending:'还没表态'};
let editMemberId=null,grantMemberId=null,interpretation=null;
const isLive=()=>room?.dataMode==='live';
const isProduction=()=>!transport.isShowcase&&Boolean(config?.productionLive||config?.liveOnly);
const shownCost=m=>m.total??m.estimateTotal??null;
const href=u=>{try{const x=new URL(u);return x.protocol==='https:'&&/\.(feizhu|fliggy)\.com$/.test(x.hostname)?esc(x.href):'';}catch{return '';}};
let room=null,config=null,auth=null,inviteInfo=null,inviteToken='',joinError='',view='overview',dirty=false,busy=false,toastTimer,polling=false,lastError='',recent=[];
try{recent=JSON.parse(localStorage.getItem(storagePrefix+'-recent')||'[]')}catch{}
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4800);}
async function request(url,{method='GET',data,credential=auth?.access}={}){
 if(transport.request)return transport.request(url,{method,data,credential});
 const res=await fetch(transport.apiURL?.(url)||url,{method,headers:{'Content-Type':'application/json',...(credential?{Authorization:`Bearer ${credential}`}:{})},...(data?{body:JSON.stringify(data)}:{})});
 const result=await res.json();if(!res.ok){const e=Error(result.error||'请求未完成');e.status=res.status;throw e;}return result;
}
function establish(data,initialView='mine'){interpretation=null;view=steps.some(s=>s[0]===initialView)?initialView:'mine';editMemberId=null;grantMemberId=null;auth={roomId:data.roomId,memberId:data.memberId,access:data.access};room=data.room;
 const route=`/trip/${auth.roomId}/${auth.memberId}`;localStorage.setItem(`${storagePrefix}:${route}`,JSON.stringify(auth));
 recent=[{path:route,title:room.title,name:room.members.find(m=>m.id===auth.memberId).name},...recent.filter(r=>r.path!==route)].slice(0,12);localStorage.setItem(storagePrefix+'-recent',JSON.stringify(recent));
 transport.setRoute(view,route);dirty=false;render();window.scrollTo(0,0);
}
async function act(action,data={},next){if(busy)return;busy=true;document.body.classList.add('busy');
 try{
  for(let attempt=0;attempt<2;attempt++){
   try{room=await request(`/api/v4/trips/${room.id}/actions`,{method:'POST',data:{revision:room.revision,action,data}});break;}
   catch(e){if(attempt===0&&e.status===409&&e.message.startsWith('旅行刚有更新')){room=await request(`/api/v4/trips/${room.id}`);continue;}throw e;}
  }
  dirty=false;profileEditing=false;lastError='';if(next){view=next;transport.setRoute(view);}render();if(next)window.scrollTo(0,0);if(action==='profile')toast('已保存并确认你的条件');
 }
 catch(e){toast(e.message);if(e.status===409){room=await request(`/api/v4/trips/${room.id}`);lastError=e.message;const target=$('#sync-note');if(target)target.innerHTML=note(esc(e.message)+' '+btn('查看最新内容','reload','text'));}}
 finally{busy=false;document.body.classList.remove('busy');}
}
async function refresh(allowRender=true){if(!auth||polling||busy)return;polling=true;try{
 const latest=await request(`/api/v4/trips/${auth.roomId}`);const changed=latest.revision!==room?.revision;room=latest;if(changed&&$('#shared-brief'))$('#shared-brief').innerHTML=sharedBrief();$('#connection')?.classList.remove('offline');
 if(changed&&allowRender){if(!dirty&&(!document.activeElement||!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName))&&!$('#dialog').open)render();else if($('#sync-note'))$('#sync-note').innerHTML=note('朋友或跟进任务有新进度，正在填写的内容已保留。 '+btn('看最新进度','reload','text'));}
 }catch(e){if($('#connection')){$('#connection').classList.add('offline');$('#connection').textContent='连接中断 · 正在重试';}if(e.status===401){lastError=e.message;}}
 finally{polling=false;}}
const me=()=>room.members.find(m=>m.id===room.viewerId);
const ownPlan=()=>room.plan?.members.find(m=>m.id===room.viewerId);

function showcaseBar(){if(!transport.isShowcase||room)return '';return `<details class="showcase-home"><summary>公开流程演练 <span>或直接看完整示例 ↗</span></summary><div class="showcase-actions">${[['solo','一个人出发'],['organizer','替两人安排'],['partial','三人部分已订']].map(([key,title])=>btn(title,`demo-sample:${key}`,'secondary')).join('')}<a class="button text" href="./guide.html">看功能说明 ↗</a></div></details>`;}
function showcaseInvites(){return `<section class="panel"><div class="panel-title"><h2>同行成员</h2>${pill(`${room.members.length}/10 人`)}</div>${room.members.filter(m=>!m.joined).map(m=>`<div class="invite-row"><strong>${esc(m.name)}</strong><div class="inline-actions">${btn('切换填入',`demo-member:${m.id}`,'secondary')}${btn('移除',`remove:${m.id}`,'text danger')}</div></div>`).join('')}<form id="invite-form" class="inline-form">${field('添加成员','name','','text','maxlength="20" placeholder="朋友称呼" required')}<button class="secondary" type="submit" ${room.members.length>=10?'disabled':''}>${icon('plus')} 添加</button></form></section>`;}
function showcaseCopy(html){if(!transport.isShowcase)return html;const replacements=[
 ['这是本地流程演示。协作和后台跟进真实运行，旅行报价、订单与付款为模拟。','在线体验使用浏览器本地数据。你可以从头创建，或点击上方示例直接体验；旅行报价、订单与付款均为模拟。'],
 ['可以自己出发，也可以先替同行者整理，再邀请他们确认。','从空白开始，分别体验每位成员如何表达和确认。'],
 ['开始安排这趟旅行','创建一趟体验旅行'],
 ['1–10 人自由组合','1–10 个成员角色'],
 ['本地协作已连接','浏览器示例已保存'],
 ['报价与订单仅演示 · 服务运行时继续跟进','报价与订单仅演示 · 页面打开时推进'],
 ['授权收齐以后，后台任务会自动启动。你可以关闭页面，稍后回来查看进度。','分别切换角色授权后，页面会每15秒推进模拟行情。关闭页面时停止；正式后台模式见仓库说明。'],
 ['服务端持续跟进 · 合成行情','页面内模拟跟进 · 合成行情'],
 ['后台自行推进模拟报价，也可手动触发以下情形。','页面打开时推进模拟报价，也可手动触发以下情形。'],
 ['后台会一起检查每个人的交通、共同住宿和必要活动。出现需要决定的变化，会留在这里。','页面打开时模拟检查交通、住宿和必要活动。你可以在“委托跟进”展开演练面板，体验降价、缺价或班次变化。'],
 ['服务端开始每 15 秒检查一次合成行情；关闭页面也可继续。','页面开始每 15 秒模拟检查一次；关闭页面后停止。'],
 ['授权收齐后，服务运行时可离开页面继续跟进。','角色授权收齐后，本页面会推进模拟行情；关页停止。'],
 ['连接中断 · 正在重试','本地示例读取失败 · 请刷新重试']
 ];for(const [a,b] of replacements)html=html.split(a).join(b);return html;}

function topMembersBar(){
 if(!room)return '';
 if(transport.isShowcase){
  return `<div class="top-members" role="group" aria-label="切换成员视角">${room.members.map(m=>`<button type="button" data-action="demo-member:${m.id}" class="top-member-btn ${m.id===room.viewerId?'selected':''}" ${m.id===room.viewerId?'disabled':''} title="${esc(memberState(m))}"><span class="member-status-dot ${m.confirmed?'confirmed':''}"></span>${esc(m.name)}${m.id===room.viewerId?' · 当前':!m.joined?' · 加入':''}</button>`).join('')}</div>`;
 }
 return `<div class="top-members" aria-label="同行成员状态">${room.members.map(m=>`<button type="button" data-action="${m.id===room.viewerId?'view:mine':room.isOwner?`edit-member:${m.id}`:'view:overview'}" class="top-member-btn ${m.id===room.viewerId?'selected':''}" title="${esc(memberState(m))}"><span class="member-status-dot ${m.confirmed?'confirmed':''}"></span>${esc(m.name)}${m.id===room.viewerId?' · 你':''}</button>`).join('')}</div>`;
}
function destDatalist(){return `<datalist id="all-destinations">${ALL_DESTINATIONS.map(c=>`<option value="${esc(c)}"></option>`).join('')}</datalist>`;}
function encodeShare(r){
 const payload={t:r.title,d:r.destination,m:r.members.map(x=>({n:x.name,c:x.confirmed,o:x.profile?.origin,s:x.profile?.start,e:x.profile?.end,b:x.profile?.shareBudget?x.profile?.budget:null})),i:(r.ideas||[]).map(x=>x.title)};
 const bytes=new TextEncoder().encode(JSON.stringify(payload));
 let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
 return `${location.origin}${location.pathname}#share=${btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}`;
}
function decodeShare(hash){
 try{
  const raw=new URLSearchParams(hash.slice(1)).get('share');if(!raw)return null;
  const bin=atob(raw.replace(/-/g,'+').replace(/_/g,'/'));
  const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
 }catch{return null;}
}
const AIRLINE_NAMES={MF:'厦航',MU:'中国东航',CA:'中国国航',FM:'上航',CZ:'南航','3U':'川航',HU:'海航',ZH:'深航',SC:'山航',HO:'吉祥','9C':'春秋',EU:'成都航',KN:'联航',GS:'天津航',JD:'首都航',TV:'西藏航'};
const AIRLINE_LOGOS={
 MF:'<path fill="#008cd5" d="M19.486 15.138c-1.986.09-3.73-.665-2.761-2.572.967-1.908 5.715-4.1 7.275-4.797l-8.75-.003c-.3 0-.672-.05-.899.629-.169.506-.954 2.466-2.7 3.079-2.161.76-3.964-.483-6.711-2.658-1.024-.813-1.192-.886-2.182-.723-.508.082-1.61-.187-1.934-.263C.5 7.744 0 7.778 0 7.784c0 .037 1.99.325 5.833 3.074 1.462 1.046 4.068 3.083 6.779 4.261 2.93 1.273 7.183 1.953 11.077-.757l.013-.16c0 .072-2.228.886-4.216.936"/>',
 MU:'<g fill-rule="evenodd"><path fill="#1b1d80" d="M23.9617 9.228C23.9997 9.228 24.0347 9.253 23.9347 9.338 23.7797 9.462 23.4127 9.761 23.2467 9.893 23.1137 9.998 23.0197 10.036 22.8207 10.074 16.8228 10.992 11.5579 13.003 11.5579 15.031 11.5579 16.1039 14.7008 17.2549 17.7968 18.0429 17.8768 18.0649 17.8998 18.0909 17.9228 18.1319L18.0878 18.4219C18.1198 18.4789 18.1228 18.5569 18.0278 18.5459 12.3678 17.8389 7.1449 16.9829 7.1449 14.481 7.1449 14.251 7.1609 14.021 7.2249 13.791 7.9349 11.25 15.5788 9.459 23.4777 9.239Q23.7207 9.232 23.9617 9.228"/><path fill="#df0011" d="M14.7818 21.6159H9.6039C6.3239 21.6159 3.05 19.5859 .002 10.976L0 10.975H2.572C3.155 10.975 3.416 10.72 3.602 10.485 5.0399 8.503 8.2319 4.1051 8.6119 3.5901 9.3269 2.6231 9.7259 2.3841 11.5719 2.3841H22.2347C22.4607 2.3841 22.3947 2.5001 22.2197 2.5541 14.4068 4.6701 8.1479 9.176 7.2099 13.83 6.5699 17.0199 10.6369 20.4599 14.7398 21.4889 14.9278 21.5359 14.8538 21.6159 14.7798 21.6159"/></g>',
 CA:'<path fill="#ed1c24" fill-rule="evenodd" d="M1.84 8.688a1.114 1.114 0 0 1 1.158.912v7.116a3.617 3.617 0 0 0 3.633 3.642c1.98 0 3.604-1.623 3.633-3.642v-5.13c-.038-3.909 3.127-7.08 7.024-7.116A5.785 5.785 0 0 0 22.904 0c-1.413 1.077-3.213 1.758-5.121 1.74-.379.018-.34.042-.66 0h.08c-5.469 0-9.803 4.374-9.827 9.846v4.8-.081c-.004.039-.004.039 0 .081-.004.489-.43.915-.99.909-.493.006-.922-.423-.91-.909-.009-.042-.009-.045 0-.081V9.684c-.008-.669-.521-1.182-1.154-1.158a.765.765 0 0 1 .744-.663c.138 0 .255.027.33.084.159.036.339.066.495.081 1.035-.018 1.848-.834 1.818-1.821.033-.039.03-.06 0-.081-.387.528-1.044.876-1.818.909-.096-.069-.282-.066-.414-.084a1.61 1.61 0 0 0-1.57 1.572h-2.81v.165h.827zm15.448-.909a3.775 3.775 0 0 0-3.801 3.807v-.081 5.958c-.015 2.937-2.352 5.298-5.286 5.295-2.034 0-3.816-1.182-4.707-2.898a4.44 4.44 0 0 0 3.138 1.242c2.4.021 4.365-1.95 4.377-4.386v-5.13c-.01-3.483 2.808-6.303 6.279-6.288h-.165a6.94 6.94 0 0 0 4.79-1.986c-.194 2.481-2.27 4.449-4.79 4.47zm-.91 5.544a.93.93 0 0 1 .91-.993.917.917 0 0 1 .909.993c.039.078.018.186 0 .249a.46.46 0 0 1-.495.333c-.22.024-.424-.18-.415-.414-.009-.081.003-.138 0-.168v-.081c-.057.219-.096.414-.084.579-.012.951.726 1.692 1.653 1.656.645.036 1.215-.354 1.488-.909.225-.423.363-.93.33-1.491.033-1.761-1.41-3.21-3.219-3.228a3.273 3.273 0 0 0-3.222 3.228v4.386a6.025 6.025 0 0 1-6.03 6.042 5.5 5.5 0 0 1-1.32-.165h-.087c.84.399 1.821.636 2.892.663 3.654-.027 6.645-3.021 6.606-6.702v-4.059z"/>'
};
function airlineTailfin(flightNo){
 const raw=String(flightNo||'').trim().toUpperCase(),code=raw.match(/^([A-Z0-9]{2})/)?.[1]||'';
 const name=AIRLINE_NAMES[code]||code||'航班';
 const logo=AIRLINE_LOGOS[code]||'';
 const label=raw?(AIRLINE_NAMES[code]?`${name} ${raw}`:raw):name;
 const fin=logo
  ? `<path d="M3.5 22 L14 2.5 C15.2 1.2 16.8 1.2 18.8 1.2 L28.5 1.2 L23.5 22 Z" fill="#FFFFFF" stroke="#CFE0F4" stroke-width="1"/><g transform="translate(11.2 5.8) scale(0.52)">${logo}</g>`
  : `<path d="M3.5 22 L14 2.5 C15.2 1.2 16.8 1.2 18.8 1.2 L28.5 1.2 L23.5 22 Z" fill="#E8F2FC" stroke="#BBD6F2" stroke-width="1"/><path d="M11 15.5 Q17.5 10.5 24.5 8.5" fill="none" stroke="#60A5FA" stroke-width="1.7" stroke-linecap="round"/><path d="M14.5 19 Q19 16 23 14.5" fill="none" stroke="#93C5FD" stroke-width="1.3" stroke-linecap="round"/>`;
 return `<span class="tailfin-badge" title="${esc(label)}"><svg class="tailfin-svg" viewBox="0 0 32 24" aria-hidden="true">${fin}</svg><span class="tailfin-text"><strong>${esc(name)}</strong>${raw?`<small>${esc(raw)}</small>`:''}</span></span>`;
}
function pilotBearMark(){return `<span class="brand-bear" aria-hidden="true"><svg viewBox="0 0 36 36" fill="none"><circle cx="18" cy="18" r="17" fill="#E6F4FF" stroke="#BAE0FF"/><circle cx="11" cy="11" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.8"/><circle cx="25" cy="11" r="4" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.8"/><ellipse cx="18" cy="19" rx="10.5" ry="9.2" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.8"/><rect x="10.5" y="12" width="6.5" height="4.4" rx="2.2" fill="#38BDF8" stroke="#1E293B" stroke-width="1.5"/><rect x="19" y="12" width="6.5" height="4.4" rx="2.2" fill="#38BDF8" stroke="#1E293B" stroke-width="1.5"/><line x1="17" y1="14.2" x2="19" y2="14.2" stroke="#1E293B" stroke-width="1.5"/><circle cx="14.5" cy="19.8" r="1.2" fill="#1E293B"/><circle cx="21.5" cy="19.8" r="1.2" fill="#1E293B"/><path d="M16.5 22 Q18 23.4 19.5 22" stroke="#1E293B" stroke-width="1.5" stroke-linecap="round"/><path d="M10 26.8 Q18 29.8 26 26.8" stroke="#F97316" stroke-width="3.2" stroke-linecap="round"/></svg></span>`;}
function brandLogo(){return `<a class="brand" href="${transport.home}" data-action="new-trip">${pilotBearMark()}<span class="brand-wordmark">一起<span>去玩</span></span></a>`;}
function topbar(){
 const task=room?nextTask(room):null;
 const subbar=room?`<div class="workspace-subbar"><div class="workspace-subbar-inner"><nav class="top-nav" aria-label="一级主导航">${nav()}</nav><div class="subbar-right"><span class="stage-chip ${task.tone}"><span class="state-dot ${task.tone==='good'?'live':''}"></span>${esc(stageNames[room.stage]||room.stage)}</span></div></div></div>`:'';
 return `<div class="top-shell"><header class="topbar"><div class="top-left">${brandLogo()}${room?`<span class="top-divider" aria-hidden="true"></span><div class="top-trip-meta"><span class="top-trip-dest">${esc(room.destination)}</span><span class="top-trip-sub">${room.members.length} 位同行</span></div>`:''}</div><div class="top-right">${topMembersBar()}${room?btn(`${icon('link')} 分享给朋友`,'share-trip','secondary'):''}${room?btn(`${icon('plus')} 新建`,'new-trip','text'):''}${room?btn(`${avatar(me(),room.members.indexOf(me()))}<strong>${esc(me().name)}</strong>`,`view:mine`,'identity','',`aria-label="${esc(me().name)}"`):''}</div></header>${subbar}</div>`;
}
function landing(){
 const sampleFlights=[
  {flight:'MF8421',route:'福州 → 成都',time:'周五晚 19:20 → 22:15'},
  {flight:'MU5415',route:'上海 → 成都',time:'周五晚 20:05 → 23:20'},
  {flight:'CA4112',route:'北京 → 成都',time:'周六早 08:15 → 11:25'}
 ];
 const visitorOnly=!transport.isShowcase&&Boolean(config?.accessRequired&&!config?.accessGranted);
 const organizerReady=!transport.isShowcase&&Boolean(config?.accessRequired&&config?.accessGranted);
 const rightCard=visitorOnly
  ? `<section class="create-card visitor-card"><div class="panel-title"><h2>凭邀请加入旅行</h2>${pill('访客入口','good')}</div><p class="lead">收到朋友发来的一次性邀请链接后，直接打开即可进入同一房间填写你的条件，无需口令或 Key。</p>${recent.length?`<div class="visitor-recent"><span>继续本机已加入的旅行</span><div class="inline-actions">${recent.slice(0,3).map(r=>`<a class="button secondary" href="${esc(transport.urlFor(r.path))}">${esc(r.title)} · ${esc(r.name)} →</a>`).join('')}</div></div>`:''}<div class="visitor-hint"><strong>你是发起人？</strong><p>请通过你的专属访问链接打开本页；会话验证通过后，即可直接在此新建旅行并生成邀请链接。</p></div></section>`
  : `<section class="create-card"><div class="panel-title"><h2>新建旅行</h2>${organizerReady?pill('发起人会话已就绪','good'):''}</div><form id="quick-create-form"><label class="field"><span>目的地</span><input type="text" name="destination" list="all-destinations" class="dest-input-lg" placeholder="输入中国或全球任意城市" required maxlength="20" autocomplete="off"></label><div class="dest-picks">${QUICK_PICKS.map(c=>`<button type="button" data-action="pick-dest:${esc(c)}">${esc(c)}</button>`).join('')}</div><div class="form-grid">${field('称呼','name','我','text','required maxlength="20"')}${select('人数','count',2,[[1,'1 人'],[2,'2 人'],[3,'3 人'],[4,'4 人'],[5,'5 人'],[6,'6 人'],[7,'7 人'],[8,'8 人'],[9,'9 人'],[10,'10 人']])}</div><input type="hidden" name="arrangement" value="shared"><input type="hidden" name="dataMode" value="${isProduction()?'live':(!transport.isShowcase&&config?.liveEnabled?startMode:'simulation')}"><input type="hidden" name="arrivalMode" value="independent"><button type="submit" class="primary full">发起旅行 →</button></form></section>`;
 return `${topbar()}${destDatalist()}<section class="hero-stage"><div class="hero-stage-inner">
  <div class="hero-copy">
   <div class="sky-hero-card">
    <div class="sky-hero-text">
     <h1>各自出发，<span>一起去玩</span></h1>
    </div>
    <div class="sky-hero-art" aria-hidden="true">
     <svg viewBox="0 0 220 124" fill="none"><path d="M8 118 Q76 66 150 48" stroke="#229EFF" stroke-width="6" stroke-linecap="round" opacity="0.28"/><path d="M30 120 Q92 76 154 54" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" opacity="0.9"/><path d="M52 122 Q106 86 158 60" stroke="#0EA5E9" stroke-width="3" stroke-linecap="round" opacity="0.55"/><circle cx="182" cy="32" r="10" fill="#229EFF" opacity="0.18"/><circle cx="182" cy="32" r="5" fill="#229EFF"/><path d="M144 46 L160 40 L153 53 L150 48 Z" fill="#FFFFFF" stroke="#0284C7" stroke-width="1.4"/></svg>
    </div>
   </div>
   <section class="panel flight-board-card" aria-label="示例航班">
    <div class="panel-title"><h2>同伴出发航班</h2><span class="pill">示例航班</span></div>
    <div class="flight-board-list">${sampleFlights.map(f=>`<div class="flight-board-row"><div class="fb-airline">${airlineTailfin(f.flight)}</div><div class="fb-route"><strong>${esc(f.route)}</strong></div><div class="fb-time"><span>${esc(f.time)}</span></div></div>`).join('')}</div>
   </section>
   ${recent.length&&!visitorOnly?`<div class="hero-recent"><span>继续最近的旅行</span><div>${recent.slice(0,4).map(r=>`<a href="${esc(transport.urlFor(r.path))}">${esc(r.title)} · ${esc(r.name)} →</a>`).join('')}</div></div>`:''}
  </div>
  ${rightCard}
 </div></section>`;
}
function showStartReview(){
 const state=intakeState('landing'),s=state.draft.setup,target=$('#start-review');if(!target)return;
 startReview=true;target.hidden=false;target.className='panel intake-review';
 const next=nextQuestion(state.draft);
 target.innerHTML=`<p class="eyebrow">先定一张旅行桌，接着核对你的条件</p><h2>这是我们目前聊到的。</h2><p class="caption">${next.key==='ready'?'基本想法已整理。下一步展开个人条件，核对后才生效。':esc(next.text)} 未提到的表单值只是建议，请在下一步修改确认。朋友的条件不会由这段对话自动确认。</p><form id="create-form">${field('怎么称呼你','name',s.name||'我','text','required maxlength="20"')}<div class="form-grid">${select('一共几位出行','count',s.count||2,[[1,'1 人'],[2,'2 人'],[3,'3 人'],[4,'4 人'],[5,'5 人'],[6,'6 人'],[7,'7 人'],[8,'8 人'],[9,'9 人'],[10,'10 人']])}${select('先讨论哪个地方','destination',s.destination||state.draft.requirements.destinations?.[0]||'上海',[['上海','上海'],['成都','成都'],['杭州','杭州'],['厦门','厦门']])}</div>${select('谁来先整理','arrangement',s.arrangement||'shared',[['organizer','我先帮大家整理，再分别确认'],['shared','大家分别说自己的想法']])}<input type="hidden" name="dataMode" value="${isProduction()?'live':(!transport.isShowcase&&config?.liveEnabled?startMode:'simulation')}"><input type="hidden" name="arrivalMode" value="independent"><button type="submit" class="primary full">创建旅行，核对我的条件 →</button></form>`;
}
function fillProfileDraft(draft,turns=[]){
 const form=$('#profile-form');if(!form)return;
 for(const [k,v] of Object.entries(draft.requirements||{})){if(k==='destinations'){for(const x of form.querySelectorAll('[name=destination]'))x.checked=v.includes(x.value);continue;}const input=form.elements.namedItem(k);if(!input)continue;if(input.type==='checkbox')input.checked=v;else input.value=Array.isArray(v)?v.join('、'):v??'';if(k==='budget')form.elements.namedItem('budgetMode').value=v===null?'open':'cap';}
 if(draft.setup?.name)form.elements.namedItem('name').value=draft.setup.name;
 const original=turns.filter(t=>t.role==='user').map(t=>t.text).join('\n');if(original)form.elements.namedItem('brief').value=original.slice(-3000);
 const pd=$('#profile-details');if(pd&&'open' in pd)pd.open=true;dirty=true;
}
function mountConversations(){
 if($('#landing-intake'))mountIntake($('#landing-intake'),{key:'landing',live:!transport.isShowcase&&config?.liveEnabled&&startMode==='live'&&(!config.accessRequired||config.accessGranted),request,onDirty:v=>{dirty=v;},onApply:()=>{showStartReview();$('#start-review').scrollIntoView({behavior:'smooth',block:'start'});}});
 if(startReview&&$('#start-review'))showStartReview();
 const root=$('#member-intake');if(root){const m=room.members.find(m=>m.id===root.dataset.member),own=m.id===room.viewerId,key=`${room.id}:${room.viewerId}:${m.id}`;
  const initial={setup:{destination:room.destination},requirements:m.confirmed&&own?m.profile:{destinations:[room.destination]}};
  const saved=own&&m.conversation?{...m.conversation,...(m.conversation.profileRevision!==(m.profileRevision||0)?{draft:initial,profileRevision:m.profileRevision}: {})}:undefined;
  mountIntake(root,{key,personal:true,reviewedAt:own&&m.confirmed?m.confirmedAt:0,destination:room.destination,subjectName:own?'':m.name,initial,saved,live:isLive()&&own,judge:transport.judgeLive===true&&own,request,
   sendTurn:own?async(text,state)=>request(`/api/v4/trips/${room.id}/conversation`,{method:'POST',data:{text,chatRevision:state.revision||0,profileRevision:m.profileRevision||0}}):undefined,
   onSaved:updated=>{room=updated;if($('#shared-brief'))$('#shared-brief').innerHTML=sharedBrief();},onDirty:v=>{dirty=v||profileEditing;},
   onApply:(draft,turns)=>{fillProfileDraft(draft,turns);$('#profile-details').scrollIntoView({behavior:'smooth',block:'start'});toast('请核对条件；确认后才分享给同行者');}});
 }
}
function sharedBrief(){const confirmed=room.members.filter(m=>m.confirmed).length;return `<div class="shared-title"><div><h2>${esc(room.destination)}</h2><p>${confirmed} / ${room.members.length} 已确认</p></div>${btn('看方案 →','view:plan','primary')}</div><div class="shared-people">${room.members.map((m,i)=>`<article>${avatar(m,i)}<div><strong>${esc(m.name)}${m.id===room.viewerId?' · 你':''}</strong><span>${memberState(m)}</span>${m.confirmed?`<p>${esc(m.profile.origin)} · ${esc(m.profile.start.slice(5))}—${esc(m.profile.end.slice(5))}</p><p class="shared-money">${m.profile.budget!==null?money(m.profile.budget):m.id===room.viewerId?'先估价':'保密'}</p>`:`<p>待填写</p>`}</div></article>`).join('')}</div>`;}
function mine(){return `<div class="desk-switch"><button type="button" data-action="desk:chat" class="${deskPane==='chat'?'selected':''}">我的对话</button><button type="button" data-action="desk:shared" class="${deskPane==='shared'?'selected':''}">共同旅行 <small>${room.members.filter(m=>m.confirmed).length}/${room.members.length}</small></button></div><div class="personal-desk" data-pane="${deskPane}"><div class="personal-column">${personalPane()}</div><aside id="shared-brief">${sharedBrief()}</aside></div>`;}
function join(){return `${topbar()}<main class="join-wrap"><section class="panel"><p class="eyebrow">一份旅行邀请</p><h1>${esc(inviteInfo?.title||(joinError?'这份邀请目前无法使用':'正在读取邀请'))}</h1>${inviteInfo?`<p class="lead">${esc(inviteInfo.host)} 邀请你一起去${esc(inviteInfo.destination)}。<br>你可以独立填写条件、选择方案和授权，无需输入口令或 Key。</p><form id="join-form">${field('你的称呼','name',inviteInfo.invitedName,'text','required maxlength="20"')}<button class="primary full" type="submit">领取邀请，填写我的想法 ${icon('arrow')}</button></form><p class="caption">邀请只能领取一次。由你核对个人条件；只有你明确授予的代办范围才可由组织者继续处理。</p>`:joinError?`${note(esc(joinError),'warm')}<p class="caption">如果你之前已在这台设备领取过，可回到首页继续最近的旅行；否则请让发起人在房间「想法 → 邀请同行」重新添加你并发送新的一次性邀请链接（无需口令或 Key）。</p><div class="inline-actions"><a class="button secondary" href="${transport.home}">回到首页</a></div>`:note(esc(lastError||'正在核对邀请链接…'))}</section></main>`;}
function routeRibbon(){const cities=[...new Set(room.members.filter(m=>m.confirmed).map(m=>m.profile.origin))];return `<div class="route-ribbon"><div class="origins">${cities.map((c,i)=>`<span><i class="dot color-${i}"></i>${esc(c)}</span>`).join('')}<small>${room.members.length} 人的出发地</small></div><div class="ribbon-lines"><svg viewBox="0 0 240 80" preserveAspectRatio="none" aria-hidden="true">${cities.map((_,i)=>`<path class="line-${i%3}" d="M0 ${15+i*50/Math.max(1,cities.length-1)}C100 ${15+i*50/Math.max(1,cities.length-1)} 110 40 240 40"/>`).join('')}</svg></div><div class="arrival"><small>在这里相聚</small><strong>${esc(room.destination)}</strong><span>${room.plan?`${room.plan.start.slice(5).replace('-','.')} — ${room.plan.end.slice(5).replace('-','.')}`:'日期等大家一起确认'}</span></div></div>`;}
function memberState(m){if(!m.joined)return m.draftedBy?'已有草稿 · 等本人加入':'等待加入';if(!m.confirmed)return '等待核对条件';if(m.consent&&m.consent.planVersion===room.plan?.version)return m.consent.byId&&m.consent.byId!==m.id?'组织者按授权代确认':'已确认委托';return m.proposal?'有修改建议待核对':'条件已确认';}
function members(){return `<div class="member-list">${room.members.map((m,i)=>`<div class="member-row">${avatar(m,i)}<div><strong>${esc(m.name)} ${m.id===room.viewerId?'<small>你</small>':''}</strong><span>${memberState(m)}</span></div>${m.consent?icon('check'):''}</div>`).join('')}</div>`;}
function nextLine(){if(room.stage==='collecting')return room.readyErrors[0]||'条件已收齐，可以一起看方案。';if(room.stage==='awaiting-consent')return '等 '+room.members.filter(m=>!m.consent).map(m=>m.name).join('、')+' 确认本人委托。';if(room.stage==='needs-decision')return room.changeReason||'先处理当前清单，再重新安排。';if(room.stage==='watching')return isLive()?'每30分钟复查真实候选；完整核价前不准备订单。':'每 15 秒检查一次合成行情，服务运行时关闭页面也会继续。';if(room.stage==='orders')return '每个人核对自己的交通；共同住宿由发起人先付，费用按人数分摊。';if(room.stage==='completed')return '模拟预订已完成。各人的交通、集合和日程都在出行清单中。';return '当前进度已保存，所有成员看到同一份安排。';}

function ideaTabs(){return `<div class="idea-tabs" aria-label="想法页面">${btn('我的条件','view:mine',view==='mine'?'selected':'')}${btn('共同愿望','view:team',view==='team'?'selected':'')}</div>`;}
function renderInkRoutes(dest, items){
 const palette=['#2d52d4','#15756a','#b55a2c','#6b53a8','#2c7b96','#b04a6b'];
 const shown=items.slice(0,6), extra=items.length-shown.length;
 const destX=360, destY=116;
 const routes=shown.map((item,i)=>{
  const n=shown.length;
  const y=n===1?destY:Math.round(38+i*(152/(n-1)));
  const x=44+(i%2)*8;
  const col=palette[i%palette.length];
  const pathId=`ink-r-${i}`;
  const d=`M${x} ${y} C ${Math.round(x+128)} ${y}, ${Math.round(destX-128)} ${destY}, ${destX} ${destY}`;
  const dur=(2.8+i*0.35).toFixed(2);
  const label=item.label&&item.label.length>3?item.label.slice(0,3):item.label;
  return `<g class="ink-route-g" style="--d:${i*80}ms">
   <path id="${pathId}" class="ink-line-base" d="${d}" stroke="${col}"/>
   <path class="ink-line-flow" d="${d}" stroke="${col}"/>
   <rect width="7" height="3" rx="1.5" fill="${col}" opacity="0.9">
    <animateMotion dur="${dur}s" repeatCount="indefinite" rotate="auto" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1"><mpath href="#${pathId}"/></animateMotion>
   </rect>
   <rect x="${x-4}" y="${y-4}" width="8" height="8" rx="2.5" fill="${col}"/>
   ${label?`<text x="${x}" y="${y-11}" text-anchor="middle" font-size="11.5" font-weight="500" fill="#485e6e">${esc(label)}</text>`:''}
  </g>`;
 }).join('');
 return `<div class="cover-ink-map" aria-label="${esc(dest)}水墨路线图">
  <svg viewBox="0 0 440 232" role="img" aria-label="${esc(dest)}汇合路线">
   <defs>
    <linearGradient id="ink-m1" x1="0%" y1="0%" x2="0%" y2="100%">
     <stop offset="0%" stop-color="#4e7480" stop-opacity="0.18"/>
     <stop offset="100%" stop-color="#4e7480" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="ink-m2" x1="0%" y1="0%" x2="0%" y2="100%">
     <stop offset="0%" stop-color="#15756a" stop-opacity="0.17"/>
     <stop offset="100%" stop-color="#15756a" stop-opacity="0.01"/>
    </linearGradient>
    <filter id="ink-blur" x="-10%" y="-10%" width="120%" height="120%">
     <feGaussianBlur stdDeviation="3.5"/>
    </filter>
   </defs>
   <rect width="440" height="232" rx="18" fill="#fbfdfd"/>
   <!-- Soft ink-wash mountains only (清爽远山，无杂乱线条) -->
   <path d="M-10 206 C 64 140, 134 136, 206 168 C 270 194, 322 118, 390 136 C 418 144, 434 128, 450 138 L 450 240 L -10 240 Z" fill="url(#ink-m1)" filter="url(#ink-blur)"/>
   <path d="M124 236 C 202 174, 272 168, 342 192 C 386 208, 416 178, 450 188 L 450 240 L 124 240 Z" fill="url(#ink-m2)"/>
   <!-- Distant ink birds -->
   <path d="M278 56 q 5 -4 10 0 q 5 -4 10 0" fill="none" stroke="#485e6e" stroke-opacity="0.3" stroke-width="1.2" stroke-linecap="round"/>
   <path d="M304 68 q 3.5 -3 7 0 q 3.5 -3 7 0" fill="none" stroke="#485e6e" stroke-opacity="0.22" stroke-width="1.1" stroke-linecap="round"/>
   <!-- Converging routes -->
   ${routes}
   <!-- Clean destination marker -->
   <rect x="${destX-5}" y="${destY-5}" width="10" height="10" rx="3" fill="#15756a" transform="rotate(45 ${destX} ${destY})"/>
   <text x="${destX}" y="${destY+34}" text-anchor="middle" font-size="18" font-weight="700" fill="#15756a" font-family="Songti SC, STSong, Noto Serif SC, PingFang SC, serif">${esc(dest.slice(0,5))}</text>
   ${extra>0?`<text x="48" y="218" text-anchor="middle" font-size="11" font-weight="500" fill="#5d7382">+${extra} 位</text>`:''}
  </svg>
 </div>`;
}
function renderCoverMap(r){
 return renderInkRoutes(r.destination, r.members.map(m=>({label:m.confirmed&&m.profile?.origin?m.profile.origin:m.name})));
}
function shortDateRange(s,e){return `${s.slice(5).replace('-','.')}–${e.slice(5).replace('-','.')}`;}
function companionFlightsCard(p){
 if(p&&p.members?.length){
  return `<section class="panel flight-board-card"><div class="panel-title"><h2>同伴出发航班</h2><span class="pill good">${p.members.length} 班汇合 · v${p.version}</span></div><div class="flight-board-list">${p.members.map(m=>`<div class="flight-board-row"><div class="fb-airline">${airlineTailfin(m.out?.flight)}</div><div class="fb-route"><strong>${esc(m.out?.from||'—')} → ${esc(m.out?.to||room.destination)}</strong><small>${esc(m.name)}${m.id===room.viewerId?' · 你':''}</small></div><div class="fb-time"><span>${stamp(m.out?.startAt).split(' ')[0]} ${hm(m.out?.startAt)} → ${hm(m.out?.endAt)}</span><b>${money(m.out?.price)}</b></div></div>`).join('')}</div></section>`;
 }
 const rows=room.members.map(m=>`<div class="flight-board-row is-pending"><div class="fb-airline">${airlineTailfin('')}</div><div class="fb-route"><strong>${m.confirmed?`${esc(m.profile.origin)} → ${esc(room.destination)}`:'出发地待填写'}</strong><small>${esc(m.name)}${m.id===room.viewerId?' · 你':''}</small></div><div class="fb-time"><span>${m.confirmed?shortDateRange(m.profile.start,m.profile.end):memberState(m)}</span></div></div>`).join('');
 return `<section class="panel flight-board-card"><div class="panel-title"><h2>同伴出发状态</h2>${btn('生成方案查航班 →','view:plan','text')}</div><div class="flight-board-list">${rows}</div></section>`;
}
function overview(){
 const task=nextTask(room), progress=journeyProgress(room), doneCount=progress.filter(x=>x.done).length, pct=Math.round((doneCount/progress.length)*100);
 const p=room.batch?.plan||(room.plan?.conditionVersion===room.conditionVersion?(room.watch?.quote||room.plan):null);
 const confirmedCount=room.members.filter(m=>m.confirmed).length;
 const firstConfirmed=room.members.find(m=>m.confirmed);
 const dates=p?shortDateRange(p.start,p.end):(firstConfirmed?shortDateRange(firstConfirmed.profile.start,firstConfirmed.profile.end):'');
 const budgetAvg=p&&shownCost(p)?money(shownCost(p)/Math.max(1,p.members.length)):(()=>{const own=me()?.confirmed&&me()?.profile?.budget;if(own)return money(own);const bs=room.members.filter(m=>m.confirmed&&m.profile.budget).map(m=>m.profile.budget);return bs.length?money(bs.reduce((a,b)=>a+b,0)/bs.length):'';})();
 const pendingIdeas=room.ideas.filter(i=>!i.votes[room.viewerId]).length;
 return `<section class="trip-cover"><div class="cover-copy"><span class="journal-stamp">${dates||'待定日期'}${p?` · ${p.nights} 晚`:''}</span><h1>${esc(room.destination)}</h1><div class="cover-origins">${room.members.map((m,i)=>`<span>${avatar(m,i)}${esc(m.confirmed?m.profile.origin:m.name)}</span>`).join('')}</div><div class="cover-actions">${btn(esc(task.label)+icon('arrow'),`view:${task.view}`,'primary')}${btn(`${icon('link')} 分享给朋友`,'share-trip','secondary')}${btn('导出 PDF','export-pdf','text')}</div></div>${renderCoverMap(room)}</section>
 <section class="summary-strip">
  <div class="sum-cell"><span>时间</span>${dates?`<strong class="sum-date">${dates}</strong>`:btn('去选日期 →','view:mine','text')}</div>
  <div class="sum-cell"><span>人均预算</span>${budgetAvg?`<strong class="sum-money">${budgetAvg}</strong>`:btn('去填预算 →','view:mine','text')}</div>
  <div class="sum-cell"><span>确认进度</span><div class="sum-prog"><strong>${confirmedCount}/${room.members.length}</strong><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div></div></div>
 </section>
 ${companionFlightsCard(p)}
 <div class="overview-grid"><div class="overview-primary"><section class="panel companion-panel"><div class="panel-title"><h2>同行人</h2>${pill(`${confirmedCount}/${room.members.length}`,'good')}</div><div class="companions">${room.members.map((m,i)=>`<article class="companion"><div class="companion-person">${avatar(m,i)}<div><strong>${esc(m.name)}${m.id===room.viewerId?'<small>你</small>':''}</strong><span>${m.confirmed?esc(m.profile.origin):'未填'}</span></div><span class="member-dot ${m.confirmed?'confirmed':''}"></span></div><div class="companion-details"><span>时间<strong class="val-date">${m.confirmed?shortDateRange(m.profile.start,m.profile.end):'—'}</strong></span><span>预算<strong class="val-money">${m.id!==room.viewerId&&!m.profile.shareBudget?'保密':m.profile.budget===null?'待估':money(m.profile.budget)}</strong></span></div>${m.id===room.viewerId?btn('修改','view:mine','text'):room.isOwner?btn(m.confirmed?'建议':'代填',`edit-member:${m.id}`,'text'):''}</article>`).join('')}</div></section></div>
 <aside class="overview-aside"><section class="panel"><div class="panel-title"><h2>愿望</h2>${btn('添加','view:team','text')}</div>${room.ideas.length?`<div class="wish-preview">${room.ideas.slice(0,4).map(i=>{const voted=Object.values(i.votes).filter(v=>v&&v!=='pending').length;const wp=Math.round((voted/Math.max(1,room.members.length))*100);return `<div><span class="wish-dot"></span><div><strong>${esc(i.title)}</strong><div class="wish-bar"><span style="width:${wp}%"></span></div><p>${voted}/${room.members.length} 表态</p></div>${Object.values(i.votes).includes('must')?pill('必去','warm'):''}</div>`;}).join('')}</div>`:`<div class="quick-wish-bar">${quickWishesFor(room.destination).slice(0,4).map(w=>`<button type="button" data-action="quick-wish:${esc(w)}">+ ${esc(w)}</button>`).join('')}</div>`}${pendingIdeas?note(`${pendingIdeas} 项待表态`,'warm'):''}</section>
 <section class="panel agreement-card"><div class="panel-title"><h2>${p?'方案 v'+p.version:'方案'}</h2>${p?btn('对比','view:plan','text'):''}</div>${p?`<div class="overview-price"><strong>${money(shownCost(p))}</strong><small>${p.rooms} 间 · ${p.nights} 晚 · 相聚 ${p.hours} 小时</small></div>${btn('盯价与核价','view:watch','primary full')}`:btn('生成方案','view:plan','primary full')}</section></aside></div>
 <section class="panel route-preview-panel"><div class="panel-title"><h2>${esc(room.destination)} 路线</h2>${btn('完整地图 '+icon('arrow'),'view:route','text')}</div><div class="route-preview-days">${summarizeDays(room).map(d=>`<button type="button" data-action="view:route" class="rp-day"><b>Day 0${d.dayNum}</b><strong>${esc(d.heading)}</strong><span>${esc(d.detail)}</span></button>`).join('')}</div></section>`;
}
function navBadge(key){
 if(!room)return '';
 if(key==='mine'){const c=room.members.filter(m=>m.confirmed).length;return `<span class="nav-badge">${c}/${room.members.length}</span>`;}
 if(key==='plan'&&room.stage==='needs-decision')return '<span class="nav-badge warm">待定</span>';
 if(key==='book'&&room.batch){const paid=room.batch.items.filter(i=>i.status==='paid').length;return `<span class="nav-badge">${paid}/${room.batch.items.length}</span>`;}
 return '';
}
function subTabs(){
 if(['mine','team'].includes(view)){
  const pending=room.ideas.filter(i=>!i.votes[room.viewerId]).length;
  return `<div class="sub-tabs" role="tablist" aria-label="想法二级导航">${btn('我的条件','view:mine',view==='mine'?'selected':'')}${btn(`大家的愿望${pending?` (${pending})`:''}`,'view:team',view==='team'?'selected':'')}</div>`;
 }
 if(['plan','route'].includes(view)){
  return `<div class="sub-tabs" role="tablist" aria-label="方案二级导航">${btn('方案对比','view:plan',view==='plan'?'selected':'')}${btn('AI 路线图','view:route',view==='route'?'selected':'')}</div>`;
 }
 if(['book','watch','handoff'].includes(view)){
  return `<div class="sub-tabs" role="tablist" aria-label="清单二级导航">${btn('预订清单','view:book',view==='book'?'selected':'')}${btn('委托跟进','view:watch',view==='watch'?'selected':'')}${btn('核价交接','view:handoff',view==='handoff'?'selected':'')}</div>`;
 }
 return '';
}
function routeView(){return renderAiItinerary(room,aiStyle,aiStop);}
function shell(){return `${topbar()}${destDatalist()}<div class="app-layout"><main class="main ${view==='overview'?'overview-main':'task-main'}">${subTabs()}<div id="sync-note">${lastError?note(esc(lastError)):''}</div>${liveProgress()}${({overview,mine,team,plan:plans,route:routeView,watch,handoff:()=>renderHandoff(room),book:booking}[view]||overview)()}<footer class="footer"><span id="connection">协作已连接</span><span>一起去玩</span></footer></main></div><nav class="mobile-nav" aria-label="手机导航">${nav(true)}</nav>`;}
function nav(mobile=false){return primaryTabs.map(([key,label,group])=>btn(`${icon(key)}<span>${label}</span>${mobile?'':navBadge(key)}`,`view:${key}`,group.includes(view)?'active':'',false,`aria-current="${group.includes(view)?'page':'false'}"`)).join('');}
function personalPane(){
 const m=room.isOwner&&editMemberId?room.members.find(x=>x.id===editMemberId)||me():me(),draft=m.id!==room.viewerId;
 const proposal=!draft&&m.proposal,p=proposal?.profile||(draft&&m.proposal?.profile)||m.profile;
 return (room.isOwner&&room.members.length>1?`<div class="member-editor-tabs" aria-label="切换成员">${room.members.map(x=>btn(`${esc(x.name)}${x.id===room.viewerId?'（我）':''}`,`edit-member:${x.id}`,x.id===m.id?'secondary selected':'secondary')).join('')}</div>`:'')+
 `<section class="panel conversation-panel"><div id="member-intake" data-member="${m.id}"></div></section>${proposal?note('收到修改建议，保存后生效','warm'):''}<section id="profile-details" class="panel profile-card"><div class="panel-title"><h2>${esc(m.name)}的条件</h2>${pill(draft?'草稿':m.confirmed?'已确认':'待确认',m.confirmed&&!draft?'good':'warm')}</div>
 <form id="profile-form"><input type="hidden" name="subjectId" value="${m.id}"><input type="hidden" name="profileRevision" value="${m.profileRevision||0}">
 <div class="form-grid">${field('称呼','name',proposal?.name||m.name,'text','required maxlength="20"')}${field('出发城市','origin',p.origin,'text','required maxlength="20"')}${field('出发日期','start',p.start,'date','required')}${field('返回日期','end',p.end,'date','required')}${field('最早起飞','earliest',p.earliest,'time','required')}${field('最晚落地','latest',p.latest,'time','required')}</div>
 <fieldset class="field"><legend>目的地</legend><div class="destination-checks">${[...new Set([room.destination,...(p.destinations||[]),'杭州','成都','上海','厦门'])].slice(0,6).map(d=>checkbox('destination',d,p.destinations.includes(d),`value="${esc(d)}"`)).join('')}</div></fieldset>
 <div class="form-grid">${select('预算方式','budgetMode',p.budget===null?'open':'cap',[['cap','预算上限'],['open','先估价']])}${field('预算金额（元）','budget',p.budget??'','number','min="1" max="1000000" placeholder="例如 3000"')}${select('交通付款','payer',p.payer||'self',[['self','自己付'],['organizer','发起人垫付']])}</div>
 <div class="checks">${checkbox('shareBudget','公开预算',p.shareBudget)}${checkbox('noRedEye','不坐红眼',p.noRedEye)}${checkbox('directOnly','只坐直飞',p.directOnly)}</div>
 <div class="form-grid">${field('想去','likes',(p.likes||[]).join('、'),'text','placeholder="景点或街区"')}${field('必去','musts',(p.musts||[]).join('、'),'text','placeholder="一定要去"')}${field('避开','avoids',(p.avoids||[]).join('、'),'text','placeholder="不想去"')}${field('节奏偏好','prefs',p.prefs,'text','maxlength="300"')}</div>
 <input type="hidden" name="brief" value="${esc(p.brief||'')}">
 ${!draft&&room.members.length>1&&m.id!==room.ownerId?`<div class="delegation-box">${checkbox('allowOrganizer',`授权 ${esc(room.members.find(x=>x.id===room.ownerId).name)} 在预算内代确认`,!!m.delegation)}${checkbox('delegateFlex','同伴调整到达时间时保留同意',m.delegation?.flexGroup)}${m.delegation?btn('撤销授权','delegation-revoke','text danger'):''}</div>`:''}
 <div class="form-actions"><button class="primary full" type="submit">${draft?(m.confirmed?'发送修改建议':'保存草稿'):(m.confirmed?'更新条件':'确认我的条件')} ${icon('check')}</button></div></form></section>
 ${room.isOwner?invites():''}`;
}
function invites(){if(transport.isShowcase)return showcaseInvites();const pending=room.members.filter(m=>!m.joined);return `<section class="panel"><div class="panel-title"><h2>邀请同行</h2>${pill(`${room.members.length}/10 人`)}</div>${pending.map(m=>{const link=`${config?.shareBase||location.origin}/join#invite=${m.inviteToken}`;return `<div class="invite-row"><strong>${esc(m.name)}</strong><div class="inline-actions">${btn('复制邀请',`copy:${m.id}`,'secondary')}${btn('撤销',`remove:${m.id}`,'text danger')}</div></div>`}).join('')}<form id="invite-form" class="inline-form">${field('添加朋友','name','','text','maxlength="20" placeholder="称呼" required')}<button class="secondary" type="submit" ${room.members.length>=10?'disabled':''}>${icon('plus')} 添加</button></form></section>`;}
function team(){
 const roomLabels={twin:'双床房（两人一间）',single:'每人一间独立房',assigned:'按房间自由分组',suite:'家庭 / 多人套房',homestay:'民宿整租 / 包栋',hostel:'青旅 / 经济拼房'};
 const arrivalLabels={independent:'各自到达，自由会合',together:'尽量同时抵达',staggered:'按班次分批接驳',carpool:'自驾 / 包车同行'};
 const splitLabels={nights:'按实际房晚分摊',equal:'全组均摊',room_diff:'按房型差价分摊',host_aa:'发起人垫付后 AA',self_book:'各自订各自付'};
 const suggestions=quickWishesFor(room.destination).filter(w=>!room.ideas.some(i=>i.title===w));
 return `<div class="team-grid">
  <div class="team-primary">
   <section class="panel"><div class="panel-title"><h2>大家的愿望</h2>${pill(`${room.ideas.length} 项`)}</div>
    <form id="idea-form" class="idea-quick-form"><div class="form-grid">${field('想去的地方 / 想吃的店','title','','text','required maxlength="100" placeholder="例如：火锅、老街、景点"')}${field('备注或链接（选填）','source','','text','maxlength="400" placeholder="攻略或补充"')}</div><button class="primary" type="submit">${icon('plus')} 加入愿望</button></form>
    ${suggestions.length?`<div class="quick-wish-section"><span class="quick-wish-label">${esc(room.destination)}热门，点一下直接加入</span><div class="quick-wish-bar">${suggestions.map(w=>`<button type="button" data-action="quick-wish:${esc(w)}">+ ${esc(w)}</button>`).join('')}</div></div>`:''}
    ${room.ideas.length?room.ideas.map(idea=>{const voted=Object.values(idea.votes).filter(v=>v&&v!=='pending').length;const wp=Math.round((voted/Math.max(1,room.members.length))*100);return `<article class="idea"><div class="idea-head"><h3>${esc(idea.title)}</h3>${Object.values(idea.votes).includes('must')?pill(idea.ready?'已落实':'必去',idea.ready?'good':'warm'):''}</div><div class="wish-bar"><span style="width:${wp}%"></span></div><div class="vote-summary">${room.members.map(m=>`<span>${esc(m.name)} · ${voteNames[idea.votes[m.id]||'pending']}</span>`).join('')}</div><div class="vote-buttons">${['must','like','neutral','avoid'].map(v=>btn(voteNames[v],`vote:${idea.id}:${v}`,idea.votes[room.viewerId]===v?'selected':'')).join('')}</div>${Object.values(idea.votes).includes('must')&&room.isOwner?`<div class="activity-ready">${btn(idea.ready?'改为待落实':'标记已落实',`activity:${idea.id}:${!idea.ready}`,'text')}</div>`:''}</article>`;}).join(''):''}
   </section>
  </div>
  <aside class="team-aside">
   <section class="panel"><div class="panel-title"><h2>共同设置</h2>${pill(room.isOwner?'可修改':'发起人管理')}</div>
    ${room.isOwner?`<form id="settings-form"><input type="hidden" name="settingsVersion" value="${room.settingsVersion||0}">${field('目的地','destination',room.destination,'text','list="all-destinations" required maxlength="20"')}${select('住宿方式','roomMode',room.roomMode,Object.entries(roomLabels))}${select('到达安排','arrivalMode',room.arrivalMode||'independent',Object.entries(arrivalLabels))}${select('房费分摊','splitMode',room.splitMode||'nights',Object.entries(splitLabels))}<div class="form-grid">${field('生活预留 / 人','reserve',room.reserve,'number','min="0" max="10000" required')}${field('相聚小时 ≥','minHours',room.minHours,'number','min="1" max="96" required')}</div><input type="hidden" name="maxWait" value="${room.maxWait}"><button class="secondary full" type="submit">保存设置</button></form>`:`<dl class="compact-dl"><div><dt>目的地</dt><dd>${esc(room.destination)}</dd></div><div><dt>住宿方式</dt><dd>${roomLabels[room.roomMode]||room.roomMode}</dd></div><div><dt>到达安排</dt><dd>${arrivalLabels[room.arrivalMode]||room.arrivalMode}</dd></div><div><dt>房费分摊</dt><dd>${splitLabels[room.splitMode]||room.splitMode}</dd></div><div><dt>生活预留</dt><dd>${money(room.reserve)} / 人</dd></div><div><dt>共同停留</dt><dd>≥ ${room.minHours} 小时</dd></div></dl>`}
    <div class="panel-bottom">${btn('去看共同方案 '+icon('arrow'),'view:plan','primary full')}</div>
   </section>
  </aside>
 </div>`;
}
function personCost(p){return p.members.map(m=>`<div><span>${esc(m.name)}</span><strong class="${m.over?'over':''}">${money(shownCost(m))}</strong>${m.over?'<small class="over">超预算</small>':''}</div>`).join('');}
function planNarrative(){const n=activeNarrative(room);if(n)return `<section class="note narrative-card"><strong>百炼共同方案解读</strong>${n.summary?`<p>${esc(n.summary)}</p>`:''}${n.questions.map(q=>`<p class="narrative-q">待决定：${esc(q)}</p>`).join('')}</section>`;if(isLive()&&room.narrative?.status==='error'&&room.narrative?.conditionVersion===room.conditionVersion&&(room.candidates?.length||room.plan))return note('百炼方案解读暂不可用：以下候选仍按飞猪真实查询与确定性规则计算，可直接比较、核价或继续跟进。','warm');return '';}
function plans(){const p=room.plan,hasBanner=Boolean((p&&room.changeReason)||room.batch?.needsReview),emptyLive=isLive()&&!room.candidates.length&&room.liveQuery?.outcome==='empty';const banner=hasBanner?`<section class="decision-banner" role="region" aria-label="条件变化"><strong><span class="state-dot"></span>${esc(room.changeReason||'条件已更新')}</strong>${btn((p?'重新生成':'生成方案')+icon('arrow'),'generate','primary',['queued','running'].includes(room.liveQuery?.status))}</section>`:'';return `${renderChangeComparison(room)}${banner}${room.readyErrors.length?note(room.readyErrors.map(esc).join('；'),'warm'):''}${room.planErrors.length?note(room.planErrors.map(esc).join('；'),'warm'):''}${room.candidates.length?`<div class="plan-options">${room.candidates.map(c=>{const mine=c.members.find(x=>x.id===room.viewerId)||c.members[0];const avg=shownCost(c)?shownCost(c)/Math.max(1,c.members.length):null;return `<article class="plan-card ${p?.id===c.id?'selected':''}"><span class="eyebrow">${esc(c.tag)}</span><h2>${esc(c.title)}</h2><p>${c.rooms} 间 ${c.nights} 晚 · ${c.hours} 小时相聚</p><div class="option-total"><span>我的费用</span><strong class="${mine?.over?'over':''}">${money(shownCost(mine))}</strong><small>人均约 ${money(avg)} · 全组 ${money(shownCost(c))}</small></div>${wishLine(c)}${conflictButton(c,p)}</article>`;}).join('')}</div>`:emptyLive?`<section class="panel action-hero-card"><div><h2>本轮未找到满足全部限制的真实机酒组合</h2><p>飞猪已正常返回结果，未用模拟数据替代。建议放宽起降时间、直飞/红眼限制或调整日期后重新查询。</p></div><div class="inline-actions">${btn('调整我的条件','view:mine','primary')}${btn('查看共同设置','view:team','secondary')}${btn('重新查询','generate','text',['queued','running'].includes(room.liveQuery?.status))}</div></section>`:`<section class="panel action-hero-card"><div><h2>${esc(room.destination)}方案</h2></div><div class="inline-actions">${btn('生成方案 '+icon('arrow'),'generate','primary')}${btn('AI 路线图','view:route','secondary')}${btn('导出 PDF','export-pdf','text')}</div></section>`}${planNarrative()}${p?planDetail(p):''}${p?`<div class="page-actions">${btn('导出 PDF','export-pdf','secondary')}${btn('AI 路线图 →','view:route','secondary')}${p.conditionVersion===room.conditionVersion?btn('设目标价盯价 →','view:watch','primary'):''}</div>`:''}`;}
function wishLine(plan){const w=placeWishes(room,plan);if(!w.items.length&&!w.late)return '';return `<ul class="wish-line">${w.items.map(x=>`<li class="${x.slot?'placed':'pending'}"><b>${x.kind==='must'?'必去':'想去'}</b> ${esc(x.title)} · ${x.slot?esc(x.slot):'待安排'}</li>`).join('')}${w.late?'<li class="placed"><b>别太早起</b> 上午 10 点后开始</li>':''}</ul>`;}
function conflictButton(c,p){if(p?.id===c.id)return btn('当前方案','choose:'+c.id,'secondary',true);const x=c.lockedConflicts||[];if(!x.length)return btn('提出这份方案',`choose:${c.id}`,'secondary');const blocked=x.some(i=>i.ownerId!==room.viewerId);return btn(blocked?'等付款人确认退订':'确认退订并提出这份方案',`choose-loss:${c.id}`,'primary',blocked);}
function renderMemberJourney(m,i,isMine=false){
 return `<article class="journey ${isMine?'journey-mine':''}"><div class="journey-head"><h3>${avatar(m,i)} ${esc(m.name)}${isMine?'<small>我</small>':''}</h3><div class="journey-head-right"><strong>${money(shownCost(m))}</strong>${isMine?btn(`${icon('bell')} 到达提醒`,`remind-flight:${m.id}`,'text'):''}</div></div>${['out','back'].map(d=>`<div class="flight"><span class="flight-kind">${d==='out'?'去':'回'}</span><div class="flight-carrier">${airlineTailfin(m[d]?.flight)}</div><div class="flight-leg"><div><strong>${hm(m[d].startAt)}</strong><small>${esc(m[d].from)} · ${stamp(m[d].startAt).split(' ')[0]}</small></div><div class="flight-track"><span>直达</span><i></i></div><div><strong>${hm(m[d].endAt)}</strong><small>${esc(m[d].to)}</small></div></div><b>${money(m[d].price)}</b></div>`).join('')}</article>`;
}
function planDetail(p){
 const mineIdx=Math.max(0,p.members.findIndex(x=>x.id===room.viewerId));
 const mine=p.members[mineIdx];
 const others=p.members.map((m,i)=>({m,i})).filter(x=>x.m.id!==mine.id);
 const myBudget=me()?.profile?.budget??null;
 const flightCost=mine.transport??((mine.out?.price||0)+(mine.back?.price||0));
 const hotelCost=mine.hotelShare??0;
 const remain=myBudget!==null?myBudget-flightCost-hotelCost:null;
 const avg=shownCost(p)?shownCost(p)/Math.max(1,p.members.length):null;
 return `<section class="panel plan-detail-clean">
  <div class="panel-title"><h2>${esc(p.title)}</h2><span class="pill good">${shortDateRange(p.start,p.end)} · ${p.nights} 晚</span></div>
  ${renderMemberJourney(mine,mineIdx,true)}
  <div class="budget-split">
   <div class="bs-item"><span>我的预算</span><strong>${myBudget!==null?money(myBudget):'未设上限'}</strong></div>
   <div class="bs-item"><span>机票</span><strong>${money(flightCost)}</strong></div>
   <div class="bs-item"><span>酒店分摊</span><strong>${money(hotelCost)}</strong></div>
   <div class="bs-item ${remain!==null&&remain<0?'is-over':'is-remain'}"><span>订完剩余</span><strong>${remain!==null?money(remain):'—'}</strong></div>
  </div>
  <div class="hotel-row">
   <div class="hotel-lead">
    <span class="hotel-badge" aria-hidden="true">${icon('hotel')}</span>
    <div><span class="section-label">共同住宿</span><h3>${esc(p.hotel.name)}</h3><p>${p.rooms} 间 · ${p.nights} 晚 · 人均 ${money(hotelCost)}</p></div>
   </div>
   <strong>${money(p.hotel.total)}</strong>
  </div>
  <div class="cost-overview-strip">
   <div><span>我的费用</span><strong>${money(shownCost(mine))}</strong></div>
   <div><span>人均约</span><strong>${money(avg)}</strong></div>
   <div><span>全组总计</span><strong>${money(shownCost(p))}</strong></div>
  </div>
  ${others.length?`<details class="others-toggle"><summary>查看其他 ${others.length} 位同行人行程与费用</summary><div class="journeys">${others.map(({m,i})=>renderMemberJourney(m,i,false)).join('')}</div></details>`:''}
  ${isLive()?liveEvidence(p):''}
 </section>`;
}
function cashSummary(p){return `<div class="cash-summary"><h3>每人费用</h3>${p.members.map(m=>{const cash=p.cash?.find(x=>x.id===m.id)?.amount??p.cash?.find(x=>x.id===m.id)?.estimateAmount;const paid=[...(room.retainedOrders||[]),...(room.batch?.items||[])].filter(i=>i.status==='paid'&&i.ownerId===m.id).reduce((n,i)=>n+i.amount,0);return `<div><strong>${esc(m.name)}</strong><span>个人合计 ${money(shownCost(m))}</span><span>已付 ${money(paid)}</span><span>待付 ${money(cash===null||cash===undefined?null:Math.max(0,cash-paid))}</span></div>`;}).join('')}</div>`;}
function watch(){const p=room.plan,w=room.watch;
 if(!p||p.conditionVersion!==room.conditionVersion)return `<section class="panel action-hero-card"><div><h2>委托跟进</h2></div>${btn('先选方案 →','view:plan','primary')}</section>`+(w?watchPanel(w):'');
 let body=`<section class="panel"><div class="panel-title"><h2>确认状态</h2>${pill(`方案 v${p.version}`)}</div>${members()}</section>`;
 if(room.readyErrors.length)return body+note(room.readyErrors.map(esc).join('；'),'warm')+btn('回到条件','view:mine','primary');
 const available=room.members.filter(m=>m.id===room.viewerId||(room.isOwner&&m.delegation));
 const m=available.find(x=>x.id===grantMemberId)||me(),c=m.consent,pm=p.members.find(x=>x.id===m.id),delegated=m.id!==room.viewerId;
 if(!room.batch){
  const deadline=c?.deadline||Math.min(Date.now()+48*3600000,Math.min(...p.members.map(x=>x.out.startAt))-3600000);
  body+=`<section class="panel">${available.length>1?`<div class="member-editor-tabs">${available.map(x=>btn(x.id===room.viewerId?'我的委托':`代${esc(x.name)}`,`grant-member:${x.id}`,x.id===m.id?'secondary selected':'secondary')).join('')}</div>`:''}<h2>${esc(m.name)}的委托</h2>
  <form id="consent-form"><input type="hidden" name="memberId" value="${m.id}"><input type="hidden" name="planVersion" value="${p.version}"><div class="form-grid">${select('触发方式','strategy',c?.strategy||'budget',[['budget','进入预算即准备'],['target','等待目标价']])}${field('预算上限（元）','cap',c?.cap??m.delegation?.cap??m.profile.budget??Math.ceil((shownCost(pm)??pm.knownSubtotal??0)+500),'number','min="1" required')}<div class="target-price">${field('目标价（元）','target',c?.target??Math.max(1,Math.min(m.delegation?.cap||m.profile.budget||Infinity,(shownCost(pm)??pm.knownSubtotal??0)-200)),'number','min="1" required')}</div>${select('满足后','action',c?.action||'prepare',[['prepare','准备清单'],['notify','仅提醒']])}${select('班次弹性','maxShift',c?.maxShift??30,delegated?[[0,'不变动'],[30,'±30 分钟']]:[[0,'不变动'],[30,'±30 分钟'],[60,'±1 小时'],[120,'±2 小时']])}${field('截止时间','deadline',dtInput(deadline),'datetime-local','required')}${m.id===room.ownerId?field('垫付上限（元）','advanceCap',c?.advanceCap??p.cash.find(x=>x.id===m.id)?.amount??p.cash.find(x=>x.id===m.id)?.estimateAmount??10000,'number','min="0" required'):''}</div>
  <div class="checks">${delegated?'':checkbox('hotelSwap','允许同级酒店替换',c?.hotelSwap)}${checkbox('flexGroup','同伴改期时保留同意',c?.flexGroup??(delegated?m.delegation.flexGroup:false))}${checkbox('accepted','确认以上范围',false,'required')}</div>
  <div class="form-actions"><button class="primary full" type="submit">${delegated?'代确认':c?'更新委托':'确认委托'} ${icon('check')}</button></div></form></section>`;
 }
 body+=cashSummary(p);
 return body+(w?watchPanel(w):'');
}
function watchPanel(w){const labels={watching:'持续跟进中','waiting-activity':'等待必去落实','waiting-data':'真实参考价跟进 · 待飞猪核价',ready:'条件已满足',paused:'已暂停（不发起复查）','needs-decision':'需重新确认',orders:'清单已准备',completed:'已完成',expired:'已截止（已停止复查）',stopped:'已停止'};
 const activeWatch=['watching','waiting-data','waiting-activity','ready'].includes(w.status);
 const watchSub=isLive()?(activeWatch?'复查已开启：每 30 分钟复查飞猪真实候选，仅在开启期间运行，不自动下单。':w.status==='paused'?'当前已暂停，不会调用外部查询；恢复后继续按周期复查。':'当前复查已停止，不会继续调用外部查询。'):'';
 return `<section class="panel watch-panel"><div class="watch-heading"><span class="watch-orbit">${icon('watch')}</span><div><h2>${labels[w.status]||w.status}</h2>${watchSub?`<p class="caption">${watchSub}</p>`:''}</div></div><div class="watch-facts"><div><span>检查次数</span><strong>${w.checks} 次</strong></div><div><span>最近更新</span><strong>${stamp(w.lastSuccessAt)}</strong></div><div><span>下次检查</span><strong class="countdown" data-time="${activeWatch?(w.nextCheckAt||''):''}">${activeWatch&&w.nextCheckAt?stamp(w.nextCheckAt):'未运行'}</strong></div></div>${w.error?note(esc(w.error),'warm'):''}${isLive()&&activeWatch?btn('立即复查','refresh-live','secondary',['queued','running'].includes(room.liveQuery?.status)):''}${w.status==='waiting-data'?`<div class="inline-actions">${btn('去核价交接 →','view:handoff','primary')}</div>`:''}${w.status==='expired'?`<div class="inline-actions">${btn('结束等待','end-wait','secondary')}</div>`:''}<div class="plan-costs watch-costs">${personCost(w.quote)}</div><div class="inline-actions">${activeWatch?btn('暂停','pause','secondary'):''}${w.status==='paused'&&w.pausedBy===room.viewerId?btn('恢复','resume','primary'):''}${!['completed','stopped'].includes(w.status)?btn('撤回委托','withdraw','text danger'):''}${room.batch?btn('预订清单 →','view:book','primary'):''}${w.status==='needs-decision'?btn('重新安排','view:plan','primary'):''}</div></section>${room.isOwner&&!isLive()&&!isProduction()?`<details class="panel scenario"><summary>触发模拟情形</summary><div class="scenario-grid">${[['check','立即检查'],['drop','报价下降'],['failure','查询失败'],['missing','酒店缺价'],['restore','恢复酒店'],['shift-small','班次 +15分'],['shift-large','班次 +3小时'],['hotel-fail','酒店失败']].map(([k,l])=>btn(l,`scenario:${k}`,'secondary')).join('')}</div></details>`:''}<section class="panel"><h2>动态记录</h2><ol class="events">${room.events.slice(0,12).map(e=>{const drop=/参考价下降|起价下降/.test(e.message);return `<li class="${e.kind}${drop?' price-drop':''}"><time>${stamp(e.at)}</time><p>${esc(e.message)}</p></li>`;}).join('')}</ol></section>`;
}
function orderRows(items,blocked=false){return items.map(i=>{const mine=i.ownerId===room.viewerId,who=room.members.find(m=>m.id===i.ownerId)?.name||'成员',fee=Math.ceil(i.amount*(i.kind==='hotel'?.1:.2));return `<article class="order-item ${i.status==='paid'?'kept-order':''}"><div class="order-title"><span class="order-symbol">${icon(i.kind==='hotel'?'book':'plane')}</span><div><h3>${esc(i.label)}</h3><p>${mine?'你':esc(who)} · ${statusNames[i.status]}</p>${i.status==='paid'?pill(i.retained?'原单保留':'已付','good'):''}</div><strong>${money(i.amount)}</strong></div><div class="inline-actions">${mine&&i.status==='pending'?btn('确认付款',`pay:${i.id}`,'primary',blocked):''}${mine&&['failed','expired','cancelled'].includes(i.status)&&room.batch&&!room.batch.needsReview?btn('重试',`retry:${i.id}`,'secondary'):''}${mine&&['pending','paid','failed'].includes(i.status)?btn(i.status==='paid'?`退订（损 ${money(fee)}）`:'取消',`cancel:${i.id}`,'text danger'):''}</div></article>`;}).join('');}
function booking(){const b=isProduction()?null:room.batch,p=b?.plan||room.plan;
 if(!b){let body='';if(!isProduction()&&room.retainedOrders?.some(i=>i.status==='paid'))body+=`<section class="panel"><h2>已保留</h2>${orderRows(room.retainedOrders.filter(i=>i.status==='paid'),true)}</section>`;
 return body+`<section class="flow-cards"><div class="flow-step"><b>01</b><strong>选方案</strong><span>比对日期与人均</span>${btn('看方案','view:plan','secondary')}</div><div class="flow-step"><b>02</b><strong>盯价格</strong><span>${isLive()?'授权收齐后每 30 分钟复查':'授权收齐后持续跟进'}</span>${btn('去跟进','view:watch','primary')}</div><div class="flow-step"><b>03</b><strong>${isLive()?'核价交接':'领行程单'}</strong><span>${isLive()?'去飞猪核价并导出行程':'导出 PDF 分享'}</span>${isLive()?btn('去核价交接','view:handoff','secondary'):btn('导出 PDF','export-pdf','secondary')}</div></section>`+(p?cashSummary(p):'');}
 const blocked=b.needsReview||b.items.some(i=>['failed','expired','cancelled'].includes(i.status));
 let body=b.needsReview?`<section class="repair-banner"><h2>条件有变化</h2><div class="inline-actions">${btn('重新安排 →','view:plan','primary')}</div></section>`:'';
 body+=`<section class="panel order-sheet"><div class="panel-title"><h2>预订清单 · v${b.planVersion}</h2>${pill(`${b.items.filter(i=>i.status==='paid').length}/${b.items.length} 已付`,'good')}</div>${orderRows(b.items,blocked)}${cashSummary(p)}<div class="page-actions">${btn('导出 PDF','export-pdf','primary')}${btn('文本备份','export','secondary')}${btn('改条件','view:mine','text')}</div></section>`;
 return body;
}
function liveCopy(html){
 if(!isLive()&&!(!room&&config?.liveEnabled&&!transport.isShowcase))return html;
 const replacements=[
 ['旅行委托 Demo · v6','旅行委托 · v7'],['本地演示','真实数据版'],['模拟行情与订单','真实候选 · 核价不自动下单'],
 ['这是本地流程演示。协作和后台跟进真实运行，旅行报价、订单与付款为模拟。','百炼整理需求，飞猪查询真实机酒候选。参考价不代表完整预算；完整核价前不自动下单。'],
 ['报价与订单仅演示 · 服务运行时继续跟进','真实候选 · 服务运行时持续跟进 · 不自动下单'],
 ['全组整趟估算 · 合成数据','全组参考估算 · 含酒店起价'],['全组整趟估算','全组参考估算 · 待核价'],
 ['按每人的时间、预算和会合要求计算。当前班次与价格为合成示例。','按每个人的条件筛选本轮真实候选。价格不完整时，预算结论保持待核。'],
 ['共同住宿 · 合成房型','共同住宿 · 目标房型待核'],['服务端持续跟进 · 合成行情','服务端持续跟进 · FlyAI 真实候选'],
 ['最近报价只用于演练。每个人按各自的预算/目标价策略检查。已付款金额固定；必去项目、授权或垫付额度不满足时暂停。','本轮报价来自 FlyAI。机票含费总价、酒店房型与足量库存未核实，整趟预算暂不成立；不生成待付款单。'],
 ['谁承担，谁现在需要付款','每个人的参考费用与待核项'],['待付约','参考经手约'],
 ['承担金额含生活预留和模拟损失；经手金额是要由这个人支付的机酒款。垫付不改变费用归属。','参考金额使用机票字段和酒店起价，含生活预留。核价完整前，没有可确认的应付款。'],
 ['机场至市区会合点的 60 分钟、返程 150 分钟为演练余量，待真实路线核实。','机场至市区暂留60分钟、返程暂留150分钟，实际路线尚未核实。'],
 ['当前班次与价格为合成示例。','候选来自本轮真实搜索。']
 ];for(const [a,b] of replacements)html=html.split(a).join(b);return html;
}
function liveProgress(){if(!isLive()||!room.liveQuery)return '';const q=room.liveQuery,active=['queued','running'].includes(q.status),phase={queued:'等待查询',flights:'逐人查往返航班',hotels:'按实际入住日期查酒店',model:'百炼解释共同方案'};
 const tag=active?pill('查询中'):q.outcome==='quotes'?pill('真实参考价','good'):q.outcome==='empty'?pill('无匹配结果','warm'):q.outcome==='quota'?pill('额度不足','warm'):q.status==='error'?pill('查询失败','warm'):'';
 const nextStep=active?'<p>可以继续查看或修改条件；旧响应不会覆盖新条件。</p>':q.outcome==='empty'?`<div class="live-progress-actions"><span>下一步：放宽起降时间、直飞限制或调整日期后重试。</span>${btn('去调条件','view:mine','text')}</div>`:q.outcome==='quota'?`<div class="live-progress-actions"><span>下一步：今日真实查询额度已满，可明天再查或先核对已有候选。</span></div>`:q.status==='error'?`<div class="live-progress-actions"><span>下一步：上次成功报价已保留，未用模拟替代，可稍后重试。</span>${btn('重新查询','generate','text')}</div>`:'';
 return `<div class="note live-progress ${q.status==='error'||q.outcome==='empty'||q.outcome==='quota'?'warm':''}" role="status"><div class="live-progress-head">${tag}<strong>${active?(phase[q.phase]||'正在查询')+(q.total?` · ${q.done}/${q.total}`:''):esc(q.message||'查询状态已更新')}</strong>${q.finishedAt?`<span class="live-progress-time">${stamp(q.finishedAt)}</span>`:''}</div>${nextStep}</div>`;
}
function liveCandidate(p){return `<details class="quote-preview"><summary>查看真实候选和待核项</summary>${p.members.map(m=>`<p><strong>${esc(m.name)}</strong> ${esc(m.out.flight)} / ${esc(m.back.flight)}<br>${stamp(m.out.startAt)} 去 · ${stamp(m.back.startAt)} 回<br>已知交通 ${money(m.transport)} · 住宿起价估算 ${money(m.hotelEstimate)}</p>`).join('')}<p>${esc(p.hotel.name)} · 目标房型未核实</p><p class="caption">${p.unknowns.map(esc).join('；')}</p></details>`;}
function liveEvidence(p){if(!p)return '';return `<details class="source-evidence"><summary>报价来源、核价入口与缺项</summary><p>整趟总价：<strong>待核价</strong>。参考估算 ${money(p.estimateTotal)} 不作为预算放行依据。</p>${p.members.map(m=>`<div class="source-row"><strong>${esc(m.name)}</strong>${['out','back'].map(d=>`<p>${d==='out'?'去程':'回程'} ${esc(m[d].flight)} · ${esc(m[d].fromStation)} → ${esc(m[d].toStation)} · 票价字段 ${money(m[d].price)}<br><small>FlyAI · ${stamp(Date.parse(m[d].queriedAt))}</small> ${href(m[d].url)?`<a href="${href(m[d].url)}" target="_blank" rel="noreferrer">前往飞猪核价 ↗</a>`:''}</p>`).join('')}</div>`).join('')}${(p.hotel.allocations||[]).map(a=>`<div class="source-row"><strong>${esc(a.label)} · ${a.start}—${a.end}</strong><p>${a.quote?`${esc(a.quote.name)} · 起价 ${money(a.quote.price)} · ${a.nights} 晚参考 ${money(a.estimate)}<br><small>FlyAI · ${stamp(Date.parse(a.quote.queriedAt))}</small> ${href(a.quote.url)?`<a href="${href(a.quote.url)}" target="_blank" rel="noreferrer">核对房型与库存 ↗</a>`:''}`:'本区间暂无共同酒店候选；不以别的日期报价替代。'}</p></div>`).join('')}<p class="caption">${p.unknowns.map(esc).join('；')}。候选数量有限，不承诺最低价或锁价。</p></details>`;}

function syncStrategy(){const strategy=document.querySelector('[name=strategy]'),box=document.querySelector('.target-price');if(box){box.hidden=strategy?.value!=='target';const input=box.querySelector('input');input.disabled=box.hidden;}}
function render(){const y=window.scrollY,expanded=[...document.querySelectorAll('details[open]')].map(d=>d.querySelector('summary')?.textContent);$('#app').innerHTML=liveCopy(showcaseCopy(room?shell():(inviteToken||joinError)?join():landing())).replace('本地协作已连接',config?.publicServer?'服务器协作已连接':'本地协作已连接');document.querySelectorAll('details').forEach(d=>{if(expanded.includes(d.querySelector('summary')?.textContent))d.open=true;});window.scrollTo(0,y);updateClocks();syncStrategy();mountConversations();}
function navigate(next,keepEditor=false){if(next==='mine'&&!keepEditor)editMemberId=null;view=next;transport.setRoute(view);dirty=false;profileEditing=false;lastError='';render();window.scrollTo({top:0,behavior:'instant'});}
function showConfirm(title,body,onYes){const dialog=$('#dialog');dialog.innerHTML=`<div class="dialog-content"><h2>${title}</h2><p>${body}</p><div class="inline-actions"><button class="secondary" id="dialog-no">返回</button><button class="primary" id="dialog-yes">确认</button></div></div>`;dialog.showModal();$('#dialog-no').onclick=()=>dialog.close();$('#dialog-yes').onclick=()=>{dialog.close();onYes();};}
function exportPdf(){
 const p=room.batch?.plan||room.plan;
 const stops=getStops(room,aiStyle);
 const days=[1,2,3].map(d=>({d,items:stops.filter(s=>s.day===d)})).filter(x=>x.items.length);
 const first=room.members.find(m=>m.confirmed);
 const dates=p?shortDateRange(p.start,p.end):(first?shortDateRange(first.profile.start,first.profile.end):'未定日期');
 const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(room.destination)}行程单 · 一起去玩</title><style>body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#162936;max-width:760px;margin:0 auto;padding:32px;line-height:1.6}h1{font-size:32px;margin:0 0 6px}h2{font-size:18px;margin:24px 0 10px;padding-bottom:6px;border-bottom:1px solid #d9e2e8;color:#15756a}.meta{color:#485e6e;font-size:14px;margin-bottom:20px}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.card{border:1px solid #e2e8ee;border-radius:10px;padding:12px 14px}.day{margin-bottom:14px}.day h3{font-size:15px;margin:0 0 6px;color:#2d52d4}.stop{display:flex;gap:12px;font-size:14px;padding:4px 0}.stop b{min-width:48px;color:#485e6e}.pill{display:inline-block;padding:2px 8px;border-radius:999px;background:#e9f5f2;color:#15756a;font-size:12px;margin-right:6px}@media print{body{padding:0}}</style></head><body><h1>${esc(room.destination)} · 行程单</h1><div class="meta">${esc(dates)} · ${room.members.length} 位同行 · 一起去玩</div><h2>同行人</h2><div class="grid">${room.members.map(m=>`<div class="card"><strong>${esc(m.name)}</strong><div>${m.confirmed?`${esc(m.profile.origin)} · ${shortDateRange(m.profile.start,m.profile.end)}`:'待填写'}</div><div>预算：${m.id!==room.viewerId&&!m.profile.shareBudget?'保密':m.profile.budget===null?'待估':money(m.profile.budget)}</div></div>`).join('')}</div>${p?`<h2>住宿与交通</h2><div class="card"><strong>${esc(p.hotel.name)}</strong> · ${p.rooms} 间 ${p.nights} 晚 · 人均约 ${money(shownCost(p)/Math.max(1,p.members.length))}</div>`:''}<h2>每日路线</h2>${days.map(x=>`<div class="day"><h3>Day 0${x.d}</h3>${x.items.map(s=>`<div class="stop"><b>${esc(s.time)}</b><span>${esc(s.name)}（${esc(s.area)} · ${esc(s.move)}）</span></div>`).join('')}</div>`).join('')}${room.ideas.length?`<h2>大家的愿望</h2><div>${room.ideas.map(i=>`<span class="pill">${esc(i.title)}</span>`).join('')}</div>`:''}<script>window.onload=()=>setTimeout(()=>window.print(),150);</script></body></html>`;
 const win=window.open('','_blank');
 if(!win){toast('请允许弹窗以导出 PDF');return;}
 win.document.open();win.document.write(html);win.document.close();
}
function exportTrip(){const b=isProduction()?null:room.batch,p=b?.plan||room.plan;if(!p)return;const lines=[`${room.title} · 出行清单`,isLive()?'FlyAI 真实候选与核价清单；完整核价前不自动下单，不是有效票据。':'合成行程与模拟订单；不是有效票据。',`方案 v${p.version}，导出于 ${stamp(Date.now())}`,'',...p.members.flatMap(m=>[m.name,`去程：${m.out.from} → ${m.out.to}，${stamp(m.out.startAt)}–${hm(m.out.endAt)}`,`返程：${m.back.from} → ${m.back.to}，${stamp(m.back.startAt)}–${hm(m.back.endAt)}`,`个人整趟估算：${money(m.total)}，其中生活预留 ${money(m.reserve)}`,'']),`共同住宿：${p.hotel.name}，${p.rooms} 间，共${p.roomNights||p.rooms*p.nights}房晚；${money(p.hotel.total)}`,`市区会合：${stamp(p.meetAt)}，具体地点待确认`,`共同活动结束：${stamp(p.leaveAt)}`,'','共同愿望',...room.ideas.map(i=>`${i.title}：${i.ready?'已模拟落实':'待核实营业/预约'}`),'','模拟预订状态',...(b?.items||room.retainedOrders||[]).map(i=>`${i.label}：${statusNames[i.status]}，${money(i.amount)}`),'','模拟退订损失：'+money((room.losses||[]).reduce((n,l)=>n+l.amount,0)),...(room.refunds||[]).map(i=>i.label+'：原付'+money(i.amount)+'，模拟退回'+money(i.refundedAmount)+'，损失'+money(i.refundFee)),'','机票、酒店、接驳和预约需要真实数据核实；当前没有真实下单或扣款。'];const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='一起去玩-出行清单.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
document.addEventListener('input',e=>{if(e.target.closest('.handoff-form'))e.target.closest('.handoff-form').dataset.dirty='true';if(e.target.closest('form'))dirty=true;if(e.target.closest('#profile-form'))profileEditing=true;});
document.addEventListener('change',e=>{if(e.target.closest('.handoff-form'))e.target.closest('.handoff-form').dataset.dirty='true';if(e.target.closest('form'))dirty=true;if(e.target.name==='strategy')syncStrategy();if(e.target.name==='intake-mode'){if(intakeState('landing').waiting){e.target.value=startMode;toast('等这段整理结束后再切换体验模式');return;}startMode=e.target.value;mountConversations();}});
document.addEventListener('submit',async e=>{e.preventDefault();const form=e.target,fd=new FormData(form),data=Object.fromEntries(fd);
 try{
 if(form.id==='quick-create-form'){if(busy)return;busy=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;try{establish(await request('/api/v4/trips',{method:'POST',data,credential:null}),'overview');toast('旅行已创建，点右上角即可分享链接给朋友');}finally{busy=false;submit.disabled=false;}return;}
 if(form.id==='create-form'){if(busy)return;busy=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;try{const state=intakeState('landing');establish(await request('/api/v4/trips',{method:'POST',data:{...data,conversation:{draft:state.draft,turns:state.turns}},credential:null}));const draft={setup:{...state.draft.setup,name:data.name,count:Number(data.count),destination:data.destination,arrangement:data.arrangement},requirements:{...state.draft.requirements,destinations:[data.destination]}};seedIntake(`${room.id}:${room.viewerId}:${room.viewerId}`,draft,state.turns);navigate('mine');fillProfileDraft(draft,state.turns);toast('已建好旅行，先核对你的条件；同行者仍待确认');}finally{busy=false;submit.disabled=false;}return;}
 if(form.id==='join-form'){establish(await request('/api/v4/join',{method:'POST',data:{invite:inviteToken,name:data.name},credential:null}));inviteToken='';return;}
 if(form.id==='profile-form'){await act(data.subjectId&&data.subjectId!==room.viewerId?'draft-profile':'profile',{memberId:data.subjectId,allowOrganizer:fd.has('allowOrganizer'),delegateFlex:fd.has('delegateFlex'),name:data.name,profileRevision:Number(data.profileRevision),profile:{...data,destinations:fd.getAll('destination'),budget:data.budgetMode==='open'?null:Number(data.budget),shareBudget:fd.has('shareBudget'),noRedEye:fd.has('noRedEye'),directOnly:fd.has('directOnly'),remember:fd.has('remember')}},'mine');return;}
 if(form.classList.contains('handoff-form')){
  const drafts=[...document.querySelectorAll('.handoff-form')].filter(f=>f!==form&&f.dataset.dirty==='true').map(f=>({fields:Object.fromEntries(new FormData(f)),checks:[...f.querySelectorAll('[type=checkbox]')].map(c=>[c.name,c.checked])}));
  await act('handoff-save',{...data,planVersion:Number(data.planVersion),conditionVersion:Number(data.conditionVersion),total:data.total===''?null:Number(data.total),checks:Object.fromEntries(['productMatched','totalIncludesFees','availabilityChecked','termsChecked','baggageChecked'].map(k=>[k,fd.has(k)]))},'handoff');
  for(const draft of drafts){const target=[...document.querySelectorAll('.handoff-form')].find(f=>['itemKey','identity','planVersion','conditionVersion'].every(k=>f.elements.namedItem(k)?.value===draft.fields[k]));if(!target){toast('方案已变化，其他未保存项需要重新核对');continue;}
   for(const [k,v] of Object.entries(draft.fields)){const input=target.elements.namedItem(k);if(input&&input.type!=='checkbox'&&input.type!=='hidden')input.value=v;}
   for(const [k,v] of draft.checks)if(target.elements.namedItem(k))target.elements.namedItem(k).checked=v;
   target.dataset.dirty='true';target.closest('details').open=true;dirty=true;
  }
  return;
 }
 if(form.id==='invite-form'){await act('invite',{name:data.name});return;}
 if(form.id==='settings-form'){await act('settings',data);return;}
 if(form.id==='idea-form'){await act('idea-add',data);return;}
 if(form.id==='consent-form'){await act(data.memberId!==room.viewerId?'consent-for':'consent',{...data,strategy:data.strategy,flexGroup:fd.has('flexGroup'),accepted:fd.has('accepted'),planVersion:Number(data.planVersion),cap:Number(data.cap),target:Number(data.target),maxShift:Number(data.maxShift),deadline:parseDT(data.deadline),hotelSwap:fd.has('hotelSwap')});return;}
 }catch(error){toast(error.message);}
});
document.addEventListener('click',async e=>{const target=e.target.closest('[data-action]');if(!target||target.disabled)return;const [action,id,value]=target.dataset.action.split(':');
 if(action==='new-trip'){e.preventDefault();const go=()=>{room=null;auth=null;inviteToken='';joinError='';startReview=false;dirty=false;lastError='';if(location.hash)history.replaceState(null,'',location.pathname);render();window.scrollTo({top:0,behavior:'instant'});};if(dirty)showConfirm('回到首页新建旅行？','当前未保存的输入不会提交。已保存的旅行可在首页继续。',go);else go();return;}
 if(action==='pick-dest'){const inp=document.querySelector('#quick-create-form [name=destination]');if(inp){inp.value=id;inp.focus();}document.querySelectorAll('.dest-picks button').forEach(b=>b.classList.toggle('selected',b.dataset.action===target.dataset.action));return;}
 if(action==='share-trip'){const res=resolveShareAction(room,{isShowcase:transport.isShowcase,shareBase:config?.shareBase||location.origin});if(res.kind==='invite'){try{await navigator.clipboard.writeText(res.url);toast(`已复制「${res.name}」的一次性邀请链接，发给朋友即可加入同一房间`);}catch{prompt('复制下方一次性邀请链接发给朋友：',res.url);}return;}if(res.kind==='add-member'){if(view!=='mine')navigate('mine');const form=$('#invite-form');if(form){form.scrollIntoView({behavior:'smooth',block:'center'});form.querySelector('input[name=name]')?.focus();}toast(res.message);return;}if(res.kind==='guest-notice'){toast(res.message);return;}if(res.kind==='snapshot'){const link=encodeShare(room);try{await navigator.clipboard.writeText(link);toast('演练快照链接已复制，发给朋友即可查看');}catch{prompt('复制下方链接发给朋友：',link);}}return;}
 if(action==='ai-style'){aiStyle=id;aiStop=0;render();return;}
 if(action==='ai-stop'){aiStop=Number(id)||0;render();return;}
 if(action==='desk'){deskPane=id;const desk=$('.personal-desk');if(desk)desk.dataset.pane=id;document.querySelectorAll('.desk-switch button').forEach(b=>b.classList.toggle('selected',b.dataset.action===target.dataset.action));return;}
 if(action==='about'&&(isLive()||isProduction()))return showConfirm('关于一起去玩','百炼整理需求，飞猪 FlyAI 查询真实机酒候选。参考价和起价不能确认完整预算；完整核价前不自动下单或扣款。每 30 分钟服务端复查，关页继续；服务停止则暂停。',()=>{});
 if(action==='about')return showConfirm('关于这个演示',transport.isShowcase?'这是给队友查看产品设想的在线体验版。数据只保存在当前浏览器，可以切换虚构成员角色。它不进行跨设备同步；关掉页面后不继续盯价。全部报价与付款为模拟。':'支持 1–10 人自由组合。协作、记录和本地后台任务真实运行；班次、报价与订单全部模拟。没有真实购票或扣款。电脑及服务运行时，离开网页也会继续跟进。',()=>{});
 if(action==='demo-sample'||action==='demo-member'){const run=async()=>{try{const next=action==='demo-member'?view:'mine';establish(action==='demo-sample'?await transport.sample(id||'organizer'):await transport.persona(room.id,id),next);}catch(e){toast(e.message);}};if(dirty)showConfirm('切换体验角色？','当前未保存的输入不会提交。已保存的记录保留。',run);else await run();return;}
 if(action==='preference'){const input=document.querySelector('[name=prefs]');if(input){const t=target.dataset.value;if(!input.value.includes(t))input.value=(input.value?input.value+'；':'')+t;dirty=true;input.focus();}return;}
 if(action==='view'){if(dirty)showConfirm('离开当前编辑？','还没有保存的输入将不会提交。',()=>navigate(id));else navigate(id);return;}
 if(action==='reload'){if(dirty)showConfirm('查看最新内容？','当前未保存的输入将被最新记录替换。',()=>{dirty=false;lastError='';render();});else render();return;}
 if(action==='edit-member'){const go=()=>{editMemberId=id;dirty=false;navigate('mine',true);};if(dirty)showConfirm('切换整理对象？','尚未保存的输入不会提交。',go);else go();return;}
 if(action==='grant-member'){const go=()=>{grantMemberId=id;dirty=false;render();};if(dirty)showConfirm('切换委托对象？','尚未保存的范围不会生效。',go);else go();return;}
 if(action==='delegation-revoke'||action==='end-wait')return act(action);
 if(action==='refresh-live')return act('refresh-live');
 if(action==='interpret'){const form=document.querySelector('#profile-form'),text=form?.querySelector('[name=brief]').value,revision=Number(form?.querySelector('[name=profileRevision]').value);if(!text?.trim())return toast('先在补充想法里写下你的需求');if(busy)return;busy=true;target.disabled=true;target.textContent='百炼正在整理…';try{const parsed=await request(`/api/v4/trips/${room.id}/interpret`,{method:'POST',data:{text,profileRevision:revision}});if(form!==document.querySelector('#profile-form')||form.querySelector('[name=brief]').value!==text){toast('输入已变化，本次整理结果未填入，请重新整理');return;}interpretation=parsed;const old=document.querySelector('.ai-result');if(old)old.remove();const result=document.createElement('div');result.className='note ai-result';result.innerHTML=`<strong>百炼整理结果 · 请核对</strong><p>${esc(parsed.summary)}</p>${parsed.questions.map(q=>`<p>待补充：${esc(q)}</p>`).join('')}${btn('填入表单，继续核对','apply-interpretation','secondary')}`;target.closest('.ai-actions').after(result);toast('草稿已整理，未替你确认');}catch(e){toast(e.message);}finally{busy=false;target.disabled=false;target.textContent='用百炼整理这段需求';}return;}
 if(action==='apply-interpretation'){const form=document.querySelector('#profile-form');if(!form||!interpretation)return;for(const [k,v] of Object.entries(interpretation.requirements)){if(k==='destinations'){for(const x of form.querySelectorAll('[name=destination]'))x.checked=v.includes(x.value);continue;}const field=form.elements.namedItem(k);if(!field)continue;if(field.type==='checkbox')field.checked=v;else field.value=v??'';if(k==='budget')form.elements.namedItem('budgetMode').value=v===null?'open':'cap';}dirty=true;toast('已填入草稿，请核对并点击确认我的条件');return;}
 if(action==='generate')return act('generate',{},'plan');
 if(action==='choose')return act('choose',{planId:id},room.plan?'plan':'watch');
 if(action==='choose-loss'){const c=room.candidates.find(x=>x.id===id);if(!c)return;return showConfirm('确认模拟退订损失？',c.lockedConflicts.map(x=>`${esc(x.label)}：模拟损失 ${money(x.fee)}，模拟退回 ${money(x.amount-x.fee)}`).join('<br>')+'<br>损失计入新方案费用，其他已付项目保留。这不是供应商真实退改规则。',()=>act('choose',{planId:id,confirmLoss:true},'plan'));}
 if(action==='quick-wish')return act('idea-add',{title:id});
 if(action==='vote')return act('idea-vote',{ideaId:id,vote:value});
 if(action==='activity')return act('idea-ready',{ideaId:id,ready:value==='true'});
 if(action==='copy'){const m=room.members.find(m=>m.id===id);const link=`${config.shareBase}/join#invite=${m.inviteToken}`;try{await navigator.clipboard.writeText(link);toast('邀请链接已复制，交给对应朋友即可');}catch{const input=target.closest('.invite-row').querySelector('input');input.select();toast('已选中链接，可手动复制');}return;}
 if(action==='remove')return showConfirm('撤销这份邀请？','未领取的链接会失效，已有共同方案需要重新确认。',()=>act('remove-member',{memberId:id}));
 if(action==='scenario')return act('scenario',{type:id});
 if(action==='withdraw')return showConfirm('撤回你的委托？',isLive()?'整个共同跟进任务会停止，已有核价与动态记录保留。':'整个共同任务会停止。已有模拟预订单保留，仍需逐项处理。',()=>act('withdraw'));
 if(action==='pause'||action==='resume'||action==='memory-clear')return act(action);
 if(action==='pay')return showConfirm('确认这项模拟付款？','只是推进演练状态，不会扣款，也不会创建真实预订。',()=>act('order',{itemId:id,operation:'pay'}));
 if(action==='retry')return act('order',{itemId:id,operation:'retry'});
 if(action==='cancel'){const item=[...(room.batch?.items||[]),...(room.retainedOrders||[])].find(x=>x.id===id),paid=item?.status==='paid',fee=paid?Math.ceil(item.amount*(item.kind==='hotel'?.1:.2)):0;return showConfirm(paid?'确认模拟退订损失？':'取消这项未付款模拟单？',paid?`将产生模拟损失 ${money(fee)}，模拟退回 ${money(item.amount-fee)}。损失计入后续预算，其他已付项目保留。这不是供应商真实退改规则。`:'只取消这一项，其他记录保留。',()=>act('order',{itemId:id,operation:'cancel',confirmLoss:paid}));}
 if(action==='handoff-export')return downloadHandoff(room);
 if(action==='remind-flight'){const p=room.batch?.plan||room.plan;const m=p?.members.find(x=>x.id===id);if(m){const res=await TogetherTravelHooks.scheduleArrivalReminder({memberId:m.id,memberName:m.name,destination:room.destination,arriveAt:m.out?.endAt,label:`${m.out?.from||''} → ${room.destination} ${hm(m.out?.endAt)}`});toast(res.message);}return;}
 if(action==='export-pdf')return exportPdf();
 if(action==='export')exportTrip();
});
function updateClocks(){document.querySelectorAll('.countdown[data-time]').forEach(el=>{if(el.dataset.time){const seconds=Math.max(0,Math.ceil((Number(el.dataset.time)-Date.now())/1000));el.textContent=seconds?`${seconds} 秒后`:'即将检查';}});}
async function init(){try{
 const entry=new URLSearchParams(location.hash.slice(1)).get('access');if(entry&&!transport.isShowcase){try{await request('/api/v4/session',{method:'POST',data:{key:entry},credential:null});history.replaceState(null,'',location.pathname);}catch{throw Error('发起人访问链接无效或已失效，请确认链接完整；受邀朋友请直接使用一次性邀请链接加入，无需口令或 Key。');}}
 config=await request('/api/v4/config',{credential:null});
 if(transport.isShowcase&&location.hash.startsWith('#share=')){
  const shared=decodeShare(location.hash);
  if(shared&&shared.d){
   const list=Array.isArray(shared.m)&&shared.m.length?shared.m:[{n:'发起人'}];
   const created=await request('/api/v4/trips',{method:'POST',data:{name:list[0].n||'发起人',destination:shared.d,count:Math.max(1,Math.min(10,list.length)),title:shared.t},credential:null});
   establish(created,'overview');
   for(let idx=0;idx<list.length&&idx<room.members.length;idx++){
    const sm=list[idx], rm=room.members[idx];
    if(!sm)continue;
    if(idx>0&&transport.isShowcase){
     try{const pData=await transport.persona(room.id,rm.id);auth={roomId:pData.roomId,memberId:pData.memberId,access:pData.access};room=pData.room;}catch{}
    }
    if(sm.c){
     try{await act('profile',{memberId:rm.id,name:sm.n||rm.name,profileRevision:rm.profileRevision||0,profile:{...rm.profile,origin:sm.o||rm.profile.origin,start:sm.s||rm.profile.start,end:sm.e||rm.profile.end,budget:sm.b??rm.profile.budget,shareBudget:sm.b!==null&&sm.b!==undefined,destinations:[shared.d]}});}catch{}
    }else if(sm.n&&sm.n!==rm.name&&idx>0&&transport.isShowcase){
     try{await act('draft-profile',{memberId:rm.id,name:sm.n,profileRevision:rm.profileRevision||0,profile:{...rm.profile,destinations:[shared.d]}});}catch{}
    }
   }
   for(const ideaTitle of (shared.i||[]).slice(0,8)){try{await act('idea-add',{title:ideaTitle});}catch{}}
   if(transport.isShowcase){
    const nextOpen=room.members.find(x=>!x.confirmed)||room.members[Math.min(1,room.members.length-1)];
    if(nextOpen&&nextOpen.id!==room.viewerId){try{establish(await transport.persona(room.id,nextOpen.id),'overview');}catch{}}
   }
   history.replaceState(null,'',location.pathname);toast('已打开朋友分享的旅行，填好你的条件点右上角分享即可发回群里');return;
  }
 }
 if(transport.isShowcase&&location.hash.startsWith('#sample=')){const entry=new URLSearchParams(location.hash.slice(1));establish(await transport.sample(entry.get('sample')),entry.get('view')||'mine');return;}
 const match=transport.path().match(/^\/trip\/([a-f0-9-]+)\/([a-f0-9-]+)$/);
 if(match){try{auth=JSON.parse(localStorage.getItem(`${storagePrefix}:${transport.path()}`));}catch{}if(!auth){lastError='这个浏览器没有你的参与凭据。请回到领取邀请时使用的浏览器，或让发起人重新发送一次性邀请链接。';$('#app').innerHTML=topbar()+`<main class="join-wrap"><section class="panel"><h1>请从自己的入口继续</h1>${note(lastError,'warm')}<a class="button secondary" href="${transport.home}">回到首页</a></section></main>`;return;}room=await request(`/api/v4/trips/${auth.roomId}`);view='mine';if(steps.some(s=>s[0]===history.state?.view))view=history.state.view;}
 if(transport.path()==='/join'){inviteToken=new URLSearchParams(location.hash.slice(1)).get('invite')||'';if(!inviteToken){joinError='邀请链接不完整，请确认复制了包含 #invite= 的完整链接。';}else{try{inviteInfo=await request('/api/v4/invite-info',{method:'POST',data:{invite:inviteToken},credential:null});}catch(err){joinError=err.message||'邀请已失效，请让发起人重新发送一次性邀请链接。';}}}
 render();
 }catch(e){lastError=e.message;$('#app').innerHTML=topbar()+`<main class="join-wrap"><section class="panel"><h1>暂时无法打开</h1>${note(esc(e.message),'warm')}<a class="button secondary" href="${transport.home}">回到首页</a></section></main>`;}}
document.addEventListener('keydown',e=>{if(!room||e.metaKey||e.ctrlKey||e.altKey||$('#dialog')?.open)return;if(['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))return;const idx=Number(e.key)-1;if(idx>=0&&idx<primaryTabs.length){const target=primaryTabs[idx][0];if(target!==view){if(dirty)showConfirm('离开当前编辑？','还没有保存的输入将不会提交。',()=>navigate(target));else navigate(target);}}});
init();setInterval(()=>refresh(),2000);setInterval(updateClocks,1000);

if(transport.isShowcase)window.addEventListener('hashchange',()=>location.reload());
