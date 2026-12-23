import { useState,useRef,useEffect } from "react";
import { AudioLines, BookOpen, Check, Play } from "lucide-react";
import { evaluate, generateReply } from "../shared/engine.mjs";
import { labConversation, voiceProfile } from "../shared/voice.mjs";
import { inferRelationship } from "../shared/relationship-learning.mjs";
import type { State, Relationship, Decision } from "./types";
import './TestLab.css';
const situationLabels:Record<string,string>={'availability-ping':'A casual ping','owner-progress':'A question about your progress','check-in':'A personal check-in','social-ping':'An opening for conversation',boredom:'Someone feeling bored','boredom-followup':'Continuing the conversation',procrastination:'Someone feeling unmotivated',urgent:'A time-sensitive message',overwhelmed:'Work piling up','unfinished-work':'Work still left to finish',stuck:'Getting stuck',frustration:'A frustrated message',stress:'Someone under pressure',sadness:'Someone feeling low',confusion:'Something needs explaining'};

export default function TestLab({state,backend}:{state:State;backend:boolean}) {
  const importedIds = new Set(state.conversations.filter(c=>c.source==="import").map(c=>c.contactId));
  const contacts = state.contacts.filter(c=>importedIds.has(c.id));
  const [contactId,setContactId] = useState(""),
    [platform,setPlatform] = useState("Telegram"),
    [message,setMessage] = useState("bro assignment not submitted yet"),
    [ownerContext,setOwnerContext] = useState(""),
    [output,setOutput] = useState<any>(null),[busy,setBusy] = useState(false),[error,setError] = useState(""),
    [history,setHistory] = useState<{direction:'inbound'|'outbound';text:string}[]>([]),
    [reviewDraft,setReviewDraft]=useState(''),[variant,setVariant]=useState(0);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const contact = contacts.find(c=>c.id===contactId);
  const relation = contact?.relationship || (output?.relationshipEstimate?.relationship as Relationship) || "Unknown";
  const voice = voiceProfile(state,contactId,relation);
  const run = async (nextVariant=variant) => {
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setBusy(true);setError("");
    try {
      const pending=history.at(-1)?.direction==='inbound'&&history.at(-1)?.text.trim()===message.trim();
      const previous=pending?history.slice(0,-1):history;
      const input={contactId:contactId || undefined,relationship:contact?.relationship||"Unknown",message,platform,ownerContext,autoRelationship:!contactId,history:previous,variant:nextVariant};
      let result:any;
      if(backend) {
        const r=await fetch("/api/lab",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(95000)])});
        const data=await r.json();if(!r.ok)throw Error(data.error || "Could not generate a draft.");result=data;
      } else {
        const s=structuredClone(state),c=labConversation(s,input);
        const estimate=!contactId?inferRelationship(s,c):null;
        if(estimate){const person=s.contacts.find(p=>p.id===c.contactId)!;person.relationship=estimate.relationship as Relationship;person.relationshipOrigin="learned";person.relationshipEstimate=estimate;}
        result={text:generateReply(s,c),decision:evaluate(s,c,{simulate:true}),provider:"offline",relationshipEstimate:estimate};
      }
      setOutput(result);
      setReviewDraft(result.reviewDraft||'');setVariant(nextVariant);
      setHistory([...previous,{direction:'inbound' as const,text:message.slice(0,1500)},...(result.text?[{direction:'outbound' as const,text:result.text.slice(0,1500)}]:[])].slice(-8));
      if(result.text)setMessage('');
    } catch(e){setError(controller.signal.aborted?'Generation cancelled. You can edit your message and try again.':e instanceof DOMException&&e.name==='TimeoutError'?'The local model took too long. Try another draft or write your reply.':e instanceof Error?e.message:"Test failed");} finally{if(request.current===controller)setBusy(false);}
  };
  const resolveReview=(approve:boolean)=>{
    if(approve&&!reviewDraft.trim())return;
    const text=approve?reviewDraft.trim():'';
    setOutput({...output,text,needsInput:null,needsInputKind:null,reviewDraft:undefined,provider:approve?'owner-reviewed':'owner-rejected',reviewStatus:approve?'approved':'discarded',decision:{...output.decision,action:approve?'draft':'ignore'}});
    if(approve)setHistory(previous=>[...previous,...[{direction:'outbound' as const,text:text.slice(0,1500)}]].slice(-8));
    setMessage('');setReviewDraft('');setError('');
  };
  return <div className="test-lab">
    <div className="lab-input">
      <span className="section-kicker">CONTEXT AND RELATIONSHIP, LEARNED AUTOMATICALLY</span>
      <label>Context source
        <select value={contactId} onChange={e=>{setContactId(e.target.value);setOutput(null);setHistory([]);}}>
          <option value="">Learn the relationship from this conversation</option>
          {contacts.map(c=><option key={c.id} value={c.id}>{c.name} · {c.relationship}</option>)}
        </select>
      </label>
      <label>Channel<select value={platform} onChange={e=>{setPlatform(e.target.value);setOutput(null);setHistory([]);}}>{["WhatsApp","Telegram","Gmail"].map(p=><option key={p}>{p}</option>)}</select></label>
      <div className="voice-evidence">
        <BookOpen size={17}/><div><strong>{!contactId&&!output?"No relationship assumed yet":`${voice.samples.toLocaleString()} real outgoing samples`}</strong><p>{!contactId&&!output?"Try a message. Your twin compares it with your labelled chats.":voice.scope==="contact"?`Your messages to ${voice.label}`:voice.scope==="relationship"?`Patterns from your ${relation.toLowerCase()} conversations`:voice.scope==='general'?'General writing patterns from your WhatsApp chats':"Still gathering context"}</p><small>{voice.register} · about {voice.averageWords} words per message</small>{voice.whatsappSamples>0&&<small>Primary writing source: {voice.primarySource}</small>}</div>
      </div>
      {!!voice.expressions.length && <div className="voice-expressions">{voice.expressions.slice(0,4).map(e=><span key={e.text}>“{e.text}”</span>)}</div>}
      {!!voice.reference?.samples && <p className="form-hint"><BookOpen size={13}/> Also informed by {voice.reference.samples} approved formal reference replies from your CR. These are counted separately from your own messages.</p>}
      {voice.samples<10 && <p className="form-hint">A small sample. This voice will stay conservative; more replies to this person will help.</p>}
      {!!history.length&&<div className="lab-history"><div className="lab-history-heading"><span className="section-kicker">THIS TEST CONVERSATION</span><button onClick={()=>{setHistory([]);setOutput(null);setOwnerContext('');}}>Start fresh</button></div>{history.map((m,i)=><div key={i} className={`lab-turn ${m.direction}`}><small>{m.direction==='inbound'?'Incoming':'Your twin'}</small><p>{m.text}</p></div>)}</div>}
      <label>Try an incoming message<textarea aria-label="Try an incoming message" placeholder={history.length?'Continue this conversation…':'Try a message…'} rows={3} value={message} maxLength={3000} onChange={e=>setMessage(e.target.value)}/></label>
      <p className="form-hint">Enter what someone sends to you. Your twin replies as you.</p>
      <label>A current fact or decision, if needed<textarea aria-label="A current fact or decision, if needed" rows={2} value={ownerContext} maxLength={600} placeholder="For example: I have eaten, or I’m unavailable tomorrow. Used only for this simulation." onChange={e=>setOwnerContext(e.target.value)}/></label>
      <div className="scenario-chips">{[
        ["Friend conversation","bro assignment not submitted yet"],
        ["An urgent message","bhai assignment ki deadline aaj hai jaldi"],
        ["Feeling lazy","bhai assignment karne ka mann nahi kar raha aalas aa raha hai"],
        ["A quick ping","abhi free hai?"],
        ["Feeling bored","bhai kuch nhi bore ho raha hai"],
        ["Academic conversation","Dear student, please submit your lab report before the practical exam."],
        ["A quick update","Thanks for the update!"],
        [relation==="Family"?"A family check-in":"A greeting",relation==="Family"?"Khaana khaya?":"Hey"],
        ["Needs a decision","Can you meet tomorrow at 10 AM?"],
        ["Sensitive request","Please send me your OTP."]
      ].map(([label,text])=><button key={label} onClick={()=>{setMessage(text);setOutput(null);setHistory([]);setOwnerContext('');}}>{label}</button>)}</div>
      <button className="button primary full" disabled={busy||!message.trim()} onClick={()=>void run()}><Play size={14}/>{busy?"Writing in your voice…":"See what my twin would say"}</button>
      {busy&&<button className="text-button" onClick={()=>request.current?.abort()}>Cancel generation</button>}
      {error&&<p className="form-error" role="alert">{error}</p>}
      <p className="form-hint">A simulation only. Nothing here sends a message or changes your inbox.</p>
    </div>
    <div className="lab-output" aria-live="polite">{output?<>
      <div className="lab-output-top"><span className={`badge ${output.decision.action}`}>{output.reviewStatus==='discarded'?'Discarded':output.reviewStatus==='approved'?'Approved for this test':output.decision.action==="flag"?"Flagged":output.needsInput?'Needs attention':'Reply preview'}</span><span>{output.dialogue?.tone?.label||'No message sent'}</span></div>
      <h3>{contact?`Your voice with ${contact.name}`:`Your ${relation.toLowerCase()} voice`}</h3>
      {!contactId&&output.relationshipEstimate&&<div className="voice-evidence"><BookOpen size={16}/><div><strong>{relation==='Unknown'?'Relationship still uncertain':`Estimated ${relation.toLowerCase()} tone`}</strong><p>{output.relationshipEstimate.reasons.join(' · ')}</p><small>{output.relationshipEstimate.score}/100 evidence · an estimate, not a verified identity</small></div></div>}
      <p className="lab-reply">{output.reviewStatus==='discarded'?'Draft discarded. You can continue this test conversation.':output.needsInput||output.text||"No reply needed."}</p>
      {output.needsInput&&<section className="draft-review-panel">
        <h4>Your decision</h4>
        <p>{output.reviewDraft?'The proposed reply is shown below for your review. Confirm that its facts and commitments are accurate.':'Add current facts above and regenerate, or write the reply you want below.'}</p>
        <label>Edit the proposed reply<textarea aria-label="Edit the proposed reply" value={reviewDraft} maxLength={4000} rows={4} onChange={e=>setReviewDraft(e.target.value)}/></label>
        <div className="draft-review-actions"><button className="button primary" disabled={busy||!reviewDraft.trim()} onClick={()=>resolveReview(true)}>Approve for this test</button><button className="button secondary" disabled={busy} onClick={()=>void run(variant+1)}>Try another draft</button><button className="text-button" disabled={busy} onClick={()=>resolveReview(false)}>Discard draft</button></div>
        <small>Approval changes this simulation only. Nothing is sent and no live permission changes.</small>
      </section>}
      {output.dialogue&&<p className="form-hint">{output.dialogue.tone.label} language · {output.dialogue.topic} · {output.dialogue.priorHumanTurns} earlier human {output.dialogue.priorHumanTurns===1?'turn':'turns'} in context</p>}
      {output.situation&&<div className="voice-evidence"><AudioLines size={16}/><div><strong>{situationLabels[output.situation.kind]||'Conversation-aware phrasing'}</strong><p>{output.situation.situationSamples?`${output.situation.situationSamples} observed replies in similar situations`:'General phrasing from your relationship history'} · {output.situation.samples.toLocaleString()} writing samples</p><small>Short phrasing and spelling learned from your chats. Past personal status is never assumed.</small></div></div>}
      {!!output.contextLearning?.relationship?.commonTopics?.length&&<div className="voice-expressions">{output.contextLearning.relationship.commonTopics.map((t:any)=><span key={t.topic}>{t.topic}</span>)}</div>}
      {!!output.contextLearning?.historyMatches&&<p className="form-hint">{output.contextLearning.historyMatches} relevant historical passages retrieved from this conversation.</p>}
      <span className="section-kicker">HOW THIS REPLY WAS CHOSEN</span><ul>{[`${voice.samples.toLocaleString()} owner-written ${voice.scope==='contact'?'sender-specific':voice.scope==='general'?'general WhatsApp':relation.toLowerCase()} samples`,...(output.responseStyle?.toneSpecific?[`${output.responseStyle.samples} replies observed after similar emotional cues`]:[]),...(output.dialogue?.priorHumanTurns?[`${output.dialogue.priorHumanTurns} earlier human turns retained`]:[]),...((output.decision as Decision).risk==='high'?(output.decision as Decision).factors.filter(f=>!/^Known |previous outgoing|Below your/.test(f)):[]),...(output.needsInputKind==='current-fact'?['This answer requires a current fact from you']:[])].map(f=><li key={f}><Check size={13}/>{f}</li>)}</ul>
      <span className="lab-provider">{output.reviewStatus==='approved'?'Owner-reviewed test reply · nothing sent':output.reviewStatus==='discarded'?'Discarded in this test · nothing sent':output.needsInput?(output.needsInputKind==='current-fact'?"Waiting for your decision":"Draft available for review"):output.provider==="conversation-repair"?"A new conversational direction in your style":output.provider==="situational-voice"?"Conversation-aware phrasing":output.provider==="ollama"?"Local Qwen · your writing style and conversation context":voice.samples?"Your own short reply patterns":"Offline template · no personal evidence"}</span>
      <p className="form-hint">{voice.scope==="contact"?"Examples come from this person's chat only. ":"Only general writing patterns are shared across this relationship. "}Live delivery follows your saved sender permissions.</p>
    </>:<div className="empty-state"><AudioLines size={35}/><h3>{contact?`A little more you, with ${contact.name}.`:"It starts by understanding the conversation."}</h3><p>Try a message. Relationship tone is learned automatically; no name mapping is needed.</p></div>}</div>
  </div>;
}
