import { useEffect, useState } from "react";
import { Mail, MessageCircle, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import type { State } from "./types";
import {policyWithPendingEmail,saveReplyPermissions} from '../shared/permission-save.mjs';
import {dailyReplyUsage,dailyReplyLimit} from '../server/automation.mjs';

export default function AutomationPanel({state,onSaved}:{state:State;onSaved:()=>Promise<void>}) {
  const [policy,setPolicy]=useState<any>(null),[email,setEmail]=useState(""),[chatId,setChatId]=useState(""),[voiceId,setVoiceId]=useState(""),[telegramVoice,setTelegramVoice]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
  const [savedPolicy,setSavedPolicy]=useState('');
  useEffect(()=>{let active=true;fetch("/api/automation").then(r=>r.ok?r.json():Promise.reject()).then(d=>{if(active){setPolicy(d.policy);setSavedPolicy(JSON.stringify(d.policy));}}).catch(()=>{});return()=>{active=false;};},[]);
  const imported=new Set(state.conversations.filter(c=>c.source==="import").map(c=>c.contactId));
  const voices=state.contacts.filter(c=>imported.has(c.id));
  const telegramChats=[...new Map(state.conversations.filter(c=>c.source==="live"&&c.platform==="Telegram"&&c.external?.chatId).map(c=>[c.external!.chatId,{id:c.external!.chatId,name:state.contacts.find(x=>x.id===c.contactId)?.name || c.external!.chatId}])).values()];
  const change=(channel:string,values:any)=>{setPolicy((p:any)=>({...p,[channel]:{...p[channel],...values}}));setMessage("");};
  const save=async()=>{setBusy(true);setError("");setMessage("");try{const d=await saveReplyPermissions(policyWithPendingEmail(policy,email,voiceId));setPolicy(d.policy);setSavedPolicy(JSON.stringify(d.policy));setEmail("");setVoiceId("");setMessage(`Saved ${d.policy.gmail.recipients.length} Gmail senders. Only new incoming messages can trigger replies.`);try{await onSaved();}catch{setMessage("Permissions saved. Refresh the dashboard to reload its status.");}}catch(e){setError(e instanceof Error?e.message:"Could not save settings.");}finally{setBusy(false);}};
  const voiceOptions=<><option value="">Automatic relationship learning</option>{voices.map(c=><option key={c.id} value={c.id}>{c.name} · {c.relationship}</option>)}</>;
  if(!policy)return null;
  const usage=dailyReplyUsage(state,policy);
  return <section className="panel reply-permissions">
    <div className="reply-permissions-header"><div><span className="section-kicker">THE PEOPLE YOUR TWIN CAN REPLY TO</span><h2>Live replies, with your say.</h2><p>Relationship tone learns automatically from each conversation. No name mapping is required.</p></div><ShieldCheck size={22}/></div>
    <fieldset className="reply-channel-grid" disabled={busy} style={{border:0,padding:0,minWidth:0}}>
      <div className="reply-channel"><div className="reply-channel-title"><h3><Mail size={18}/>Gmail</h3><label className="reply-enable"><input type="checkbox" checked={policy.gmail.enabled} onChange={e=>change("gmail",{enabled:e.target.checked})}/>Enable replies</label></div>
        <label className="reply-mode">Gmail reply mode<select value={policy.gmail.replyMode||"simple"} onChange={e=>change("gmail",{replyMode:e.target.value})}><option value="conversational">Autonomous normal conversations</option><option value="simple">Greetings and acknowledgements only</option></select></label>
        <label className="reply-mode">Gmail daily reply limit<input type="number" min={1} max={5000} step={1} value={dailyReplyLimit('Gmail',policy.gmail)} onChange={e=>change('gmail',{dailyLimit:Number(e.target.value)})}/></label>
        <p className={usage.gmail.limited?'form-error':'form-hint'}>{usage.gmail.used} / {usage.gmail.limit} automatic replies in the last 24 hours{usage.gmail.limited?' · Daily limit reached. Increase the limit and save to resume.':''}</p>
        <p className="form-hint">Only these exact sender addresses can receive automatic replies.</p>
        <div className="reply-people">{policy.gmail.recipients.map((r:any)=><div className="reply-person" key={r.email}><div><strong>{r.email}</strong><select aria-label={`Reply voice for ${r.email}`} value={r.voiceContactId||""} onChange={e=>change("gmail",{recipients:policy.gmail.recipients.map((x:any)=>x.email===r.email?{...x,voiceContactId:e.target.value||null}:x)})}>{voiceOptions}</select></div><button className="icon-button" aria-label={`Remove ${r.email}`} onClick={()=>change("gmail",{recipients:policy.gmail.recipients.filter((x:any)=>x.email!==r.email)})}><Trash2 size={15}/></button></div>)}</div>
        <form className="reply-add" onSubmit={e=>{e.preventDefault();void save();}}>
          <label>Sender email<input required type="email" value={email} placeholder="professor@vit.edu" onChange={e=>setEmail(e.target.value)}/></label>
          <label>Optional history source<select value={voiceId} onChange={e=>setVoiceId(e.target.value)}>{voiceOptions}</select></label>
          <button className="button secondary full" type="submit"><Plus size={14}/>{busy?'Saving…':'Add and save email'}</button>
        </form>
      </div>
      <div className="reply-channel"><div className="reply-channel-title"><h3><MessageCircle size={18}/>Telegram bot</h3><label className="reply-enable"><input type="checkbox" checked={policy.telegram.enabled} onChange={e=>change("telegram",{enabled:e.target.checked})}/>Enable replies</label></div>
        <label className="reply-mode">Telegram reply mode<select value={policy.telegram.replyMode||"simple"} onChange={e=>change("telegram",{replyMode:e.target.value})}><option value="conversational">Autonomous normal conversations</option><option value="simple">Greetings and acknowledgements only</option></select></label>
        <label className="reply-mode">Telegram daily reply limit<input type="number" min={1} max={5000} step={1} value={dailyReplyLimit('Telegram',policy.telegram)} onChange={e=>change('telegram',{dailyLimit:Number(e.target.value)})}/></label>
        <p className={usage.telegram.limited?'form-error':'form-hint'}>{usage.telegram.used} / {usage.telegram.limit} automatic replies in the last 24 hours{usage.telegram.limited?' · Daily limit reached. Increase the limit and save to resume.':''}</p>
        <label className="reply-mode">Who can get a reply?<select value={policy.telegram.mode} onChange={e=>change("telegram",{mode:e.target.value})}><option value="all">Everyone who messages the bot</option><option value="selected">Selected people only</option></select></label>
        <div className="reply-people">{policy.telegram.people.map((r:any)=><div className="reply-person" key={r.chatId}><div><strong>{telegramChats.find(c=>c.id===r.chatId)?.name||r.chatId}</strong><small>{voices.find(c=>c.id===r.voiceContactId)?.name || "Automatic relationship learning"} · {r.chatId}</small></div><button className="icon-button" aria-label={`Remove Telegram chat ${r.chatId}`} onClick={()=>change("telegram",{people:policy.telegram.people.filter((x:any)=>x.chatId!==r.chatId)})}><Trash2 size={15}/></button></div>)}</div>
        <form className="reply-add" onSubmit={e=>{e.preventDefault();if(!/^-?\d{1,20}$/.test(chatId.trim())){setError("Select someone who has messaged the bot, or use their numeric chat ID.");return;}if(policy.telegram.people.some((r:any)=>r.chatId===chatId.trim())){setError("That Telegram chat is already on your list.");return;}change("telegram",{people:[...policy.telegram.people,{chatId:chatId.trim(),voiceContactId:telegramVoice||null}]});setChatId("");setTelegramVoice("");setError("");}}>
          <label>Telegram person<select value={telegramChats.some(c=>c.id===chatId)?chatId:""} onChange={e=>setChatId(e.target.value)}><option value="">Choose a person who messaged the bot</option>{telegramChats.map(c=><option key={c.id} value={c.id}>{c.name} · {c.id}</option>)}</select></label>
          <label>Or numeric chat ID<input value={chatId} placeholder="Their bot chat ID" onChange={e=>setChatId(e.target.value)} inputMode="numeric"/></label>
          <label>Optional history source<select value={telegramVoice} onChange={e=>setTelegramVoice(e.target.value)}>{voiceOptions}</select></label>
          <button className="button secondary full" type="submit"><Plus size={14}/>Add Telegram person</button>
        </form>
        <p className="form-hint">Ask them to message @GhostMode_EDI_bot first. This connects bot chats; it does not connect your personal Telegram inbox.</p>
      </div>
    </fieldset>
    {(JSON.stringify(policy)!==savedPolicy||email.trim())&&!busy&&<p className="notice" role="status">Unsaved changes. Save reply permissions to apply them.</p>}
    <div className="reply-permissions-footer"><p>{policy.gmail.replyMode==="conversational"||policy.telegram.replyMode==="conversational"?"Normal conversations can reply automatically in your voice. Missing personal facts, commitments and sensitive requests stay for review. Gmail replies continue within the same thread; a short cooldown prevents duplicate bursts.":"Greetings and acknowledgements only. Switch to autonomous conversations for normal messages such as assignment updates."}</p><button className="button primary" disabled={busy} onClick={save}><Save size={15}/>{busy?"Saving…":"Save reply permissions"}</button></div>
    {error&&<p className="form-error" role="alert">{error}</p>}{message&&<p className="notice" role="status">{message}</p>}
  </section>;
}
