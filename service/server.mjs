import {createServer} from 'node:http';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';

const key=()=>randomBytes(32).toString('base64url');
const hash=(s)=>createHash('sha256').update(s).digest('base64url');
const pageHash=s=>createHash('sha256').update(s).digest('hex');
const opaque=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const email=s=>typeof s==='string'&&s.length<=254&&/^[\w.+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(s)?s.toLowerCase():null;
function pageFor(raw){
  if(typeof raw!=='string'||raw.length>2048)return null;
  try{
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port||
       !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)||/\.(internal|local|localhost|test|invalid|example)$/i.test(u.hostname))return null;
    return u.origin+u.pathname;
  }catch{return null;}
}
const err=(status,message)=>Object.assign(new Error(message),{status});
async function body(req){
  if(!/^application\/json(?:$|;)/i.test(req.headers['content-type']??''))throw err(415,'Expected JSON.');
  let n=0;const chunks=[];
  for await(const chunk of req){n+=chunk.length;if(n>16384)throw err(413,'Request too large.');chunks.push(chunk);}
  let data;try{data=JSON.parse(Buffer.concat(chunks));}catch{throw err(400,'Invalid request.');}
  if(!data||Array.isArray(data)||typeof data!=='object')throw err(400,'Invalid request.');
  return data;
}

