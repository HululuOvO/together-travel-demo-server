import {transport} from './transport.mjs';

// Public Pages and the server's /rehearsal/ route share the same local cases.
// Merely opening this guide never creates a trip or calls a provider.
const demoBase=transport.isShowcase?'./':transport.urlFor('/rehearsal/');
for(const link of document.querySelectorAll('[data-demo-path]')){
 link.href=demoBase+link.dataset.demoPath;
}
// The live-model path exists only where the server offers its credential-free judge channel.
const live=transport.isShowcase?transport.judgeLive===true:await fetch(transport.apiURL('/api/v4/config')).then(r=>r.json()).then(c=>c.judgeLive===true,()=>false);
for(const el of document.querySelectorAll('[data-live-only]'))el.hidden=!live;
for(const el of document.querySelectorAll('[data-live-hide]'))el.hidden=live;
