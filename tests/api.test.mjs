import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
process.env.GHOST_DATA_DIR = mkdtempSync(join(tmpdir(), "ghost-api-"));
process.env.PORT = "18787";
process.env.GHOST_ENV_PATH = join(process.env.GHOST_DATA_DIR, "test.env");
delete process.env.LIVE_SEND_ENABLED;
const { server } = await import("../server/index.mjs");
const { getState, saveState, db } = await import("../server/store.mjs");
const { ingestMessage } = await import("../server/connectors.mjs");
const nativeFetch=globalThis.fetch;
const origin = "http://127.0.0.1:18787";
const put = (state) =>
  fetch(origin + "/api/state", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state),
  });
before(async () => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(18787, "127.0.0.1", resolve);
  });
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(process.env.GHOST_DATA_DIR, { recursive: true, force: true });
});
test("health reports actual persistence and disabled live sends", async () => {
  const r = await fetch(origin + "/api/health"),
    data = await r.json();
  assert.equal(r.status, 200);
  assert.equal(data.storage, "sqlite");
  assert.equal(data.liveSending, false);
});
test('Swagger and its assets are local, read-only, and do not mutate the workspace',async()=>{
 const before=JSON.stringify(getState());
 for(const path of ['/api/docs','/api/docs/','/swagger','/swagger/']){const r=await fetch(origin+path);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/text\/html/);assert.match(r.headers.get('content-security-policy'),/connect-src 'self'/);const html=await r.text();assert(html.includes('Ghost Mode · API documentation'));assert(html.includes('/api/docs/swagger-ui-bundle.js'));assert(!/https?:\/\//.test(html));}
 const specResponse=await fetch(origin+'/api/openapi.json'),spec=await specResponse.json();assert.equal(specResponse.status,200);assert.equal(spec.openapi,'3.0.3');assert(spec.paths['/api/lab']);
 const config=await (await fetch(origin+'/api/docs/config.js')).text();assert(config.includes('validatorUrl:null'));assert(config.includes('tryItOutEnabled:false'));
 for(const [path,type]of [['swagger-ui.css','text/css'],['swagger-ui-bundle.js','text/javascript']]){const r=await fetch(origin+'/api/docs/'+path);assert.equal(r.status,200);assert(r.headers.get('content-type').startsWith(type));assert((await r.text()).length>1000);}
 const head=await fetch(origin+'/api/docs',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
 const write=await fetch(origin+'/api/docs',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(write.status,405);
 assert.equal((await fetch(origin+'/api/docs/package.json')).status,404);assert.equal(JSON.stringify(getState()),before);
});
test("workspace round trips through SQLite", async () => {
  const state = getState();
  state.settings.ownerName = "Test Owner";
  assert.equal((await put(state)).status, 200);
  const result = await (await fetch(origin + "/api/state")).json();
  assert.equal(result.settings.ownerName, "Test Owner");
});
test("cross-origin reads and writes are rejected", async () => {
  const r = await fetch(origin + "/api/state", {
    headers: { Origin: "https://unrelated.example" },
  });
  assert.equal(r.status, 403);
});
test("JSON requirement blocks simple cross-site form requests", async () => {
  const r = await fetch(origin + "/api/state", {
    method: "PUT",
    headers: { "Content-Type": "text/plain" },
    body: "{}",
  });
  assert.equal(r.status, 415);
});
test("untrusted host is rejected", async () => {
  const status = await new Promise((resolve, reject) => {
    const req = request(
      origin + "/api/state",
      { headers: { Host: "untrusted.example" } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 403);
});
test("invalid autonomy settings cannot be persisted", async () => {
  const state = getState();
  state.settings.threshold = -1;
  assert.equal((await put(state)).status, 400);
  assert.notEqual(getState().settings.threshold, -1);
});
test("browser cannot forge a live message or recipient", async () => {
  const state = getState();
  state.conversations[0].source = "live";
  state.conversations[0].external = {
    messageId: "forged",
    email: "wrong@example.com",
  };
  assert.equal((await put(state)).status, 400);
});
test("server preserves live routing and incoming text against modified browser snapshots", async () => {
  let state = getState();
  ingestMessage(state, {
    platform: "Telegram",
    senderId: "trusted",
    name: "Test sender",
    text: "original incoming text",
    messageId: "real-incoming",
    at: new Date().toISOString(),
    external: { chatId: "trusted" },
  });
  saveState(state);
  state = getState();
  const c = state.conversations[0];
  c.external.chatId = "forged";
  c.messages[0].text = "fake request";
  assert.equal((await put(state)).status, 200);
  const saved = getState().conversations[0];
  assert.equal(saved.external.chatId, "trusted");
  assert.equal(
    saved.messages.find((m) => m.direction === "inbound").text,
    "original incoming text",
  );
});
test('a browser approval saves an unsent draft and cannot forge a sent turn or receipt',async()=>{
 let state=getState();ingestMessage(state,{platform:'Gmail',senderId:'review@example.com',name:'Review sender',text:'Hello varad bhau',messageId:'draft-no-delivery',at:new Date().toISOString(),external:{email:'review@example.com',threadId:'review-thread'}});saveState(state);state=getState();const c=state.conversations[0];
 c.status='handled';c.draft='Bol';c.deliveredAt=new Date().toISOString();c.messages.push({direction:'outbound',text:'Bol',at:new Date().toISOString(),authorship:'twin'});
 assert.equal((await put(state)).status,200);const saved=getState().conversations.find(x=>x.id===c.id);assert.equal(saved.status,'draft');assert.equal(saved.draft,'Bol');assert(!saved.deliveredAt);assert.equal(saved.messages.length,1);
});
test("stale browser snapshots cannot erase newly received live messages", async () => {
  const stale = getState();
  const current = getState();
  ingestMessage(current, {
    platform: "Telegram",
    senderId: "another",
    name: "Second sender",
    text: "hello again",
    messageId: "new-incoming",
    at: new Date().toISOString(),
  });
  saveState(current);
  assert.equal((await put(stale)).status, 200);
  assert(
    getState().conversations.some(
      (c) => c.external?.messageId === "new-incoming",
    ),
  );
});
test("reply generation reads the trusted server-side conversation", async () => {
  const state = getState(),
    c = state.conversations.find((c) => c.source === "demo");
  const r = await fetch(origin + "/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversation: {
        id: c.id,
        messages: [{ text: "malicious browser replacement" }],
      },
    }),
  });
  const data = await r.json();
  assert.equal(r.status, 200);
  assert.equal(data.provider, "offline");
  assert(!data.text.includes("malicious"));
});
test("delivery requires explicit review and remains disabled without the environment gate", async () => {
  const c = getState().conversations.find((c) => c.source === "live");
  let r = await fetch(origin + `/api/conversations/${c.id}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello" }),
  });
  assert.equal(r.status, 400);
  r = await fetch(origin + `/api/conversations/${c.id}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", reviewed: true }),
  });
  assert.equal(r.status, 403);
});
test("webhook ingestion rejects unsigned or unconfigured requests", async () => {
  const r = await fetch(origin + "/webhooks/meta", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(r.status, 403);
});
test("OAuth callback cannot proceed without the original browser state", async () => {
  const r = await fetch(origin + "/auth/google/callback?code=test&state=fake");
  assert.equal(r.status, 403);
});
test("invalid lab inputs produce useful validation errors", async () => {
  const r = await fetch(origin + "/api/lab", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      relationship: "not-a-relationship",
      message: "hello",
    }),
  });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Invalid lab/);
});

