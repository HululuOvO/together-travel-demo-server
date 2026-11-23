import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url),out=new URL('dist/',root);
await mkdir(out,{recursive:true});
await mkdir(new URL('assets/',out),{recursive:true});
for(const asset of ['hero-travel-bg.svg','cover-banner-bg.svg','ink-hero-bg.svg','ink-cover-bg.svg','page-ink-bg.svg'])await copyFile(new URL('public/assets/'+asset,root),new URL('assets/'+asset,out));
for(const name of ['review.html','review.mjs','review.css','change-comparison.mjs','change-comparison.css','handoff-ui.mjs','handoff.css','ai-itinerary.mjs','destinations.mjs','booking-hook.mjs','group-app.mjs','group.css','workspace-model.mjs','intake-model.mjs','intake-ui.mjs','guide.html','studio.html','studio.mjs'])await copyFile(new URL('public/'+name,root),new URL(name,out));
for(const name of ['group-handoff.mjs','group-core.mjs','group-engine.mjs','group-policy.mjs'])await copyFile(new URL(name,root),new URL(name,out));
for(const name of ['transport.mjs','demo-store.mjs']){const text=await readFile(new URL('pages/'+name,root),'utf8');await writeFile(new URL(name,out),text.replace("from '../group-core.mjs'","from './group-core.mjs'").replace("from '../conversation.mjs'","from './conversation.mjs'").replace("from '../public/intake-model.mjs'","from './intake-model.mjs'"));}
await writeFile(new URL('conversation.mjs',out),(await readFile(new URL('conversation.mjs',root),'utf8')).replace("'./public/intake-model.mjs'","'./intake-model.mjs'"));
const index=(await readFile(new URL('public/index.html',root),'utf8')).replace('href="/group.css"','href="./group.css"').replace('src="/group-app.mjs"','src="./group-app.mjs"');
await writeFile(new URL('index.html',out),index);
await writeFile(new URL('.nojekyll',out),'');
console.log('Pages build: '+fileURLToPath(out));
