import {apiReadiness} from '../group-provider.mjs';
try {
 const result=await apiReadiness();
 console.log(JSON.stringify(result,null,2));
 process.exitCode=result.configured?0:2;
} catch {console.error('本机API配置检查失败，请核对.env.local格式；未输出任何密钥。');process.exitCode=2;}
