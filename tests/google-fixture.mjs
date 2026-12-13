export function fakeGoogle(){
  const files=[];
  const calls=[];
  let seq=0;
  const respond=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  const account=t=>({sub:'sub-'+t,email:t+'@example.test',email_verified:true});
  function view(file){
    const {content,owner,appProperties,...meta}=file;
    return {...meta,size:String(Buffer.byteLength(content??''))};
  }
  function add(meta,owner,content){
    const file={...meta,id:'file_'+(++seq),owner,content,version:'1',ownedByMe:true,shared:false,trashed:false};
    files.push(file);
    return file;
  }
  async function request(raw,{headers={},method='GET',body}={}){
    const url=new URL(raw),t=headers.Authorization?.slice(7);
    calls.push({url:String(url),method,t});
    if(!['a','b'].includes(t))return respond({},401);
    if(url.hostname==='openidconnect.googleapis.com')return respond(account(t));
    const path=url.pathname, id=path.match(/\/files\/([^/]+)$/)?.[1];
    if(method==='POST' && path.startsWith('/upload')){
      const lines=body.split('\r\n');
      const meta=JSON.parse(lines[3]), text=lines.slice(7,-2).join('\r\n');
      return respond(view(add(meta,t,text)));
    }
    if(method==='POST'&&!path.endsWith('/permissions')) return respond(view(add(JSON.parse(body),t)));
    const fileToShare=path.match(/\/files\/([^/]+)\/permissions$/)?.[1];
    if(method==='POST'&&fileToShare){
      const f=files.find(x=>x.id===fileToShare&&x.owner===t);
      if(!f)return respond({},404);
      f.permission=JSON.parse(body);
      f.shared=true;
      return respond({id:'permission_1',type:f.permission.type,role:f.permission.role});
    }
    if(id){
      const f=files.find(x=>x.id===id&&x.owner===t);
      if(!f)return respond({},404);
      if(method==='PATCH'){f.content=body; f.version=String(Number(f.version)+1);}
      if(url.searchParams.get('alt')==='media')return new Response(f.content);
      return respond(view(f));
    }
    const q=url.searchParams.get('q')||'';
    const marker=q.match(/value='([^']+)'/)?.[1];
    const parent=q.match(/'([^']+)' in parents/)?.[1];
    return respond({files:files.filter(x=>x.owner===t&&x.appProperties?.backwall_v1===marker&&(!parent||x.parents?.includes(parent))).map(view)});
  }
  return {request,files,calls};
}
