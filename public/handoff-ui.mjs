const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>Number.isFinite(value)?`¥${value.toLocaleString('zh-CN',{maximumFractionDigits:2})}`:'—';
const labels={missing:'待核对',partial:'待补齐',recorded:'已核对',stale:'需重核'};
const official=url=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&/^(?:[a-z0-9-]+\.)*(?:fliggy|feizhu)\.com$/i.test(u.hostname)?u.href:'';}catch{return '';}};
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;

export function renderHandoff(room){
 const h=room.handoff;
 if(!h||['no-plan','stale-plan'].includes(h.status)){
  return `<section class="panel action-hero-card"><div><h2>核价交接</h2></div><div class="inline-actions"><button class="primary" data-action="view:plan">先选方案 →</button><button class="secondary" data-action="export-pdf">导出 PDF</button></div></section>`;
 }
 return `<section class="handoff-summary panel"><div><h2>核价交接 · ${h.completed}/${h.items.length}</h2></div><div class="inline-actions"><button class="secondary" data-action="export-pdf">导出 PDF</button><button class="text" data-action="handoff-export">文本备份</button></div></section>
 <div class="handoff-items">${h.items.map((item,index)=>{
  const r=item.record||{},url=official(item.sourceUrl)||'https://www.fliggy.com/';
  const assigned=room.members.find(m=>m.id===item.assignedTo)?.name||'成员';
  return `<article class="panel handoff-item"><header><div><span class="section-label">${String(index+1).padStart(2,'0')} · ${esc(assigned)}</span><h2>${esc(item.label)}</h2></div><span class="pill ${item.status==='recorded'?'good':'warm'}">${labels[item.status]||'待核对'}</span></header>
  <div class="inline-actions"><a class="button secondary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">查看原价 ↗</a>${r.total?`<strong class="handoff-val">${money(r.total)}</strong>`:''}</div>
  ${item.canEdit?`<details ${item.status==='recorded'?'':'open'}><summary>${item.status==='recorded'?'修改金额':'填写金额'}</summary><form class="handoff-form">
   ${hidden('planVersion',h.planVersion)}${hidden('conditionVersion',h.conditionVersion)}${hidden('itemKey',item.key)}${hidden('identity',item.identity)}
   <div class="form-grid"><label class="field"><span>金额（元）</span><input name="total" type="number" min="0.01" max="10000000" step="0.01" value="${esc(r.total??'')}" placeholder="总金额"></label><label class="field"><span>链接</span><input name="sourceUrl" type="url" maxlength="2048" value="${esc(r.sourceUrl||'')}" placeholder="https://…"></label></div>
   <div class="checks">${item.checks.map(check=>`<label class="check"><input type="checkbox" name="${esc(check.key)}" ${r.checks?.[check.key]?'checked':''}><span>${esc(check.label)}</span></label>`).join('')}</div>
   <label class="field"><span>备注</span><input name="note" type="text" maxlength="200" value="${esc(r.note||'')}" placeholder="选填"></label>
   <button type="submit" class="primary">保存</button>
  </form></details>`:`<p class="handoff-owner">${esc(assigned)}负责</p>`}</article>`;
 }).join('')}</div>`;
}

export function downloadHandoff(room){
 const data=room.handoff?.export;if(!data)return;
 const text=typeof data==='string'?data:[`${data.title} · 核价清单`,`方案 v${data.planVersion}`,`合计：${money(data.total)}`,'',...data.items.flatMap(i=>[i.label,`负责：${i.assignedToName}`,`状态：${labels[i.status]||i.status}`,...(i.record?[`金额：${money(i.record.total)}`]:[]),''])].join('\n');
 const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');
 a.href=url;a.download='一起去玩-核价清单.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
