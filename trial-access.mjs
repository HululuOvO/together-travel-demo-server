import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
const equal=(a,b)=>timingSafeEqual(createHash('sha256').update(String(a||'')).digest(),createHash('sha256').update(String(b||'')).digest());
export function trialAccess({key='',basePath='',clock=()=>Date.now()}={}){
 const attempts=new Map(),sign=value=>createHmac('sha256',key).update(value).digest('base64url');
 const clientKey=req=>{
  const remote=req.socket?.remoteAddress||'client';
  if(['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote)){
   const forwarded=String(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean);
   if(forwarded.length)return forwarded.at(-1);
  }
  return remote;
 };
 const granted=req=>{
  if(!key)return true;
  const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('together_trial='))?.slice(15)||'';
  const [until,mac]=cookie.split('.');
  return /^\d+$/.test(until)&&Number(until)>clock()&&Number(until)<=clock()+8*86400000&&equal(mac,sign(until));
 };
 return {required:!!key,granted,
  open(req,supplied){
   const id=clientKey(req),minute=Math.floor(clock()/60000);
   const count=attempts.get(id);if(count?.minute===minute&&count.calls>=10)throw Object.assign(Error('请稍后再打开访问链接。'),{status:429});
   if(attempts.size>500)attempts.clear();attempts.set(id,{minute,calls:count?.minute===minute?count.calls+1:1});
   if(!key||!equal(supplied,key))throw Object.assign(Error('请使用发起人提供的访问链接打开。'),{status:403});
   const until=String(clock()+7*86400000);
   return `together_trial=${until}.${sign(until)}; Path=${basePath||''}/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;
  }
 };
}
