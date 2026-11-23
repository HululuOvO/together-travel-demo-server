import {cleanDraft,ruleTurn,draftSummary} from './intake-model.mjs';
const states=new Map();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const blank=initial=>({draft:cleanDraft(initial),turns:[],pending:'',input:'',waiting:false,error:'',revision:0});
export function intakeState(key,initial){if(!states.has(key)){let saved;try{saved=JSON.parse(sessionStorage.getItem(key==='landing'?'together-landing-draft-v9':'together-input-v9:'+key))}catch{}states.set(key,{...blank(initial),...saved});}return states.get(key);}
export function seedIntake(key,draft,turns=[]){states.set(key,{...blank(draft),turns});}
export function mountIntake(root,{key,personal=false,initial={},saved,live=false,judge=false,request,sendTurn,onSaved=()=>{},onApply,onDirty=()=>{},subjectName='',destination='',reviewedAt=0} ){
 if(!root)return;const state=intakeState(key,initial);
 if(saved&&!state.waiting&&(saved.revision>state.revision||saved.profileRevision!==state.profileRevision)){const input=state.input;Object.assign(state,{...saved,draft:cleanDraft(saved.draft),error:'',input});}
 const keepInput=()=>{if(key!=='landing')try{sessionStorage.setItem('together-input-v9:'+key,JSON.stringify({input:state.input}));}catch{}};
 const draw=()=>{
  const summary=draftSummary(state.draft),check=state.draft.requirements;
  root.innerHTML=`<div class="conversation-heading"><strong>${subjectName?esc(subjectName)+' 的对话':'一句说清你的安排'}</strong><div class="chat-checklist">${[['origin','出发地'],['start','日期'],['budget','预算'],['prefs','偏好'],['directOnly','直飞']].map(([k,t])=>{const ok=Object.hasOwn(check,k)||(k==='prefs'&&['likes','musts','avoids'].some(x=>check[x]?.length));return `<span class="${ok?'done':''}">${ok?'✓ ':''}${t}</span>`;}).join('')}</div></div>
  ${state.turns.length||state.waiting?`<div class="conversation-log" role="log" aria-live="polite">${state.turns.map(t=>`<div class="chat-message ${t.role}">${esc(t.text).replace(/\n/g,'<br>')}</div>`).join('')}${state.waiting?'<div class="chat-message assistant" role="status">整理中…</div>':''}</div>`:''}
  ${state.error?`<p class="chat-error" role="alert">${esc(state.error)}</p>`:''}
  <form class="conversation-composer"><label class="sr-only" for="conversation-input">输入你的旅行条件</label><textarea id="conversation-input" name="message" rows="2" maxlength="1800" placeholder="例如：我从上海出发，12月5日到7日，预算3000，只坐直飞，想去灵隐寺" ${state.waiting?'disabled':''}>${esc(state.input)}</textarea><div class="composer-bottom"><div class="conversation-examples">${!state.turns.length?`<button type="button" data-intake-example="我从北京出发，下周五到周日，预算2800，只坐直飞，不想太赶。">北京周末 2800 ↗</button><button type="button" data-intake-example="先估价，不设预算，想慢慢逛吃当地小馆。">先估价慢逛 ↗</button>`:''}</div><div class="composer-actions">${summary.length?`<button type="button" class="secondary" data-intake-apply ${state.waiting?'disabled':''}>填入下方表单 ↓</button>`:''}<button type="submit" class="primary" ${state.waiting?'disabled':''}>${state.waiting?'整理中…':'发送 ⌘↵'}</button></div></div></form>
  ${summary.length?`<div class="conversation-draft"><ul>${summary.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:''}`;
  const log=root.querySelector('.conversation-log');if(log)log.scrollTop=log.scrollHeight;
 };
 const send=async()=>{
  if(state.waiting)return;const input=root.querySelector('textarea').value.trim();if(!input)return;
  const turns=[...state.turns,{role:'user',text:input}];
  state.waiting=true;state.error='';state.input=input;draw();onDirty(true);
  try{
   if(sendTurn){const result=await sendTurn(input,state);Object.assign(state,{fallback:undefined,receipt:undefined},result.conversation,{input:''});onSaved(result.room);}
   else{
    const result=live?await request('/api/v4/intake',{method:'POST',data:{turns:turns.slice(-19),draft:state.draft,personal},credential:null}):ruleTurn(state,input,{personal});
    state.draft=result.draft;state.pending=result.pending;state.turns=[...turns,{role:'assistant',text:result.answer}];state.input='';state.receipt=result.receipt;
    if(key==='landing')try{sessionStorage.setItem('together-landing-draft-v9',JSON.stringify({draft:state.draft,turns:state.turns.slice(-20),pending:state.pending}));}catch{}
   }
   onDirty(false);
  }catch(e){state.error=e.message;}
  finally{state.waiting=false;keepInput();if(root.isConnected){draw();root.querySelector('textarea').focus();}}
 };
 root.onsubmit=e=>{e.preventDefault();e.stopPropagation();send();};
 root.onkeydown=e=>{if(e.target.name==='message'&&(e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();send();}};
 root.oninput=e=>{if(e.target.name==='message'){state.input=e.target.value;keepInput();onDirty(true);}};
 root.onclick=e=>{const example=e.target.closest('[data-intake-example]');if(example){state.input=example.dataset.intakeExample;keepInput();draw();root.querySelector('textarea').focus();onDirty(true);}if(e.target.closest('[data-intake-apply]')&&!state.waiting)onApply(state.draft,state.input.trim()?[...state.turns,{role:'user',text:state.input}]:state.turns);};
 draw();
}
