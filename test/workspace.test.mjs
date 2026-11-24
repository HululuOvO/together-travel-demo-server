import test from 'node:test';
import assert from 'node:assert/strict';
import {nextTask,journeyProgress} from '../public/workspace-model.mjs';
const base=()=>({viewerId:'a',isOwner:true,destination:'成都',stage:'collecting',conditionVersion:1,ideas:[],readyErrors:[],members:[{id:'a',name:'甲',joined:true,confirmed:true,profile:{destinations:['成都']}},{id:'b',name:'乙',joined:true,confirmed:true,profile:{destinations:['成都']}}]});
test('overview asks each person to confirm their own conditions before progressing',()=>{
 const r=base();r.members[0].confirmed=false;assert.equal(nextTask(r).view,'mine');assert.equal(journeyProgress(r)[0].done,false);
 r.members[0].confirmed=true;r.members[1].joined=false;r.members[1].confirmed=false;
 assert.match(nextTask(r).title,/乙/);assert.equal(nextTask(r).label,'查看邀请');
 r.isOwner=false;assert.equal(nextTask(r).label,'一起整理愿望');
});
test('overview distinguishes missing own vote and a shared conflict from a ready plan',()=>{
 const r=base();r.ideas=[{votes:{b:'like'}}];assert.equal(nextTask(r).view,'team');assert.match(nextTask(r).title,/等你表态/);
 r.ideas[0].votes.a='avoid';r.readyErrors=['必去与不去冲突'];assert.match(nextTask(r).body,/冲突/);
 r.ideas=[];r.readyErrors=[];assert.equal(nextTask(r).view,'plan');
});
test('overview does not suggest granting an obsolete plan',()=>{
 const r=base();r.plan={version:1,conditionVersion:0};r.changeReason='乙改了出发时间';
 assert.equal(nextTask(r).view,'plan');assert.equal(journeyProgress(r)[1].done,false);assert.equal(nextTask(r).body,r.changeReason);
 r.plan.conditionVersion=1;assert.equal(nextTask(r).view,'watch');
 r.members[0].consent={planVersion:1};assert.match(nextTask(r).title,/等乙/);
});
test('authorized group sees a real watch status, not a repeated consent prompt',()=>{
 const r=base();r.plan={version:2,conditionVersion:1};r.members.forEach(m=>m.consent={planVersion:2});r.watch={status:'watching'};
 assert.equal(nextTask(r).tone,'good');assert.equal(journeyProgress(r)[2].done,true);assert.equal(journeyProgress(r)[3].done,false);
 r.watch.status='waiting-data';assert.match(nextTask(r).title,/报价/);
 r.watch.status='waiting-activity';assert.equal(nextTask(r).view,'team');r.isOwner=false;assert.equal(nextTask(r).view,'watch');
 r.watch.status='paused';assert.match(nextTask(r).title,/暂停/);
});
test('order handoff routes by payer, keeps changed old orders visible, and stops prompting after completion',()=>{
 const r=base();r.batch={items:[{ownerId:'a',status:'paid'},{ownerId:'b',status:'pending'}]};r.stage='orders';
 assert.match(nextTask(r).title,/等朋友/);assert.equal(nextTask(r).view,'book');
 r.viewerId='b';assert.match(nextTask(r).title,/1 项/);
 r.batch.needsReview=true;assert.match(nextTask(r).title,/保留已付/);assert.equal(nextTask(r).view,'plan');
 r.batch.needsReview=false;r.batch.items[1].status='paid';r.stage='completed';
 assert.equal(nextTask(r).label,'查看出行清单');assert.equal(journeyProgress(r)[4].done,true);
});
test('a partial order problem takes priority over another member pending payment',()=>{
 const r=base();r.stage='orders';r.batch={items:[{ownerId:'a',status:'cancelled'},{ownerId:'b',status:'pending'}]};
 assert.match(nextTask(r).title,/需要补齐/);assert.match(nextTask(r).body,/付款已暂停/);
 r.viewerId='b';assert.match(nextTask(r).title,/等朋友补齐/);assert.equal(nextTask(r).view,'book');
 r.batch.items[0].status='pending';assert.match(nextTask(r).title,/1 项预订待处理/);
});
