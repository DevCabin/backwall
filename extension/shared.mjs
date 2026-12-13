import {sharedOrigin as base} from "./shared-config.mjs";
export const sharedConfigured=typeof base==='string'&&base.length>0;
const storeKey='backwall:share-session';
const newVerifier=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const digest=async v=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
export async function clearShared(){
  const s=(await chrome.storage.session.get(storeKey))[storeKey];
  await chrome.storage.session.remove(storeKey);
  if(s?.token&&sharedConfigured)await rpc('disconnect',{},s.token).catch(()=>{});
}
async function rpc(action,data,token){
  const res=await fetch(base+'/v1/'+action,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data),cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)});
  const result=await res.json();
  if(!res.ok){
    if(res.status===401)await chrome.storage.session.remove(storeKey);
    throw new Error(typeof result.error==='string'?result.error:'Sharing is unavailable.');
  }
  return result;
}
export async function connectShared(account,guard){
  if(!sharedConfigured)throw new Error('The sharing service has not been configured.');
  const verifier=newVerifier();
  const url=base+'/oauth/start?'+new URLSearchParams({challenge:await digest(verifier),email:account.email});
  const final=await chrome.identity.launchWebAuthFlow({url,interactive:true});
  const redirect=chrome.identity.getRedirectURL('shared'), result=new URL(final);
  if(result.origin+result.pathname!==redirect)throw new Error('Invalid sharing sign-in.');
  const code=new URLSearchParams(result.hash.slice(1)).get('code');
  const s=await rpc('exchange',{code,verifier});
  if(s.sub!==account.sub){await rpc('disconnect',{},s.token).catch(()=>{});throw new Error('Choose the same Google account you connected to Backwall.');}
  try{await guard();}catch(error){await rpc('disconnect',{},s.token).catch(()=>{});throw error;}
  await chrome.storage.session.set({[storeKey]:s});
  return {connected:true};
}
export async function sharedRequest(account,action,data){
  if(!sharedConfigured)return {configured:false};
  const s=(await chrome.storage.session.get(storeKey))[storeKey];
  if(!s||s.sub!==account.sub){
    if(action==='list')return {configured:true,connected:false};
    throw new Error('Connect sharing first.');
  }
  try{return {...await rpc(action,data,s.token),configured:true,connected:true};}
  catch(error){
    if(action==='list'&&!(await chrome.storage.session.get(storeKey))[storeKey])return {configured:true,connected:false};
    throw error;
  }
}
