import {modelJSON} from './integration.mjs';
import {cleanDraft,mergeDraft,nextQuestion,flowAnswer,ruleTurn} from './public/intake-model.mjs';
export async function interpretIntake(input,{model=modelJSON,now=Date.now()}={}){
 const turns=input?.turns;
 if(!Array.isArray(turns)||!turns.length||turns.length>20||turns.some(t=>!['user','assistant'].includes(t?.role)||typeof t.text!=='string'||!t.text.trim()||t.text.length>1800)||JSON.stringify(turns).length>16000){const e=Error('对话过长或格式不正确，请分段整理或直接核对条件。');e.status=400;throw e;}
 const previous=cleanDraft(input.draft),personal=input.personal===true;
 const {output,receipt}=await model('你是一起去玩的需求整理助手。回答用户的旅行流程问题，并从对话里提取当前说话者明确表达的需求，返回JSON {answer:string,setup:{name?:string,count?:number,arrangement?:"organizer"|"shared",destination?:string},requirements:{origin?:string,destinations?:string[],start?:"YYYY-MM-DD",end?:"YYYY-MM-DD",budget?:number|null,earliest?:"HH:mm",latest?:"HH:mm",directOnly?:boolean,noRedEye?:boolean,prefs?:string,likes?:string[],musts?:string[],avoids?:string[]}}。likes是想去/喜欢，musts是明确一定要去，avoids是明确不想去/不能接受；可撤销清空为[]，不得把普通喜欢升级成必须。未说的字段不要输出；新说法可更正旧草稿。个人预算不等于全组总预算，不得平分总预算，也不得把朋友的城市/预算/偏好写入当前说话者。无预算上限只有明确说明才写null。日期含糊先问清，不能替用户选；下个周末如转成日期应在回答标明解释。earliest是出发日最早起飞，latest是返回日最晚落地，下班/到家时间不可直接当作机场时刻。但用户说“X点之后才能走/周六中午才能走/下午才出得了门”这类最早能出发的时刻时，必须写成earliest（HH:mm，中午=12:00，下午=14:00，晚上=19:00）并同时把出发日写进start，不能只写进prefs；“别太早起”等泛泛偏好才写prefs。可以聊1-10位成人、中国及全球任意旅行目的地、一周内至少一晚的旅行；其他范围如实说明暂不支持，不偷换目的地。助手的建议/上文草稿不是用户确认。不能自己添加航班限制或默认预算，不能确认条件、授权、安排真实订单、扣款、查价格。公开演练与本机真实候选有区别：真实候选只用FlyAI搜索价，未获全税费/房型库存时保持待核价，订单始终模拟。answer只简短回答用户主动提出的问题或复述新信息，不要提问；后续缺项由程序追问。朋友的需求留给朋友本人，不向当前说话者追问朋友未确认的预算。',{
  today:new Date(now+8*3600000).toISOString().slice(0,10),personal,previous,turns
 });
 const patch=cleanDraft(output);
 // A model sometimes supplies a trip title as a person's name. Names require an explicit user phrase.
 delete patch.setup.name;
 const named=turns.filter(t=>t.role==='user').map(t=>t.text).reverse().join('\n').match(/(?:我叫|叫我)([^，,。；;\s]{1,10})/);
 if(named)patch.setup.name=named[1];
 const lastUser=turns.filter(t=>t.role==='user').at(-1)?.text||'';
 // Preserve literal preference phrases if the model omitted a field; these remain reviewable drafts.
 if(!/[?？]|比如|假如|假设/.test(lastUser)){const explicit=ruleTurn({draft:cleanDraft()},lastUser,{personal,now}).draft.requirements;for(const k of ['likes','musts','avoids'])if(!Object.hasOwn(patch.requirements,k)&&explicit[k]?.length)patch.requirements[k]=explicit[k];}
 const draft=mergeDraft(previous,patch),next=nextQuestion(draft,{personal,now});
 const answer=flowAnswer(lastUser)||(typeof output.answer==='string'?output.answer.trim().slice(0,1200):'已经整理到草稿。未明确说出的条件留给你核对，不会替同行者确认。');
 return {draft,pending:next.key,answer:[answer,next.key==='ready'?'':next.text].filter(Boolean).join('\n'),source:'bailian',receipt};
}
