import {defaultRequest,jointInput,solve,requestKey,minutes} from './planner.mjs';
const clone=v=>JSON.parse(JSON.stringify(v));
export function initial(){return {version:3,step:'people',actor:0,request:defaultRequest(),result:null,selected:null,memories:[null,null],policy:null,approvals:[null,null],watch:null,orders:null,history:[]};}
export function changed(s,reason='旅行条件发生变化'){
 if(s.watch||s.orders)s.history.unshift({at:Date.now(),reason,watch:s.watch,orders:s.orders});
 s.history=s.history.slice(0,12);s.policy=null;s.approvals=[null,null];s.watch=null;s.orders=null;
}
const at=(day,time)=>Date.parse(`${day}T${time}:00+08:00`);
const variants=[
 {id:'save',title:'把预算留给玩',tag:'少花一点',note:'住宿简单一些，两人落地相差一小时。',hotel:'街角小住',price:260,out:[['20:10','22:10',600],['19:10','21:10',700]],back:[['15:25','18:00',600],['17:30','20:00',650]]},
 {id:'meet',title:'少等一会儿',tag:'更好会合',note:'两人落地只差十分钟，选一间更舒适的住处。',hotel:'巷子里的周末',price:380,out:[['19:50','22:00',700],['19:25','21:50',770]],back:[['15:25','18:00',650],['17:30','20:00',730]]},
 {id:'slow',title:'再多待一个下午',tag:'慢慢玩',note:'周日更晚离开，也为更好的住宿留出预算。',hotel:'河畔慢居',price:580,out:[['19:50','21:55',800],['19:25','21:50',850]],back:[['17:20','19:55',750],['17:35','20:15',850]]}
];
export function preview(input,now=Date.now()){
 const j=jointInput(input),base={id:'DEMO-'+now,mode:'simulation',requestKey:requestKey(input),createdAt:now,plans:[],issues:j.errors,joint:j};if(j.errors.length)return base;
 for(const v of variants){const bundle={flights:{},hotels:[{id:'SIM-HOTEL-'+v.id,name:j.destination+' · '+v.hotel,price:v.price,rawPrice:'¥'+v.price,source:'合成演练',address:'市区住处（虚构，用于验证取舍）'}]};
  input.members.forEach((m,i)=>{for(const direction of ['outbound','return']){const out=direction==='outbound',[depart,arrive,price]=v[out?'out':'back'][i],day=out?j.start:j.end;bundle.flights[m.id+'-'+direction]=[{id:`SIM-${v.id}-${m.id}-${direction}`,source:'合成演练',price,from:out?m.origin:j.destination,to:out?j.destination:m.origin,departure:`${day} ${depart}:00`,arrival:`${day} ${arrive}:00`,startAt:at(day,depart),endAt:at(day,arrive),fromStation:(out?m.origin:j.destination)+'出发机场（示例）',toStation:(out?j.destination:m.origin)+'到达机场（示例）',flight:`示例班次 ${m.id.toUpperCase()}${out?'1':'2'}`,segments:1,journeys:1,stops:0}]}});
  const r=solve(input,bundle),p=r.plans[0];if(p)base.plans.push({...p,id:v.id,title:v.title,tag:v.tag,note:v.note,mode:'simulation'});
 }
 base.issues=base.plans.length?[]:['示例班次无法同时满足你们的时间限制。可返回修改本人条件；未查询真实航班，不能据此断定无票。'];
 return base;
}
export function currentPlan(s){return s.result?.plans.find(p=>p.id===s.selected)||null}
export function freshPlan(s){return !!s.result&&s.result.requestKey===requestKey(s.request)}
export function selectPlan(s,id){const p=s.result?.plans.find(p=>p.id===id);if(!p)throw Error('先生成方案');if(s.selected===id)return p;changed(s,'改选了共同方案');s.selected=id;return p}
export function defaultPolicy(s,now=Date.now()){
 const p=currentPlan(s);if(!p)throw Error('先选择一份方案');return {timing:'wait',action:'notify',caps:p.members.map(m=>m.budget??null),targets:p.members.map(m=>Math.max(1,Math.min(m.budget??Infinity,m.total-100))),deadline:Math.min(now+48*3600000,at(s.result.joint.start,'00:00')),activitiesReady:!s.request.ideas.some(i=>i.votes.includes('must'))};
}
export function spec(p){return {id:p.id,hotel:p.hotel.id,legs:p.members.map(m=>({id:m.memberId,out:m.outbound.id,back:m.return.id,departure:m.outbound.departure,arrival:m.outbound.arrival,returnDeparture:m.return.departure,returnArrival:m.return.arrival}))}}
export function scope(s){return JSON.stringify({request:s.request,spec:currentPlan(s)?spec(currentPlan(s)):null,policy:s.policy?{timing:s.policy.timing,action:s.policy.action,caps:s.policy.caps,targets:s.policy.targets,deadline:s.policy.deadline}:null})}
export function policyErrors(s,now=Date.now()){
 const errors=[],p=currentPlan(s),q=s.policy;if(!p||!freshPlan(s))errors.push('旅行条件已变化，先重新生成共同方案。');if(!q)return [...errors,'先设置委托条件。'];
 if(!['now','wait'].includes(q.timing)||!['notify','prepare'].includes(q.action))errors.push('请选择触发方式和执行范围。');
 if(!Number.isFinite(q.deadline)||q.deadline<=now)errors.push('委托截止时间必须在未来。');
 if(s.result?.joint?.start&&q.deadline>at(s.result.joint.start,'00:00'))errors.push('委托需在出发日之前结束。');
 if(!Array.isArray(q.caps)||q.caps.length!==2||!Array.isArray(q.targets)||q.targets.length!==2)return [...errors,'需要每个人的授权金额。'];
 q.caps.forEach((cap,i)=>{const m=s.request.members[i];if(!Number.isFinite(cap)||cap<=0)errors.push(`${m.name}需给出本次执行上限，不能无限额委托。`);else if(m.budget!==null&&cap>m.budget)errors.push(`${m.name}的执行上限超过本人预算，请先由本人修改预算。`);if(q.timing==='wait'&&(!Number.isFinite(q.targets[i])||q.targets[i]<=0||q.targets[i]>cap))errors.push(`${m.name}的目标价应大于0且不超过执行上限。`)});
 return errors;
}
export function approve(s,i,now=Date.now()){const errors=policyErrors(s,now);if(errors.length)throw Error(errors[0]);s.approvals[i]=scope(s);}
function log(s,text,now){s.watch.log.unshift({at:now,text});s.watch.log=s.watch.log.slice(0,20)}
export function start(s,now=Date.now()){
 const errors=policyErrors(s,now);if(errors.length)throw Error(errors[0]);const token=scope(s);if(s.approvals.some(a=>a!==token))throw Error('两个人都需要确认这份委托。');
 if(s.watch?.token===token&&!['expired','cancelled','failed'].includes(s.watch.status))throw Error('这份委托已建立，无需重复启动。');
 if(s.watch)s.history.unshift({at:now,reason:'重新建立委托',watch:s.watch,orders:s.orders});
 s.orders=null;s.watch={token,status:'watching',quote:clone(currentPlan(s)),quoteAt:now,log:[{at:now,text:'双方确认委托。当前为本地演练，没有后台任务。'}]};return evaluateWatch(s,now);
}
export function evaluateWatch(s,now=Date.now()){
 if(!s.watch)return null;const w=s.watch;if(['cancelled','paid','partial-failure','expired','failed','needs-review','paused','ordered'].includes(w.status))return w.status;
 if(w.token!==scope(s)){w.status='needs-review';log(s,'条件或授权范围改变，先重新共同确认。',now);return w.status}
 if(now>=s.policy.deadline){w.status='expired';log(s,'委托已到期，停止后续安排。',now);return w.status}
 if(JSON.stringify(spec(w.quote))!==JSON.stringify(spec(currentPlan(s)))){w.status='needs-review';log(s,'航班、时刻或住宿发生变化，不能沿用旧授权。',now);return w.status}
 if(now-w.quoteAt>10*60000){w.status='needs-quote';return w.status}
 if(!s.policy.activitiesReady){w.status='waiting-activity';return w.status}
 const costs=w.quote.members.map(m=>m.total);if(costs.some((v,i)=>!Number.isFinite(v)||v>s.policy.caps[i]||(s.policy.timing==='wait'&&v>s.policy.targets[i]))){w.status='watching';return w.status}
 w.status='ready';if(s.policy.action==='prepare')prepare(s,now);return w.status;
}
export function prepare(s,now=Date.now()){
 if(s.orders?.token===s.watch?.token&&s.watch?.status==='ordered')return s.orders;
 if(s.policy?.action!=='prepare')throw Error('这份委托只允许提醒，升级为准备清单需要两人重新同意。');
 if(!s.watch||s.watch.status!=='ready')throw Error('先等报价、必去活动及授权条件全部满足。');
 const w=s.watch;if(now>=s.policy.deadline||now-w.quoteAt>10*60000||w.token!==scope(s))throw Error('委托或报价已过期，请重新核对。');
 // The ready state is rechecked even for a direct/manual prepare action.
 if(JSON.stringify(spec(w.quote))!==JSON.stringify(spec(currentPlan(s))))throw Error('航班或住宿变化，需要重新确认。');
 if(!s.policy.activitiesReady||w.quote.members.some((m,i)=>!Number.isFinite(m.total)||m.total>s.policy.caps[i]||(s.policy.timing==='wait'&&m.total>s.policy.targets[i])))throw Error('当前不满足委托条件。');
 const items=w.quote.members.flatMap(m=>['outbound','return'].map(d=>({id:`SIM-${m.memberId}-${d}`,label:m.name+' · '+(d==='outbound'?'去程':'返程'),amount:m[d].price,status:'pending',owner:m.name})));
 items.push({id:'SIM-HOTEL',label:'共同住宿 · '+s.result.joint.nights+'晚',amount:w.quote.hotelTotal,status:'pending',owner:s.request.members[0].name+'先付，双方均摊'});
 s.orders={mode:'simulation',token:w.token,createdAt:now,expiresAt:now+15*60000,status:'pending',items,total:items.reduce((a,i)=>a+i.amount,0),tripTotal:w.quote.total};w.status='ordered';log(s,'已生成模拟机酒清单。没有真实下单、占位或扣款。',now);return s.orders;
}
export function event(s,type,now=Date.now()){
 if(!s.watch)throw Error('先由双方确认并开始委托。');const w=s.watch;
 if(type==='cancel'){if(w.status==='paid')throw Error('模拟已完成，请开启新一趟演练。');w.status='cancelled';if(s.orders)s.orders.status='cancelled';log(s,'已撤回本地委托；后续事件不再执行。',now);return}
 if(['cancelled','paid','expired','partial-failure','ordered'].includes(w.status))throw Error('这份委托已进入清单或结束，请先处理当前状态。');
 if(type==='pause'){w.status='paused';log(s,'已暂停委托。',now);return}
 if(type==='resume'){if(w.status!=='paused')throw Error('当前没有暂停');w.status='watching';log(s,'恢复委托，并重新检查范围与时效。',now);return evaluateWatch(s,now)}
 if(w.status==='paused')throw Error('先恢复委托，再演练变化。');
 if(type==='expire'){s.policy.deadline=now-1;w.token=scope(s);w.status='expired';log(s,'演练：委托到期，不再准备订单。',now);return}
 if(w.status==='needs-review')throw Error('班次已变化，需要回到方案重新共同确认。');
 if(type==='activity'){s.policy.activitiesReady=true;log(s,'演练：必去项目名额已落实。没有真实预约。',now)}
 else if(type==='route'){const m=w.quote.members[0];m.outbound.departure=m.outbound.departure.replace(/ \d\d:\d\d:/,' 18:00:');m.outbound.startAt=at(s.result.joint.start,'18:00');m.outbound.price=Math.max(50,m.outbound.price-50);m.transport=m.outbound.price+m.return.price;m.total=m.transport+m.hotelShare+m.reserve+m.fareBuffer;w.quote.total=w.quote.members.reduce((a,p)=>a+p.total,0);log(s,'演练：更便宜的替代航班改到18:00起飞。',now)}
 else if(type==='drop'||type==='rise'){
  const delta=type==='drop'?-70:220;
  w.quote.members.forEach(m=>{for(const d of ['outbound','return'])m[d].price=Math.max(50,m[d].price+delta);m.transport=m.outbound.price+m.return.price;m.total=m.transport+m.hotelShare+m.reserve+m.fareBuffer});w.quote.total=w.quote.members.reduce((a,m)=>a+m.total,0);w.quoteAt=now;log(s,type==='drop'?'演练：每人的往返交通合计降价140元。':'演练：每人的往返交通合计涨价440元。',now);
 }else if(type!=='refresh')throw Error('未知演练事件');else{w.quoteAt=now;log(s,'演练：复核本地示例报价。',now)}
 return evaluateWatch(s,now);
}
export function pay(s,now=Date.now()){
 const o=s.orders;if(!o||o.status!=='pending'||s.watch?.status!=='ordered')throw Error('清单尚未齐备，或有失败/撤回。');if(now>=o.expiresAt){o.status='expired';throw Error('模拟清单已过期，请回到方案重新核对。')};if(o.token!==scope(s))throw Error('委托条件改变，不能继续付款。');o.status='paid';o.items.forEach(i=>i.status='paid');s.watch.status='paid';log(s,'已完成本地模拟确认，没有扣款。',now);
}
export function orderFailure(s,now=Date.now()){if(!s.orders||s.orders.status!=='pending')throw Error('当前没有待处理的模拟清单。');s.orders.items.at(-1).status='failed';s.orders.status='partial-failure';s.watch.status='partial-failure';log(s,'演练：酒店单失败。其他项仍待处理，停止整趟付款；没有执行真实取消。',now)}
