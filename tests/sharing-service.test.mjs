import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createBackwall} from '../service/server.mjs';
const origin='https://backwall.example.com',extensionId='a'.repeat(32),
  sender='owner@example.com',recipient='reader@example.com', outsider='other@example.com',
  identities={owner:{sub:'101',email:sender,email_verified:true},reader:{sub:'202',email:recipient,email_verified:true},
    other:{sub:'303',email:outsider,email_verified:true}};
const page='https://example.com/a-page', phrase='this secret must only be in the side panel';
const hash=s=>createHash('sha256').update(s).digest('hex');
test('two-account notice-only sharing, page isolation, revocation, and no mail payload leak',async()=>{
  const mails=[];
  const server=createBackwall({origin,extensionId,clientId:'test',clientSecret:'test',mailKey:'test',mailFrom:'Backwall <notice@example.com>',database:':memory:',testUsers:[sender,recipient,outsider]},{
    fetcher:async (url,req)=>{
      if(url==='https://oauth2.googleapis.com/token'){
        assert.ok(req.body.get('code_verifier'));
        return Response.json({access_token:req.body.get('code')});
      }
      if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json(identities[req.headers.authorization.split(' ')[1]]);
      if(url==='https://api.resend.com/emails'){mails.push(JSON.parse(req.body));return Response.json({id:'test-mail'});}
      throw new Error('unexpected remote');
    }
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port, ext='chrome-extension://'+extensionId;
  const get=(url)=>fetch(root+url,{redirect:'manual'});
  const post=(action,body,token,from=ext)=>fetch(root+'/v1/'+action,{method:'POST',headers:{origin:from,'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  async function signIn(id,address){
    const verifier='b'.repeat(43), challenge=createHash('sha256').update(verifier).digest('base64url');
    const start=await get('/oauth/start?challenge='+challenge+'&email='+encodeURIComponent(address));
    assert.equal(start.status,302);
    const google=new URL(start.headers.get('location'));
    assert.equal(google.searchParams.get('scope'),'openid email');
    const cb=await get('/oauth/callback?state='+google.searchParams.get('state')+'&code='+id);
    assert.equal(cb.status,302);
    const handoff=new URL(cb.headers.get('location'));
    assert.equal(handoff.hostname,extensionId+'.chromiumapp.org');
    const code=new URLSearchParams(handoff.hash.slice(1)).get('code');
    assert.equal((await post('exchange',{code,verifier:'z'.repeat(43)})).status,401);
    const verified=await post('exchange',{code,verifier});assert.equal(verified.status,200);
    assert.equal((await post('exchange',{code,verifier})).status,401);
    return (await verified.json()).token;
  }
  try{
    const a=await signIn('owner',sender), b=await signIn('reader',recipient), x=await signIn('other',outsider);
    assert.equal((await post('list',{pageKey:hash(page)},null)).status,401);
    assert.equal((await post('list',{pageKey:hash(page)},b,'https://example.com')).status,404);
    assert.equal((await post('share',{page:page+'?token=secret',email:recipient,text:phrase},a)).status,400);
    assert.deepEqual(mails,[]);
    const created=await post('share',{page,email:recipient,text:phrase},a);
    assert.equal(created.status,201);
    const sent=await created.json();assert.equal(sent.notificationAccepted,true);
    assert.equal(mails.length,1);assert.deepEqual(mails[0].to,[recipient]);
    assert.equal(mails[0].html,undefined);assert.ok(mails[0].text.includes(sender));assert.ok(mails[0].text.includes(page));
    assert.doesNotMatch(JSON.stringify(mails[0]),/this secret|drive\.google\.com/);
    const list=async(token,p=page)=>(await (await post('list',{pageKey:hash(p)},token)).json());
    assert.equal((await list(b)).incoming[0].text,phrase);
    assert.deepEqual((await list(x)).incoming,[]);
    assert.deepEqual((await list(b,page+'/elsewhere')).incoming,[]);
    assert.equal((await post('revoke',{id:sent.id},b)).status,404);
    assert.equal((await post('revoke',{id:sent.id},a)).status,200);
    assert.deepEqual((await list(b)).incoming,[]);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
