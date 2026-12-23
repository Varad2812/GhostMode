import {mkdir,readFile,writeFile,chmod} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {backup,DatabaseSync} from 'node:sqlite';
import {passwordHash} from '../server/cloud-access.mjs';
import {db,getState} from '../server/store.mjs';

const directory=resolve('.data/deployment');
await mkdir(directory,{recursive:true,mode:0o700});await chmod(directory,0o700);
const accountFile=resolve(directory,'owner-account.json');
let account;
try{account=JSON.parse(await readFile(accountFile,'utf8'));}
catch(error){
  if(error.code!=='ENOENT')throw error;
  const email=process.env.GHOST_ADMIN_EMAIL?.trim().toLowerCase();
  if(!email||!/^\S+@\S+\.\S+$/.test(email))throw Error('Set GHOST_ADMIN_EMAIL to the owner email before preparing a cloud account.');
  const password=randomBytes(24).toString('base64url');
  account={email,password,passwordHash:passwordHash(password),sessionSecret:randomBytes(48).toString('base64url'),createdAt:new Date().toISOString()};
  await writeFile(accountFile,JSON.stringify(account,null,2),{mode:0o600,flag:'wx'});
}
const stamp=Date.now(),snapshot=resolve(directory,`ghost-mode-${stamp}.sqlite`);
await backup(db,snapshot);await chmod(snapshot,0o600);
const verified=new DatabaseSync(snapshot,{readOnly:true});
const copied=JSON.parse(verified.prepare('SELECT body FROM workspace WHERE id=1').get().body),state=getState();
if(copied.conversations.length!==state.conversations.length||copied.contacts.length!==state.contacts.length)throw Error('The database backup could not be verified.');
const sourceKeys=['TELEGRAM_BOT_TOKEN','TELEGRAM_ALLOW_ALL','TELEGRAM_ALLOWED_CHAT_IDS','TELEGRAM_OWNER_NAME','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REDIRECT_URI','TOKEN_ENCRYPTION_KEY','GMAIL_ALLOWED_RECIPIENTS','OLLAMA_URL','OLLAMA_MODEL'];
const values=Object.fromEntries(sourceKeys.filter(key=>process.env[key]).map(key=>[key,process.env[key]]));
Object.assign(values,{GHOST_ADMIN_EMAIL:account.email,GHOST_ADMIN_PASSWORD_HASH:account.passwordHash,GHOST_SESSION_SECRET:account.sessionSecret,GHOST_PUBLIC_URL:process.env.GHOST_PUBLIC_URL||'',GHOST_BIND_HOST:'0.0.0.0',GHOST_DATA_DIR:'/data',PORT:'8787',LIVE_SEND_ENABLED:'false',LIVE_AUTOPILOT_ENABLED:'false'});
await writeFile(resolve(directory,'cloud.env'),Object.entries(values).map(([key,value])=>`${key}=${JSON.stringify(value)}`).join('\n')+'\n',{mode:0o600});
await writeFile(resolve(directory,'owner-login.txt'),`Ghost Mode private owner account\nEmail: ${account.email}\nPassword: ${account.password}\n\nThis account is prepared locally; the cloud service has not been provisioned.\nKeep this file private. The hosted URL will be recorded after deployment.\n`,{mode:0o600});
const counts={contacts:copied.contacts.length,conversations:copied.conversations.length,importedChats:copied.conversations.filter(c=>c.source==='import').length,messages:copied.conversations.reduce((n,c)=>n+c.messages.length,0),meta:verified.prepare('SELECT count(*) AS n FROM meta').get().n,outbox:verified.prepare('SELECT count(*) AS n FROM outbox').get().n};
verified.close();db.close();
await writeFile(resolve(directory,'migration.json'),JSON.stringify({snapshot,createdAt:new Date().toISOString(),counts,accountEmail:account.email,sendingPaused:true},null,2),{mode:0o600});
console.log(JSON.stringify({prepared:true,accountEmail:account.email,snapshot,counts,credentialsPrinted:false,cloudSendingPaused:true},null,2));
