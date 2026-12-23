const fields=['formality','warmth','brevity','emoji','greeting','closing','phrases'];
export function changedStyles(snapshot,baseline){
  const changes={};
  for(const [relation,style]of Object.entries(snapshot.styles||{})){
    const patch={};for(const key of fields)if(JSON.stringify(style[key])!==JSON.stringify(baseline?.styles?.[relation]?.[key])&&style[key]!==undefined)patch[key]=style[key];
    if(Object.keys(patch).length)changes[relation]=patch;
  }
  return changes;
}
function withoutStyles(state){const {styles,styleRevision,...rest}=state;return JSON.stringify(rest);}
function wait(ms,signal){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const abort=()=>{clearTimeout(timer);reject(signal.reason);},timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
    signal?.addEventListener('abort',abort,{once:true});
  });
}
/** @param {{fetcher?:typeof fetch,signal?:AbortSignal,waiter?:(ms:number,signal?:AbortSignal)=>Promise<unknown>}} options */
export async function persistWorkspace(snapshot,baseline,options={}){
  const {fetcher=fetch,signal,waiter=wait}=options,changes=changedStyles(snapshot,baseline),stylesOnly=baseline&&withoutStyles(snapshot)===withoutStyles(baseline);
  let revision=baseline?.styleRevision||0;
  const send=async(method,path,payload)=>{
    for(let attempt=0;attempt<8;attempt++){
      signal?.throwIfAborted();
      const r=await fetcher(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
      const data=await r.json();
      if(r.ok)return data;
      if(r.status===409&&data.code==='style_conflict'&&method==='PATCH'){payload={...payload,baseRevision:data.styleRevision};continue;}
      if(r.status===409&&attempt<7){await waiter(Math.min(500*2**attempt,8000),signal);continue;}
      throw Error(data.error||'The server could not save this change.');
    }
    throw Error('Preferences are changing in another tab. Retry this edit.');
  };
  let saved;
  if(stylesOnly&&Object.keys(changes).length)saved=await send('PATCH','/api/styles',{baseRevision:revision,changes});
  else{
    saved=await send('PUT','/api/state',snapshot);revision=saved.styleRevision||0;
    const remaining=changedStyles({styles:Object.fromEntries(Object.entries(changes).map(([r,patch])=>[r,{...saved.styles?.[r],...patch}]))},{styles:saved.styles||snapshot.styles});
    if(Object.keys(remaining).length)saved=await send('PATCH','/api/styles',{baseRevision:revision,changes:remaining});
  }
  return {...snapshot,styles:saved.styles||snapshot.styles,styleRevision:saved.styleRevision??snapshot.styleRevision??0};
}
