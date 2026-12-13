import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const url=new URL('../extension/manifest.json',import.meta.url);
const m=JSON.parse(await readFile(url,'utf8'));
const id=createHash('sha256').update(Buffer.from(m.key,'base64')).digest('hex').slice(0,32)
  .replace(/[0-9a-f]/g,x=>String.fromCharCode(97+parseInt(x,16)));
if(process.argv.length===2){console.log('Backwall dev extension ID: '+id);process.exit(0);}
const client=process.argv[2];
if(!/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(client)) {
  console.error('Provide the Google Chrome Extension OAuth client ID, not a secret.');process.exit(1);
}
m.oauth2.client_id=client;
await writeFile(url,JSON.stringify(m,null,2)+'\n');
console.log('Configured the OAuth client for extension '+id+'. Reload Backwall in Chrome.');
