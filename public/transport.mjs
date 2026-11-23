// Resolve against the module, so /together/ and local / use the same application.
const base=new URL('.',import.meta.url).pathname.replace(/\/$/,'');
export const transport = {
 isShowcase:false, storagePrefix:'together-v4'+base, home:base+'/',
 path:()=>location.pathname.slice(base.length)||'/',
 urlFor:path=>base+path,
 apiURL:path=>base+path,
 setRoute:(view,path)=>history.replaceState({view},'',path?base+path:undefined),
 request:null
};
