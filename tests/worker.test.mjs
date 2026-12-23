import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDemoState} from '../shared/demo.mjs';
process.env.GHOST_DATA_DIR=mkdtempSync(join(tmpdir(),'ghost-worker-'));
Object.assign(process.env,{LIVE_SEND_ENABLED:'true',LIVE_AUTOPILOT_ENABLED:'true',TELEGRAM_BOT_TOKEN:'test-bot-token',TELEGRAM_ALLOW_ALL:'true',GMAIL_ALLOWED_RECIPIENTS:'allowed@example.com',TOKEN_ENCRYPTION_KEY:'aa'.repeat(32)});
const {runAutomationCycle}=await import('../server/index.mjs');
const {getState,saveState,setMeta,seal,db}=await import('../server/store.mjs');
const originalFetch=globalThis.fetch;
after(()=>{globalThis.fetch=originalFetch;db.close();rmSync(process.env.GHOST_DATA_DIR,{recursive:true,force:true})});
test('the full worker dispatches only permitted fresh acknowledgements and never duplicates them',async()=>{
 const now=Date.now();let state=getState();state.settings.enabled=true;saveState(state);
 setMeta('google-tokens',seal({access_token:'test-access',refresh_token:'test-refresh',expires_at:now+3600000}));
 setMeta('automation-policy',{version:1,gmail:{enabled:true,activatedAt:new Date(now-5000).toISOString(),recipients:[{email:'allowed@example.com',addedAt:new Date(now-5000).toISOString()}]},telegram:{enabled:true,mode:'all',people:[],activatedAt:new Date(now-5000).toISOString()}});
 const messages=[{id:'allowed',email:'allowed@example.com',text:'Hello',date:now-1000},{id:'outside',email:'outsider@example.com',text:'Hello',date:now-1000},{id:'sensitive',email:'allowed@example.com',text:'Please send your OTP.',date:now-1000},{id:'old',email:'allowed@example.com',text:'Hello',date:now-100000}];
 const sent=[];
 globalThis.fetch=async(url,options={})=>{
   url=String(url);let data;
   if(url.endsWith('/getUpdates'))data={ok:true,result:[{update_id:1,message:{message_id:1,chat:{id:123,type:'private'},from:{id:123,first_name:'Owner test'},text:'Hey',date:Math.floor((now-1000)/1000)}}]};
   else if(url.endsWith('/sendMessage')){sent.push({platform:'Telegram',body:JSON.parse(options.body)});data={ok:true,result:{message_id:99}};}
   else if(url.includes('/messages?'))data={messages:messages.map(m=>({id:m.id}))};
   else if(url.endsWith('/messages/send')){sent.push({platform:'Gmail',body:JSON.parse(options.body)});data={id:'sent-test'};}
   else if(url.includes('/messages/')){const item=messages.find(m=>url.includes('/messages/'+m.id+'?'));assert(item);data={id:item.id,threadId:item.id,internalDate:String(item.date),payload:{mimeType:'text/plain',headers:[{name:'From',value:item.email},{name:'Subject',value:'Test'}],body:{data:Buffer.from(item.text).toString('base64url')}}};}
   else throw Error('Unexpected test network request');
   return new Response(JSON.stringify(data));
 };
 await runAutomationCycle();
 assert.deepEqual(sent.map(x=>x.platform).sort(),['Gmail','Telegram']);
 const email=Buffer.from(sent.find(x=>x.platform==='Gmail').body.raw,'base64url').toString();assert(email.includes('To: allowed@example.com'));assert(email.includes('Auto-Submitted: auto-replied'));assert(!email.includes('outsider@example.com'));
 state=getState();assert.equal(state.events.filter(e=>e.type==='automation').length,2);assert(state.conversations.find(c=>c.external?.messageId==='outside').status==='pending');
 await runAutomationCycle();assert.equal(sent.length,2);
});
test('a Telegram reply resumes automatically after raising the exhausted daily limit',async()=>{
 const now=Date.now(),state=createDemoState();state.settings.enabled=true;state.settings.quietEnabled=false;state.events=Array.from({length:50},(_,i)=>({id:`quota-${i}`,type:'automation',platform:'Telegram',recipient:'another-chat',at:new Date(now-60000).toISOString()}));saveState(state);
 const policy={gmail:{enabled:false,recipients:[]},telegram:{enabled:true,mode:'all',replyMode:'conversational',dailyLimit:50,people:[],activatedAt:new Date(now-5000).toISOString()}};setMeta('automation-policy',policy);const sent=[];
 globalThis.fetch=async(url,options={})=>{url=String(url);let data;if(url.endsWith('/getUpdates'))data={ok:true,result:[{update_id:91000,message:{message_id:91000,chat:{id:91000,type:'private'},from:{id:91000,first_name:'Demo sender'},text:'Hii',date:Math.floor((now-1000)/1000)}}]};else if(url.endsWith('/sendMessage')){sent.push(JSON.parse(options.body));data={ok:true,result:{message_id:91001}};}else throw Error('Unexpected test request');return new Response(JSON.stringify(data));};
 await runAutomationCycle();assert.equal(sent.length,0);const waiting=getState().conversations.find(c=>c.external?.messageId==='bot:91000:91000');assert.equal(waiting.status,'pending');assert(!waiting.reviewReason);
 setMeta('automation-policy',{...policy,telegram:{...policy.telegram,dailyLimit:500}});await runAutomationCycle();assert.equal(sent.length,1);assert(sent[0].text.includes('Automatic reply'));const delivered=getState().conversations.find(c=>c.id===waiting.id);assert(delivered.deliveredAt);assert.equal(delivered.status,'handled');await runAutomationCycle();assert.equal(sent.length,1);
});
test('the full worker replies to a normal assignment conversation in the broader mode',async()=>{
 const now=Date.now();process.env.GMAIL_ALLOWED_RECIPIENTS='conversation@example.com';
 setMeta('automation-policy',{version:1,gmail:{enabled:true,replyMode:'conversational',activatedAt:new Date(now-5000).toISOString(),recipients:[{email:'conversation@example.com',addedAt:new Date(now-5000).toISOString()}]},telegram:{enabled:false,mode:'all',people:[]}});
 const sent=[];globalThis.fetch=async(url,options={})=>{url=String(url);let d;
  if(url.includes('/messages?'))d={messages:[{id:'normal-conversation'}]};
  else if(url.includes('/messages/normal-conversation?'))d={id:'normal-conversation',threadId:'normal-thread',internalDate:String(now-1000),payload:{mimeType:'text/plain',headers:[{name:'From',value:'conversation@example.com'}],body:{data:Buffer.from('bro assignment not submitted yet').toString('base64url')}}};
  else if(url.endsWith('/messages/send')){sent.push(JSON.parse(options.body));d={id:'conversation-sent'};}else throw Error('Unexpected request');return new Response(JSON.stringify(d));};
 await runAutomationCycle();assert.equal(sent.length,1);
 const mime=Buffer.from(sent[0].raw,'base64url').toString(),encoded=mime.split('\r\n\r\n')[1];const text=Buffer.from(encoded.replace(/\s/g,''),'base64').toString();
 assert(text.startsWith('What’s still left to finish?'));assert(text.includes('Automatic reply'));assert.equal(sent[0].threadId,'normal-thread');
});
test('a newly saved Gmail sender gets an automatic WhatsApp-style greeting without approval, while earlier mail is not replayed',async()=>{
 const now=Date.now(),address='new-peer@example.com';process.env.GMAIL_ALLOWED_RECIPIENTS='old-list@example.com';
 setMeta('automation-policy',{version:1,gmail:{enabled:true,replyMode:'conversational',activatedAt:new Date(now-5000).toISOString(),recipients:[{email:address,addedAt:new Date(now-5000).toISOString()}]},telegram:{enabled:false,mode:'all',people:[]}});
 const sent=[];globalThis.fetch=async(url,options={})=>{url=String(url);let data;
  if(url.includes('/messages?'))data={messages:[{id:'new-peer-fresh'},{id:'new-peer-before-permission'}]};
  else if(url.includes('/messages/new-peer-')){const old=url.includes('before-permission');data={id:old?'new-peer-before-permission':'new-peer-fresh',threadId:old?'earlier-thread':'fresh-thread',internalDate:String(now-(old?9000:1000)),payload:{mimeType:'text/plain',headers:[{name:'From',value:address}],body:{data:Buffer.from('Hello varad bhau').toString('base64url')}}};}
  else if(url.endsWith('/messages/send')){sent.push(JSON.parse(options.body));data={id:'new-peer-receipt'};}else throw Error('Unexpected request');return new Response(JSON.stringify(data));};
 await runAutomationCycle();assert.equal(sent.length,1);assert.equal(sent[0].threadId,'fresh-thread');
 const mime=Buffer.from(sent[0].raw,'base64url').toString(),text=Buffer.from(mime.split('\r\n\r\n')[1].replace(/\s/g,''),'base64').toString();assert.match(text,/^Bol\n/);
 const state=getState(),fresh=state.conversations.find(c=>c.external?.messageId==='new-peer-fresh'),old=state.conversations.find(c=>c.external?.messageId==='new-peer-before-permission');assert(fresh.deliveredAt);assert.equal(fresh.status,'handled');assert.equal(old.status,'pending');assert(!old.deliveredAt);assert(!state.feedback.some(f=>f.conversationId===fresh.id));
});
test('removing permission during model generation prevents delivery',async()=>{
 const now=Date.now();process.env.OLLAMA_MODEL='test-model';process.env.GMAIL_ALLOWED_RECIPIENTS='pause@example.com';
 const policy={version:1,gmail:{enabled:true,replyMode:'conversational',activatedAt:new Date(now-5000).toISOString(),recipients:[{email:'pause@example.com',addedAt:new Date(now-5000).toISOString()}]},telegram:{enabled:false,mode:'all',people:[]}};setMeta('automation-policy',policy);let sends=0;
 globalThis.fetch=async(url,options={})=>{url=String(url);let d;
  if(url.includes('/messages?'))d={messages:[{id:'pause-test'}]};
  else if(url.includes('/messages/pause-test?'))d={id:'pause-test',threadId:'pause-thread',internalDate:String(now-1000),payload:{mimeType:'text/plain',headers:[{name:'From',value:'pause@example.com'}],body:{data:Buffer.from('The workshop was interesting today').toString('base64url')}}};
  else if(url.endsWith('/api/chat')){setMeta('automation-policy',{...policy,gmail:{...policy.gmail,enabled:false}});d={message:{content:JSON.stringify({reply:'What was the most interesting part?'})}};}
  else if(url.endsWith('/messages/send')){sends++;d={id:'must-not-send'};}else throw Error('Unexpected request');return new Response(JSON.stringify(d));};
 await runAutomationCycle();assert.equal(sends,0);delete process.env.OLLAMA_MODEL;
});
test('a live draft requiring review never claims delivery or sends a generic substitute',async()=>{
 const now=Date.now(),state=createDemoState();state.settings.enabled=true;state.settings.quietEnabled=false;saveState(state);process.env.OLLAMA_MODEL='review-model';
 setMeta('automation-policy',{gmail:{enabled:true,replyMode:'conversational',activatedAt:new Date(now-5000).toISOString(),recipients:[{email:'review-peer@example.com',addedAt:new Date(now-5000).toISOString()}]},telegram:{enabled:false,people:[]}});
 let modelCalls=0,sends=0;globalThis.fetch=async(url,options={})=>{url=String(url);let data;
 if(url.includes('/messages?'))data={messages:[{id:'review-draft-message'}]};
 else if(url.includes('/messages/review-draft-message?'))data={id:'review-draft-message',threadId:'review-draft-thread',internalDate:String(now-1000),payload:{mimeType:'text/plain',headers:[{name:'From',value:'review-peer@example.com'}],body:{data:Buffer.from('The workshop was interesting today').toString('base64url')}}};
 else if(url.endsWith('/api/chat')){modelCalls++;data={message:{content:JSON.stringify({reply:"I'll attend it with you."})}};}
 else if(url.endsWith('/messages/send')){sends++;throw Error('A reviewed draft must never be sent automatically');}else throw Error('Unexpected request');return new Response(JSON.stringify(data));};
 try{await runAutomationCycle();const c=getState().conversations.find(c=>c.external?.messageId==='review-draft-message');assert.equal(c.status,'draft');assert.match(c.reviewReason,/unsupported/i);assert.equal(c.draft,"I'll attend it with you.");assert(!c.deliveredAt);assert.equal(db.prepare('SELECT COUNT(*) AS total FROM outbox WHERE key=?').get('Gmail:review-draft-message').total,0);assert.equal(sends,0);await runAutomationCycle();assert.equal(modelCalls,1);}finally{delete process.env.OLLAMA_MODEL;}
});
for(const scenario of [
 {name:'real Telegram ingestion and dispatch handle attention openings and retain the previous suggestion across six turns',chatId:4242,baseId:1000,turns:['hi','hi sun','bore ho raha hau bhot','kya','konsa video','comedy'],expected:[/^Bol/,/^Bol/,/^Kuch dekhle/,/funny video|comedy clip/,/Comedy ya gaming/,/Stand-up/]},
 {name:'real Telegram dispatch understands the reported stand-up suggestion and closes at baadme baat karte hai',chatId:5252,baseId:3000,turns:['hi','kya kar raha hai ?','kuch nahi yar bore ho raha hu','standup?','kuch nhi chak thike baadme baat karte hai'],expected:[/^Bol/,/Bol|Bata/,/^Kuch dekhle/,/stand-up/,/bye/i]},
])test(scenario.name,async()=>{
 const RealDate=globalThis.Date,base=RealDate.now();let clock=base;
 // Advance channel cooldowns deterministically without waiting or sending a
 // real Telegram request. Date construction and Date.now share the same clock.
 class ClockDate extends RealDate{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
 globalThis.Date=ClockDate;
 const modelBefore=process.env.OLLAMA_MODEL;process.env.OLLAMA_MODEL='must-not-be-needed';
 try{
  const state=createDemoState();state.settings.enabled=true;state.settings.quietEnabled=false;
  state.contacts.push({id:'worker-voice',name:'Imported source',relationship:'Friend'});
  state.conversations.push({id:'worker-import',source:'import',platform:'WhatsApp',contactId:'worker-voice',status:'handled',messages:Array.from({length:12},(_,i)=>({id:`voice-${i}`,direction:'outbound',authorship:'owner',text:i%2?'Ha bhai':'Bol',at:new RealDate(base-86400000+i*1000).toISOString()}))});saveState(state);
  setMeta('automation-policy',{version:1,gmail:{enabled:false,recipients:[]},telegram:{enabled:true,mode:'all',replyMode:'conversational',people:[],activatedAt:new RealDate(base-5000).toISOString()}});
  const {turns,chatId,baseId}=scenario,sent=[],modelTurns=[];let index=0;
  globalThis.fetch=async(url,options={})=>{
   url=String(url);let data;
   if(url.endsWith('/getUpdates'))data={ok:true,result:[{update_id:baseId+index,message:{message_id:baseId+index,chat:{id:chatId,type:'private'},from:{id:chatId,first_name:'New sender'},text:turns[index],date:Math.floor((clock-1000)/1000)}}]};
   else if(url.endsWith('/sendMessage')){const body=JSON.parse(options.body);sent.push(body);data={ok:true,result:{message_id:2000+index}};}
   else if(url.endsWith('/api/chat')){modelTurns.push(turns[index]);throw Error('Grounded continuation must not fall back to the model');}
   else throw Error('Unexpected network request');return new Response(JSON.stringify(data));
  };
  for(index=0;index<turns.length;index++){
   clock=base+index*20000;await runAutomationCycle();assert.equal(sent.length,index+1,`missing reply to ${turns[index]}`);
   const delivered=getState().conversations.find(c=>c.external?.chatId===String(chatId)&&c.external?.messageId===`bot:${chatId}:${baseId+index}`);assert(delivered?.deliveredAt);assert.equal(delivered.status,'handled');
  }
  assert.deepEqual(modelTurns,[],JSON.stringify(sent.map(s=>s.text)));sent.forEach((reply,i)=>assert.match(reply.text,scenario.expected[i],turns[i]));
  assert(sent.every(s=>s.chat_id===String(chatId)&&s.text.includes('[Automatic reply · Ghost Mode]')));assert(!sent.slice(1).some(s=>/tell me a little more|aaj kya hua|what happened/i.test(s.text)));
  const contact=getState().contacts.find(c=>c.externalIdentity===`Telegram:${chatId}`);assert.equal(contact.relationshipOrigin,'learned');assert(!contact.voiceContactId);
  if(chatId===5252)assert(!/[?？]/.test(sent.at(-1).text));
  index=turns.length-1;await runAutomationCycle();assert.equal(sent.length,turns.length);
 }finally{globalThis.Date=RealDate;globalThis.fetch=originalFetch;if(modelBefore===undefined)delete process.env.OLLAMA_MODEL;else process.env.OLLAMA_MODEL=modelBefore;}
});
test('the Gmail worker clarifies the reported completion question without congratulating or inventing task status',async()=>{
 const now=Date.now(),state=createDemoState();state.settings.enabled=true;state.settings.quietEnabled=false;
 state.contacts.push({id:'mail-wp-style',name:'WhatsApp writing source',relationship:'Friend'});state.conversations.push({id:'mail-wp-import',contactId:'mail-wp-style',source:'import',platform:'WhatsApp',status:'handled',messages:Array.from({length:12},(_,i)=>({id:`mw${i}`,direction:'outbound',authorship:'owner',text:i%2?'konsa':'Ha bhai',at:new Date(now-86400000+i*1000).toISOString()}))});saveState(state);
 process.env.GMAIL_ALLOWED_RECIPIENTS='progress@example.com';setMeta('automation-policy',{version:1,gmail:{enabled:true,replyMode:'conversational',activatedAt:new Date(now-5000).toISOString(),recipients:[{email:'progress@example.com',addedAt:new Date(now-5000).toISOString()}]},telegram:{enabled:false,mode:'all',people:[]}});
 const sent=[];globalThis.fetch=async(url,options={})=>{url=String(url);let d;
  if(url.includes('/messages?'))d={messages:[{id:'owner-progress-question'}]};
  else if(url.includes('/messages/owner-progress-question?'))d={id:'owner-progress-question',threadId:'progress-thread',internalDate:String(now-1000),payload:{mimeType:'text/plain',headers:[{name:'From',value:'progress@example.com'}],body:{data:Buffer.from('Hey!!!\r\nHave you completed the assignments??').toString('base64url')}}};
  else if(url.endsWith('/messages/send')){sent.push(JSON.parse(options.body));d={id:'progress-reply'};}else throw Error('Unexpected request');return new Response(JSON.stringify(d));};
 await runAutomationCycle();assert.equal(sent.length,1);const mime=Buffer.from(sent[0].raw,'base64url').toString(),encoded=mime.split('\r\n\r\n')[1],text=Buffer.from(encoded.replace(/\s/g,''),'base64').toString();assert(text.startsWith('Which assignment?'));assert(!/great|completed|finished/i.test(text));assert(text.includes('Automatic reply'));assert.equal(sent[0].threadId,'progress-thread');
});
