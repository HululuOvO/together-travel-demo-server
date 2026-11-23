export const schemaVersion=1;
export function initialState(){return {schemaVersion,revision:1,stage:'people',active:0,destination:'成都',start:'2026-10-23',end:'2026-10-25',members:[{name:'小林',origin:'上海',budget:1800,earliest:'17:30',latest:'23:00',prefs:'想看展、慢慢逛，不坐红眼航班',redEye:false},{name:'阿岚',origin:'深圳',budget:2300,earliest:'17:00',latest:'23:00',prefs:'想吃当地小店，三星堆一定要去',redEye:false}],ideas:[{id:'museum',title:'三星堆 · 周六上午',note:'阿岚想去；预留往返交通时间。时间和价格均为情境数据。',votes:['like','must'],cost:120},{id:'walk',title:'街巷散步与小店',note:'周六傍晚一起慢慢走，不把日程排满。',votes:['must','like'],cost:0}],critical:'waiting',discount:0,approvals:[null,null],orders:[],events:[],memory:[null,null],brief:'我们从上海和深圳出发，10月23日晚上走，25日回来。小林1800元，阿岚2300元。想去成都逛逛，三星堆一定要去，别坐红眼航班。'};}
const minutes=s=>{const [h,m]=String(s).split(':').map(Number);return h*60+m};
export const money=n=>new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',maximumFractionDigits:0}).format(n);
const table={上海:{成都:[580,820],长沙:[480,660]},深圳:{成都:[840,1100],长沙:[420,620]},北京:{成都:[890,1160],长沙:[790,980]},杭州:{成都:[650,900],长沙:[500,720]}};
export function candidates(member,destination,discount=0){const p=table[member.origin]?.[destination];if(!p)return [];return [
{id:'early',title:'更便宜，但要提前出发',fare:Math.max(100,p[0]-discount),depart:'16:00',arrival:'19:00',returnArrival:'22:10',mode:'航班',nonRefundable:true},
{id:'evening',title:'下班后出发',fare:Math.max(100,p[1]-discount),depart:member.origin==='深圳'?'19:00':'19:30',arrival:member.origin==='深圳'?'22:00':'21:30',returnArrival:'22:10',mode:'航班',nonRefundable:true},
{id:'late',title:'晚归低价',fare:Math.max(100,p[0]+50-discount),depart:'21:00',arrival:'23:50',returnArrival:'00:40',nextDay:true,mode:'航班',nonRefundable:true}];}
export function evaluate(s){const problems=[];const plans=[];const criticalRequired=s.ideas.some(i=>i.id==='museum'&&i.votes.includes('must'));
if(!/^\d{4}-\d{2}-\d{2}$/.test(s.start)||!/^\d{4}-\d{2}-\d{2}$/.test(s.end)||Date.parse(s.end)-Date.parse(s.start)!==172800000)problems.push('这个最小版本只支持 3 天 2 晚；请选相隔两天的日期。');
if(s.start<new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}))problems.push('出发日期已过去，请选择未来的日期。');
for(let i=0;i<2;i++){const m=s.members[i];const options=candidates(m,s.destination,i===0?s.discount:0);const reviewed=options.map(o=>({...o,reasons:[...(minutes(o.depart)<minutes(m.earliest)+120?['出发前不足 2 小时交通/值机余量']:[]),...(o.nextDay||minutes(o.returnArrival)>minutes(m.latest)?['返程晚于本人截止时间']:[]),...(m.redEye===false&&(minutes(o.arrival)>23*60||o.nextDay)?['不接受深夜/跨日航班']:[])]}));const route=reviewed.filter(o=>!o.reasons.length).sort((a,b)=>a.fare-b.fare)[0];
const activities=s.ideas.filter(a=>!a.votes.includes('avoid')).reduce((n,a)=>n+a.cost,0);const shared=420;const living=360;const total=(route?.fare||0)+shared+living+activities;
if(!route)problems.push(`${m.name}：没有满足时间限制的交通；可以调整出发日或本人时间。`);
if(m.budget!==null&&(!Number.isFinite(m.budget)||m.budget<0))problems.push(`${m.name}：预算需要是非负金额，或留空让系统估算。`);
if(route&&m.budget!==null&&total>m.budget)problems.push(`${m.name}预计 ${money(total)}，超过本人预算 ${money(total-m.budget)}。`);
plans.push({member:m,route,reviewed,shared,living,activities,total});}
for(const idea of s.ideas)if(idea.votes.includes('must')&&idea.votes.includes('avoid'))problems.push(`「${idea.title}」有人必去、有人不想去，需要先协商。`);
if(plans.every(p=>p.route)&&Math.abs(minutes(plans[0].route.arrival)-minutes(plans[1].route.arrival))>90)problems.push('两人的到达间隔超过 90 分钟，需要换交通或单独确认等待。');
const total=plans.reduce((n,p)=>n+p.total,0), combined=s.members.reduce((n,m)=>n+(m.budget??0),0);
return {plans,problems,total,criticalRequired,canApprove:!problems.length,naiveAccept:s.members.every(m=>m.budget!==null)&&total<=combined,ready:!problems.length&&s.approvals.every(v=>v===s.revision)&&(!criticalRequired||s.critical==='confirmed')};}
export function changed(s,label){s.revision++;s.approvals=[null,null];if(s.orders.length)s.events.unshift('旧版本模拟订单已作废；未进行任何真实取消。');s.orders=[];s.events.unshift(label);s.events=s.events.slice(0,12);return s;}
export function approve(s,index){if(!evaluate(s).canApprove)throw Error('请先解决个人条件冲突。');s.approvals[index]=s.revision;return s;}
export function generateOrders(s,now=Date.now()){const result=evaluate(s);if(!result.ready)throw Error('还需解决条件、两人确认或必去项目依赖。');if(s.orders.length){if(s.orders.some(o=>['expired','failed'].includes(orderStatus(o,now))))throw Error('模拟清单已失效，请在最后确认页重新核对方案。');return s.orders;}s.orders=[...result.plans.map((p,i)=>({id:`SIM-v${s.revision}-flight-${i}`,label:`${p.member.name} · 模拟往返机票`,amount:p.route.fare})),{id:`SIM-v${s.revision}-hotel`,label:'两人 · 模拟酒店 2 晚',amount:840},...(result.plans[0].activities?[{id:`SIM-v${s.revision}-ticket`,label:'两人 · 模拟活动门票',amount:result.plans[0].activities*2}]:[])].map(o=>({...o,status:'pending',expiresAt:now+15*60*1000}));s.events.unshift('已生成本地模拟待付款清单，没有向商家提交订单。');return s.orders;}
export function orderStatus(o,now=Date.now()){return o.status==='pending'&&now>=o.expiresAt?'expired':o.status;}
export function simulatePayment(s,now=Date.now()){if(!s.orders.length||s.orders.some(o=>orderStatus(o,now)!=='pending'))throw Error('有订单失效或失败，请重新检查并生成。');s.orders.forEach(o=>o.status='paid');s.events.unshift('模拟付款完成；未发生扣款。');return s;}