export function createBackwall(config,{fetcher=fetch,db=new DatabaseSync(config.database)}={}){
  const origin=new URL(config.origin);
  if(origin.origin!==config.origin||!(origin.protocol==='https:'||origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname))) throw Error('Use an HTTPS service origin (loopback HTTP is allowed for development).');
  if(!/^[a-p]{32}$/.test(config.extensionId)||!config.clientId||!config.clientSecret||!config.mailKey||!config.mailFrom||!config.testUsers?.length)throw Error('Set extension ID, OAuth and mail settings, and pilot account allowlist.');
  const allowed=new Set(config.testUsers.map(email));
  if(allowed.has(null))throw Error('Invalid pilot account email.');
  const callback=config.origin+'/oauth/callback';
  const extOrigin='chrome-extension://'+config.extensionId;
  const extRedirect='https://'+config.extensionId+'.chromiumapp.org/shared';
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS login(state TEXT PRIMARY KEY, challenge TEXT, verifier TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS handoff(code TEXT PRIMARY KEY, challenge TEXT, sub TEXT, email TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS users(sub TEXT PRIMARY KEY, email TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, sub TEXT, email TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY, sender TEXT, sender_email TEXT, recipient TEXT,
      recipient_email TEXT, page_key TEXT, text TEXT, created INTEGER);
    CREATE INDEX IF NOT EXISTS incoming ON shares (recipient, page_key, created);
    CREATE INDEX IF NOT EXISTS outgoing ON shares (sender, page_key, created);
    CREATE TABLE IF NOT EXISTS quota(sub TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY, count INTEGER, until INTEGER);`);
  const run=(sql,...p)=>db.prepare(sql).run(...p);
  const get=(sql,...p)=>db.prepare(sql).get(...p);
  const all=(sql,...p)=>db.prepare(sql).all(...p);
  function limit(bucket,capacity,ms,now){
    run('INSERT INTO limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN until<=? THEN 1 ELSE count+1 END,until=CASE WHEN until<=? THEN excluded.until ELSE until END',bucket,now+ms,now,now);
    if(get('SELECT count FROM limits WHERE key=?',bucket).count>capacity)throw err(429,'Too many requests. Try again later.');
  }
  const outgoing=(id,page,account,recipient)=>fetcher('https://api.resend.com/emails',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{authorization:'Bearer '+config.mailKey,'content-type':'application/json','idempotency-key':'backwall-note-'+id},
    body:JSON.stringify({from:config.mailFrom,to:[recipient],subject:'You have a Backwall note',
      text:account.email+' left you a Backwall note.\n\nVisit '+page+' and open the Backwall extension to read it. Sign in with the Google account this email was sent to.\n\nThe note itself is not included in this email.'})
  });
  const server=createServer(async(req,res)=>{
    const now=Date.now();
    let headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
    if(req.headers.origin===extOrigin) headers={...headers,'Access-Control-Allow-Origin':extOrigin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
    function json(status,data){res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(data));}
    function redirect(location){res.writeHead(302,{...headers,Location:location}).end();}
    try{
      const u=new URL(req.url,config.origin);
      if(req.method==='GET'&&u.pathname==='/health')return json(200,{ok:true});
      if(req.method==='GET'&&u.pathname==='/oauth/start'){
        limit('oauth-start',120,60000,now);
        const challenge=u.searchParams.get('challenge'), hint=email(u.searchParams.get('email'));
        if(!opaque(challenge)||!allowed.has(hint))throw err(400,'Use a Google account on the Backwall pilot list.');
        const state=key(),verifier=key();
        run('DELETE FROM login WHERE expires<=?',now);run('DELETE FROM handoff WHERE expires<=?',now);run('DELETE FROM sessions WHERE expires<=?',now);run('DELETE FROM limits WHERE until<=?',now);
        run('INSERT INTO login VALUES (?,?,?,?)',hash(state),challenge,verifier,now+600000);
        return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:config.clientId,redirect_uri:callback,response_type:'code',scope:'openid email',state,code_challenge:hash(verifier),code_challenge_method:'S256',login_hint:hint,prompt:'select_account'}));
      }
      if(req.method==='GET'&&u.pathname==='/oauth/callback'){
        limit('oauth-callback',120,60000,now);
        const state=u.searchParams.get('state'),code=u.searchParams.get('code');
        if(!opaque(state)||!code||code.length>2048)throw err(400,'Google sign-in was not completed.');
        const login=get('DELETE FROM login WHERE state=? AND expires>? RETURNING challenge,verifier',hash(state),now);
        if(!login)throw err(400,'Sign-in expired. Reopen Backwall.');
        const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:callback,grant_type:'authorization_code',code,code_verifier:login.verifier})});
        if(!response.ok)throw err(502,'Google sign-in could not be completed.');
        const token=await response.json();
        if(typeof token.access_token!=='string'||!/^[^\s]+$/.test(token.access_token))throw err(502,'Google sign-in is unavailable.');
        const userinfo=await fetcher('https://openidconnect.googleapis.com/v1/userinfo',{redirect:'error',signal:AbortSignal.timeout(8000),headers:{authorization:'Bearer '+token.access_token}});
        if(!userinfo.ok)throw err(502,'Google identity could not be verified.');
        const user=await userinfo.json(), address=email(user.email);
        if(user.email_verified!==true||!allowed.has(address)||typeof user.sub!=='string'||!/^\d{1,50}$/.test(user.sub))throw err(403,'This Google account is not approved for the pilot.');
        const short=key();
        run('INSERT INTO handoff VALUES (?,?,?,?,?)',hash(short),login.challenge,user.sub,address,now+60000);
        return redirect(extRedirect+'#code='+short);
      }
      if(!u.pathname.startsWith('/v1/')||req.headers.origin!==extOrigin)throw err(404,'Not found.');
      if(req.method==='OPTIONS')return res.writeHead(204,headers).end();
      if(req.method!=='POST')throw err(405,'Method not allowed.');
      const data=await body(req);
      if(u.pathname==='/v1/exchange'){
        limit('exchange',120,60000,now);
        if(!opaque(data.code)||!opaque(data.verifier))throw err(400,'Sign-in could not be completed.');
        const who=get('DELETE FROM handoff WHERE code=? AND challenge=? AND expires>? RETURNING sub,email',hash(data.code),hash(data.verifier),now);
        if(!who)throw err(401,'Sign-in expired. Connect sharing again.');
        const duplicate=get('SELECT sub FROM users WHERE email=?',who.email);
        if(duplicate&&duplicate.sub!==who.sub)throw err(409,'This address is already linked to another account.');
        run('INSERT INTO users(sub,email) VALUES (?,?) ON CONFLICT(sub) DO UPDATE SET email=excluded.email',who.sub,who.email);
        const s=key();run('INSERT INTO sessions VALUES (?,?,?,?)',hash(s),who.sub,who.email,now+8*3600000);
        return json(200,{token:s,sub:who.sub,email:who.email});
      }
      const s=(req.headers.authorization??'').match(/^Bearer ([\w-]{43})$/)?.[1];
      const me=s&&get('SELECT s.sub,s.email FROM sessions s JOIN users u ON s.sub=u.sub AND s.email=u.email WHERE s.token=? AND s.expires>?',hash(s),now);
      if(!me||!allowed.has(me.email))throw err(401,'Connect sharing again.');
      limit('api:'+me.sub,90,60000,now);
      if(u.pathname==='/v1/disconnect'){run('DELETE FROM sessions WHERE token=?',hash(s));return json(200,{ok:true});}
      if(u.pathname==='/v1/revoke'){
        if(typeof data.id!=='string'||!(/^[a-f0-9-]{36}$/).test(data.id))throw err(400,'Invalid share.');
        if(!run('DELETE FROM shares WHERE id=? AND sender=?',data.id,me.sub).changes)throw err(404,'Share not found.');
        return json(200,{ok:true});
      }
      if(u.pathname==='/v1/list'){
        if(typeof data.pageKey!=='string'||!/^[a-f0-9]{64}$/.test(data.pageKey))throw err(400,'Invalid page.');
        return json(200,{incoming:all('SELECT id,text,sender_email AS sender FROM shares WHERE recipient=? AND page_key=? ORDER BY created DESC LIMIT 100',me.sub,data.pageKey),
          outgoing:all('SELECT id,text,recipient_email AS recipient FROM shares WHERE sender=? AND page_key=? ORDER BY created DESC LIMIT 100',me.sub,data.pageKey)});
      }
      if(u.pathname==='/v1/share'){
        const page=pageFor(data.page), recipient=email(data.email), note=data.text;
        if(!page||!recipient||typeof note!=='string'||!note.trim()||note.length>3000)throw err(400,'Use one Google email and a note on a public HTTPS page.');
        const friend=get('SELECT sub FROM users WHERE email=?',recipient);
        if(!friend||!allowed.has(recipient))throw err(422,'Ask the recipient to connect sharing in Backwall first.');
        if(friend.sub===me.sub)throw err(400,'Choose a different pilot account.');
        run('DELETE FROM quota WHERE created<?',now-86400000);
        if(get('SELECT count(*) AS n FROM quota WHERE sub=?',me.sub).n>=10)throw err(429,'Daily pilot invitation limit reached.');
        const pkey=pageHash(page);
        if(get('SELECT count(*) AS n FROM shares WHERE sender=? AND page_key=?',me.sub,pkey).n>=50)throw err(429,'Revoke an older share on this page first.');
        const id=randomUUID();run('INSERT INTO quota VALUES (?,?)',me.sub,now);
        run('INSERT INTO shares VALUES (?,?,?,?,?,?,?,?)',id,me.sub,me.email,friend.sub,recipient,pkey,note,now);
        let accepted=false;
        try{const mail=await outgoing(id,page,me,recipient);accepted=mail.ok;}catch{}
        return json(201,{id,notificationAccepted:accepted});
      }
      return json(404,{error:'Not found.'});
    }catch(e){return json(e.status??500,{error:e.status?e.message:'Backwall could not complete that request.'});}
  });
  server.requestTimeout=20000;server.headersTimeout=10000;
  server.on('close',()=>db.close());
  return server;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.umask(0o077);
  const env=process.env;
  createBackwall({origin:env.BACKWALL_ORIGIN,database:env.BACKWALL_DB,extensionId:env.BACKWALL_EXTENSION_ID,
    clientId:env.GOOGLE_WEB_CLIENT_ID,clientSecret:env.GOOGLE_WEB_CLIENT_SECRET,mailKey:env.RESEND_API_KEY,
    mailFrom:env.BACKWALL_MAIL_FROM,testUsers:env.BACKWALL_TEST_USERS?.split(',').map(x=>x.trim())})
    .listen(Number(env.PORT??8787),env.BIND_HOST??'127.0.0.1',()=>console.log('Backwall pilot service ready.'));
}