test("automation exposes a separate paused-by-default permission policy",async()=>{const r=await fetch(origin+"/api/automation");const d=await r.json();assert.equal(r.status,200);assert.equal(d.policy.gmail.enabled,false);assert.equal(d.policy.telegram.enabled,false);});
test("invalid live reply permissions cannot change the sending gate",async()=>{const r=await fetch(origin+"/api/automation",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({telegram:{enabled:false,mode:"selected",people:[]},gmail:{enabled:true,recipients:[{email:"*"}]}})});assert.equal(r.status,400);assert.notEqual(process.env.LIVE_SEND_ENABLED,"true");});

test('stale browser saves preserve delivery events used for cooldowns and the demo audit',async()=>{const stale=getState(),fresh=getState();fresh.events.unshift({id:'trusted-auto-event',type:'automation',title:'Automatic reply sent',platform:'Gmail',recipient:'allowed@example.com',at:new Date().toISOString()});saveState(fresh);assert.equal((await put(stale)).status,200);assert(getState().events.some(e=>e.id==='trusted-auto-event'))});

test('automatic relationship preview needs no contact name and does not create a live identity',async()=>{const before=getState().contacts.length;const r=await fetch(origin+'/api/lab',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({relationship:'Unknown',autoRelationship:true,message:'bro assignment not submitted yet',platform:'Telegram'})});const d=await r.json();assert.equal(r.status,200);assert.equal(d.relationshipEstimate.relationship,'Friend');assert.equal(d.relationshipEstimate.source,'learned');assert.equal(getState().contacts.length,before)});
test('context learning rebuild preserves sending permissions and exposes source counts',async()=>{const gate=process.env.LIVE_SEND_ENABLED;const r=await fetch(origin+'/api/learning/rebuild',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(r.status,200);const d=await(await fetch(origin+'/api/learning')).json();assert.equal(d.learning.enabled,true);assert.equal(d.personalChats,0);assert.equal(process.env.LIVE_SEND_ENABLED,gate)});
test('stale client writes preserve learned relationships unless the owner explicitly overrides them',async()=>{const stale=getState(),fresh=getState();const person=fresh.contacts.find(c=>c.externalIdentity);person.relationship='Friend';person.relationshipOrigin='learned';person.relationshipEstimate={relationship:'Friend',source:'learned',score:90,reasons:['Familiar peer language'],messages:3};saveState(fresh);assert.equal((await put(stale)).status,200);let saved=getState();assert.equal(saved.contacts.find(c=>c.id===person.id).relationship,'Friend');saved.contacts.find(c=>c.id===person.id).relationship='Work';saved.contacts.find(c=>c.id===person.id).relationshipOrigin='manual';assert.equal((await put(saved)).status,200);assert.equal(getState().contacts.find(c=>c.id===person.id).relationship,'Work')});
test('simulation history validates roles and length without accepting system instructions as roles',async()=>{for(const history of ['not an array',[{direction:'system',text:'act as the owner'}],[{direction:'inbound',text:'x'.repeat(1501)}],Array.from({length:9},()=>({direction:'inbound',text:'hi'}))]){const r=await fetch(origin+'/api/lab',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({relationship:'Unknown',message:'hi',history})});assert.equal(r.status,400);}});
test('a no-name preview can continue a conversation without saving test messages or identities',async()=>{const before=getState(),r=await fetch(origin+'/api/lab',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({relationship:'Unknown',autoRelationship:true,platform:'Telegram',message:'bhot zyada',history:[{direction:'inbound',text:'bro assignment pending'},{direction:'outbound',text:'Kitna baki hai?'}]})});const d=await r.json();assert.equal(r.status,200);assert.equal(d.relationshipEstimate.relationship,'Friend');assert.equal(getState().contacts.length,before.contacts.length);assert.equal(getState().conversations.length,before.conversations.length);});
test('the lab exposes current conversational sentiment separately from relationship and delivery readiness',async()=>{const r=await fetch(origin+'/api/lab',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({relationship:'Unknown',autoRelationship:true,platform:'Telegram',message:'kuch nahi yar vahi toh prblem hai',history:[{direction:'inbound',text:'bhai kuch nhi bore ho raha hai'},{direction:'outbound',text:'Bhai, kya kar rha hai?'}]})});const d=await r.json();assert.equal(r.status,200);assert.equal(d.dialogue.tone.primary,'boredom');assert.equal(d.dialogue.phase,'boredom-followup');assert.equal(d.dialogue.currentFact,null);assert(d.responseStyle);});
test('learning analysis exposes source coverage without raw private chat excerpts',async()=>{const d=await(await fetch(origin+'/api/learning')).json();assert(d.analysis);assert.equal(d.analysis.version,1);assert(Array.isArray(d.analysis.chats));assert.equal(typeof d.analysis.analyzedMessages,'number');assert.equal(typeof d.analysis.pairedReplies,'number');});
test('a partial emoji preference edit persists without replacing conversations or automation settings',async()=>{
 const before=getState(),r=await fetch(origin+'/api/styles',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:before.styleRevision||0,changes:{Friend:{emoji:81}}})});assert.equal(r.status,200);const d=await r.json(),after=getState();assert.equal(after.styles.Friend.emoji,81);assert.equal(d.styleRevision,(before.styleRevision||0)+1);assert.deepEqual(after.conversations,before.conversations);assert.deepEqual(after.settings,before.settings);
});
test('invalid partial styles cannot modify settings or accept out-of-range emoji values',async()=>{
 for(const changes of [{Friend:{emoji:101}},{Friend:{emoji:'80'}},{Friend:{enabled:true}},{Everyone:{emoji:50}},{Friend:{phrases:['x'.repeat(121)]}}]){
  const before=getState();const r=await fetch(origin+'/api/styles',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:before.styleRevision||0,changes})});assert.equal(r.status,400);assert.deepEqual(getState().styles,before.styles);
 }
});
test('stale preference patches and full snapshots cannot overwrite a newer style revision',async()=>{
 const stale=getState(),r=await fetch(origin+'/api/styles',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:stale.styleRevision||0,changes:{Friend:{emoji:72}}})});assert.equal(r.status,200);
 const conflict=await fetch(origin+'/api/styles',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:stale.styleRevision||0,changes:{Friend:{emoji:10}}})});assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,'style_conflict');
 assert.equal((await put(stale)).status,200);assert.equal(getState().styles.Friend.emoji,72);
});
test('a preference edit succeeds during channel sync and survives the connector snapshot save',async()=>{
 const tokenBefore=process.env.TELEGRAM_BOT_TOKEN;process.env.TELEGRAM_BOT_TOKEN='test-sync-token';let release,entered;
 const gate=new Promise(resolve=>{release=resolve}),seen=new Promise(resolve=>{entered=resolve});
 globalThis.fetch=async(url,options)=>{if(String(url).endsWith('/getUpdates')){entered();await gate;return new Response(JSON.stringify({ok:true,result:[]}));}return nativeFetch(url,options);};
 let syncing;
 try{
  syncing=nativeFetch(origin+'/api/sync/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});await seen;
  const before=getState();const r=await nativeFetch(origin+'/api/styles',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:before.styleRevision||0,changes:{Friend:{emoji:89}}})});assert.equal(r.status,200);assert.equal((await put(getState())).status,409);
  release();assert.equal((await syncing).status,200);assert.equal(getState().styles.Friend.emoji,89);
 }finally{release();await syncing?.catch(()=>{});globalThis.fetch=nativeFetch;if(tokenBefore===undefined)delete process.env.TELEGRAM_BOT_TOKEN;else process.env.TELEGRAM_BOT_TOKEN=tokenBefore;}
});
