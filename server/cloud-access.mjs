import {createHmac,randomBytes,scrypt as derive,scryptSync,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(derive);
const cookieName='ghost_session';
const duration=8*60*60;

export function passwordHash(password){
  if(typeof password!=='string'||password.length<12||password.length>256)throw Error('Use an owner password between 12 and 256 characters.');
  const salt=randomBytes(16).toString('hex');
  return `scrypt:${salt}:${scryptSync(password,salt,64).toString('hex')}`;
}
export function cloudConfiguration(env=process.env){
  const external=env.GHOST_PUBLIC_URL||env.RENDER_EXTERNAL_URL||'';
  const bind=env.GHOST_BIND_HOST||(external?'0.0.0.0':'127.0.0.1');
  if(!external){
    if(!['127.0.0.1','localhost','::1'].includes(bind))throw Error('A public bind address requires GHOST_PUBLIC_URL and owner authentication.');
    return {enabled:false,host:bind};
  }
  const url=new URL(external);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('The cloud public URL must be an HTTPS origin.');
  const hash=env.GHOST_ADMIN_PASSWORD_HASH||'',secret=env.GHOST_SESSION_SECRET||'',email=String(env.GHOST_ADMIN_EMAIL||'').trim().toLowerCase();
  if(!/^scrypt:[a-f\d]{32}:[a-f\d]{128}$/i.test(hash)||secret.length<32)throw Error('Cloud hosting requires GHOST_ADMIN_PASSWORD_HASH and a random GHOST_SESSION_SECRET.');
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw Error('Cloud hosting requires an owner email in GHOST_ADMIN_EMAIL.');
  return {enabled:true,host:bind,origin:url.origin,hostname:url.host,hash,secret,email};
}
function signature(payload,config){return createHmac('sha256',config.secret).update(payload).digest('base64url');}
export function createSession(config,now=Date.now()){
  const payload=Buffer.from(JSON.stringify({owner:config.email,until:now+duration*1000,nonce:randomBytes(16).toString('hex')})).toString('base64url');
  return `${payload}.${signature(payload,config)}`;
}
export function validSession(cookie,config,now=Date.now()){
  const value=String(cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  if(!value||value.length>1000)return false;
  const [payload,provided,extra]=value.split('.');if(!payload||!provided||extra)return false;
  const expected=signature(payload,config);
  if(provided.length!==expected.length||!timingSafeEqual(Buffer.from(provided),Buffer.from(expected)))return false;
  try{const data=JSON.parse(Buffer.from(payload,'base64url').toString());return data.owner===config.email&&Number.isFinite(data.until)&&data.until>now&&data.until<=now+duration*1000+1000;}catch{return false;}
}
const safeNext=value=>typeof value==='string'&&value.startsWith('/')&&!value.startsWith('//')&&!/[\\\r\n]/.test(value)&&value.length<2000?value:'/';
const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function loginPage(next,message=''){
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Ghost Mode</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f0f3e8;color:#33452c;font:16px system-ui,sans-serif;padding:24px}main{width:min(100%,420px);padding:40px;background:#fbfcf8;border:1px solid #dce4d2;border-radius:18px;box-shadow:0 20px 70px #33452c0c}.mark{font-size:13px;letter-spacing:3px;color:#768c60}h1{font-size:32px;font-weight:500;letter-spacing:-1px;margin:22px 0 12px}p{color:#74856a;line-height:1.6;margin:0 0 28px}label{display:block;font-size:14px;margin:18px 0 10px}input,button{font:inherit;width:100%;padding:14px;border-radius:8px}input{border:1px solid #cdd8bf;background:white}input:focus{outline:2px solid #8ca276;outline-offset:3px}button{border:0;background:#4d693b;color:white;cursor:pointer;margin-top:24px}.error{color:#8e3d31;margin:16px 0 0;font-size:14px}</style><main><span class="mark">GHOST MODE</span><h1>Your space. Your voice.</h1><p>Sign in to your private presence desk.</p><form action="/login" method="post"><input type="hidden" name="next" value="${escape(safeNext(next))}"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required maxlength="254"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit">Open your workspace</button>${message?`<p class="error" role="alert">${escape(message)}</p>`:''}</form></main></html>`;
}
function html(res,status,content){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"});res.end(content);}
const sessionCookie=(value,maxAge=duration)=>`${cookieName}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
export function accessGuard(config){
  const attempts=new Map();
  return async(req,res,url)=>{
    if(!config.enabled)return false;
    if(url.pathname==='/login'){
      if(req.method==='GET'){html(res,200,loginPage(url.searchParams.get('next')));return true;}
      if(req.method!=='POST'){res.writeHead(405);res.end();return true;}
      if(req.headers.origin!==config.origin){res.writeHead(403);res.end('Unexpected origin.');return true;}
      const address=req.socket.remoteAddress||'owner';
      const now=Date.now(),record=attempts.get(address)||{since:now,count:0};
      if(now-record.since>5*60000){record.count=0;record.since=now;}
      if(record.count>=10){res.setHeader('Retry-After','300');html(res,429,loginPage('/','Too many attempts. Try again in five minutes.'));return true;}
      record.count++;attempts.set(address,record);
      if(attempts.size>1000)for(const [key,row]of attempts)if(now-row.since>5*60000)attempts.delete(key);
      if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')){res.writeHead(415);res.end();return true;}
      let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>4096){res.writeHead(413);res.end();return true;}}
      const data=new URLSearchParams(raw),password=data.get('password')||'';
      const [,salt,expected]=config.hash.split(':');
      const candidate=password.length<=256?await scrypt(password,salt,64):Buffer.alloc(64);
      if(!password||!timingSafeEqual(candidate,Buffer.from(expected,'hex'))||String(data.get('email')||'').trim().toLowerCase()!==config.email){html(res,401,loginPage(data.get('next'),'Those sign-in details did not match.'));return true;}
      attempts.delete(address);
      res.writeHead(303,{Location:safeNext(data.get('next')),'Set-Cookie':sessionCookie(createSession(config)),'Cache-Control':'no-store'});res.end();return true;
    }
    if(!validSession(req.headers.cookie,config)){
      if(url.pathname.startsWith('/api/')){res.writeHead(401,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({error:'Sign in to your private workspace.'}));}
      else{res.writeHead(303,{Location:'/login?next='+encodeURIComponent(safeNext(url.pathname+url.search)),'Cache-Control':'no-store'});res.end();}
      return true;
    }
    if(url.pathname==='/logout'&&req.method==='POST'){
      if(req.headers.origin!==config.origin){res.writeHead(403);res.end();return true;}
      res.writeHead(303,{Location:'/login','Set-Cookie':sessionCookie('',0),'Cache-Control':'no-store'});res.end();return true;
    }
    return false;
  };
}
