import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve,dirname} from "node:path";
import {createHash} from "node:crypto";
import {extractWhatsAppZip} from "../shared/import-file.mjs";
import {parseImport,importConversation,uid} from "../shared/engine.mjs";
import {voiceMessages,voiceProfile} from "../shared/voice.mjs";

const path=process.argv[2];
if(!path)throw Error("Usage: node scripts/import-whatsapp.mjs /absolute/path/to/private-manifest.json [--apply]");
const manifest=JSON.parse(await readFile(resolve(path),"utf8"));
const origin=manifest.origin||"http://127.0.0.1:8787";
if(!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin))throw Error("Imports may only be saved to a loopback workspace.");
const response=await fetch(origin+"/api/state");if(!response.ok)throw Error("Start the local workspace first.");
const before=await response.json();let state=before;const report=[];
for(const file of manifest.files){
  const text=extractWhatsAppZip(new Uint8Array(await readFile(file.path))).text;
  const fingerprint=createHash("sha256").update(text).digest("hex");
  const result=parseImport(text,"whatsapp",file.ownerName||manifest.ownerName,file.relationship,{offsetMinutes:manifest.offsetMinutes??330});
  state=importConversation(state,result,{fingerprint,name:file.name,note:file.note,contactId:file.contactId,evidenceRole:file.evidenceRole,referenceAuthor:file.referenceAuthor});
  const saved=state.conversations.find(c=>c.importFingerprint===fingerprint);
  report.push({name:state.contacts.find(c=>c.id===saved.contactId).name,relationship:file.relationship,evidenceRole:file.evidenceRole||"owner",messages:result.conversation.messages.length,outgoing:result.persona.samples,first:result.conversation.messages[0].at,last:result.conversation.messages.at(-1).at,contactId:saved.contactId});
}
const apply=process.argv.includes("--apply");
const directory=resolve(".data/imports");await mkdir(directory,{recursive:true,mode:0o700});
if(apply){
  await writeFile(resolve(directory,`before-${Date.now()}.json`),JSON.stringify(before),{mode:0o600});
  state.events.unshift({id:uid(),type:"learning",title:"Your WhatsApp voice is ready",detail:`${report.length} conversations imported with your relationship labels. Historical messages cannot trigger replies.`,at:new Date().toISOString()});
  const r=await fetch(origin+"/api/state",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(state)});
  if(!r.ok)throw Error("Import was not saved: "+(await r.json()).error);
  const verified=await(await fetch(origin+"/api/state")).json();
  if(!report.every(r=>verified.conversations.some(c=>c.contactId===r.contactId&&c.source==="import")))throw Error("Saved import verification failed.");
  await writeFile(resolve(directory,"latest-report.json"),JSON.stringify({at:new Date().toISOString(),report,samples:voiceMessages(verified).length},null,2),{mode:0o600});
}
console.log(JSON.stringify({saved:apply,totalMessages:report.reduce((n,r)=>n+r.messages,0),voiceSamples:voiceMessages(state).length,serializedBytes:Buffer.byteLength(JSON.stringify(state)),chats:report.map(r=>({...r,voice:voiceProfile(state,r.contactId).register}))},null,2));
