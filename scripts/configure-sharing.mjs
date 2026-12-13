import {readFile,writeFile} from 'node:fs/promises';
const raw=process.argv[2], u=new URL(raw);
if(u.origin!==raw||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))throw Error('Pass a bare HTTPS service origin (or loopback HTTP for local testing).');
const url=new URL('../extension/manifest.json',import.meta.url);
const m=JSON.parse(await readFile(url,'utf8'));
m.host_permissions=m.host_permissions.filter(v=>v==='https://www.googleapis.com/*'||v==='https://openidconnect.googleapis.com/*');
m.host_permissions.push(u.protocol+'//'+u.hostname+'/*');
await writeFile(url,JSON.stringify(m,null,2)+'\n');
await writeFile(new URL('../extension/shared-config.mjs',import.meta.url),'export const sharedOrigin='+JSON.stringify(raw)+';\n');
