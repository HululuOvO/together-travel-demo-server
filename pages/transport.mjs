import {DemoStore,PREFIX} from './demo-store.mjs';
// The server injects this meta only when its credential-free judge channel is on; Pages never has it.
const judgeURL=document.querySelector('meta[name="together-judge-live"]')?.content||'';
const interpret=judgeURL?async payload=>{const r=await fetch(judgeURL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});let data={};try{data=await r.json()}catch{}if(!r.ok)throw Error(data.error||'百炼暂未响应');return data;}:null;
const store=new DemoStore(localStorage,{interpret});
const exclusive=fn=>navigator.locks?navigator.locks.request(PREFIX,fn):Promise.resolve().then(fn);
export const transport={
 isShowcase:true,judgeLive:!!judgeURL,storagePrefix:PREFIX,home:'./',
 path:()=>location.hash.startsWith('#trip/')?'/'+location.hash.slice(1):'/',
 urlFor:path=>path==='/'?'./':'#'+path.replace(/^\//,''),
 setRoute:(view,path)=>history.replaceState({view},'',path?'#'+path.replace(/^\//,''):undefined),
 request:(url,options)=>exclusive(()=>store.request(url,options)),
 sample:kind=>exclusive(()=>store.sample(kind)),
 studio:count=>exclusive(()=>store.studio(count)),
 persona:(roomId,memberId)=>exclusive(()=>store.persona(roomId,memberId))
};
