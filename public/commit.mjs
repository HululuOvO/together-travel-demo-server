import {requestKey} from './planner.mjs';
export const MAX_AGE=10*60000;
export function planGate(input,result,selected,approvals,now=Date.now(),activitiesReady=false){
 const p=result?.plans?.find(p=>p.id===selected),issues=[];
 if(!result||result.requestKey!==requestKey(input))issues.push('条件已变更，请重新生成共同方案。');
 if(!p)issues.push('请先选择真实查询生成的共同方案。');
 if(result&&(!Number.isFinite(Date.parse(result.createdAt))||now-Date.parse(result.createdAt)>MAX_AGE))issues.push('结果超过10分钟，请重新查询。此时限是本地复核规则，不代表锁价。');
 if(p&&!p.feasible)issues.push('价格尚不完整或至少一人超预算，暂不能生成整趟模拟清单。');
 if(input.ideas?.some(i=>i.votes.includes('must'))&&!activitiesReady)issues.push('存在必去活动，先核实档期；演示中须显式模拟名额确认。');
 const token=result&&p?result.id+'|'+p.id:null;
 if(!token||approvals.length!==2||!approvals.every(a=>a===token))issues.push('需要两人确认同一个版本。');
 return {ready:!issues.length,issues,plan:p,token};
}
export function mockOrders(input,result,selected,approvals,now=Date.now(),activitiesReady=false){
 const g=planGate(input,result,selected,approvals,now,activitiesReady);if(!g.ready)throw Error(g.issues[0]);
 const items=g.plan.members.flatMap(m=>['outbound','return'].map(d=>({label:`${m.name} · ${d==='outbound'?'去程':'回程'} ${m[d].flight}`,amount:m[d].price})));
 items.push({label:g.plan.hotel.name+' · 共同酒店（起价估算）',amount:g.plan.hotelTotal});
 return {token:g.token,createdAt:now,expiresAt:now+15*60000,status:'pending',items:items.map((o,i)=>({...o,id:`SIM-${result.id.slice(0,8)}-${i+1}`})),notice:'本地模拟清单，无真实订单、锁价、库存占用或扣款。'};
}
