import { useState } from "react";
import { BookOpen, BrainCircuit, ChevronRight, RefreshCw, Users, X } from "lucide-react";
import { contextIndex, learnedContextCards } from "../shared/context-learning.mjs";
import { trainRelationshipModel } from "../shared/relationship-learning.mjs";
import {learningAnalysis} from '../shared/dialogue-learning.mjs';
import './LearningAnalysis.css';
import type { State } from "./types";
type LearnedCard={id:string;contactId:string;topic:string;count:number;firstObservedAt:string;lastObservedAt:string;conversationId:string;evidence:Array<{messageId:string;at:string;speaker:string;text:string}>};
type AnalysisReport={personalChats:number;referenceChats:number;analyzedMessages:number;pairedReplies:number;chats:Array<{conversationId:string;name:string;relationship:string;reference:boolean;writing:{samples:number};tones:Array<{label:string;count:number}>}>};

export default function ContextLearningPanel({state,backend,onRefresh,onHide,onOpen}:{state:State;backend:boolean;onRefresh:()=>Promise<void>;onHide:(id:string)=>void;onOpen:(id:string)=>void}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[all,setAll]=useState(false);
  const index=contextIndex(state),model=trainRelationshipModel(state);
  const analysis:AnalysisReport=learningAnalysis(state);
  const cards:LearnedCard[]=learnedContextCards(state);
  const estimates=state.contacts.filter(c=>c.relationshipOrigin==='learned'&&c.relationshipEstimate&&state.conversations.some(t=>t.source==='live'&&t.contactId===c.id));
  const rebuild=async()=>{setBusy(true);setError('');try{const r=await fetch('/api/learning/rebuild',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const d=await r.json();if(!r.ok)throw Error(d.error||'Learning could not finish.');await onRefresh();}catch(e){setError(e instanceof Error?e.message:'Learning could not finish.');}finally{setBusy(false);}};
  return <section className="context-learning">
    <div className="context-heading"><div><span className="section-kicker">LEARNED FROM YOUR CONVERSATIONS</span><h2>A little history. Better understanding.</h2><p>Relationship tone learns automatically. Past context stays dated and tied to its original conversation.</p></div>{backend&&<button className="button secondary" disabled={busy} onClick={rebuild}><RefreshCw size={14} className={busy?'spin':''}/>{busy?'Learning…':'Refresh learning'}</button>}</div>
    <div className="context-metrics"><div><BookOpen size={18}/><strong>{index.passages.length.toLocaleString()}</strong><span>indexed history passages</span></div><div><BrainCircuit size={18}/><strong>{cards.length}</strong><span>observed topic summaries</span></div><div><Users size={18}/><strong>{model.trainingChats}</strong><span>labelled chats teaching tone</span></div></div>
    <section className="panel sentiment-learning"><span className="section-kicker">EVERY IMPORT, ACCOUNTED FOR</span><h3>Context, tone and the way you respond.</h3><p>{analysis.personalChats} personal conversations and {analysis.referenceChats} formal references · {analysis.analyzedMessages.toLocaleString()} usable messages analysed · {analysis.pairedReplies.toLocaleString()} historical replies paired with incoming context.</p><details><summary>See all {analysis.chats.length} source conversations</summary><div className="learning-source-scroll"><table><thead><tr><th>Conversation</th><th>Source</th><th>Writing samples</th><th>Observed language cues</th></tr></thead><tbody>{analysis.chats.map(c=><tr key={c.conversationId}><td><button onClick={()=>onOpen(c.conversationId)}>{c.name}</button><small>{c.relationship}</small></td><td>{c.reference?'CR reference':'Your writing'}</td><td>{c.writing.samples.toLocaleString()}</td><td>{c.tones.slice(0,3).map(t=>`${t.label} (${t.count})`).join(' · ')||'Mostly neutral'}</td></tr>)}</tbody></table></div></details><small>Sentiment labels describe wording, not verified feelings. Names, private events and old personal status never become shared reply templates.</small></section>
    <section className="panel relationship-learning"><h3>It learns the relationship as you talk.</h3><p>No names or manual mapping required. An estimate changes tone; it never changes who may receive a reply.</p>
      <div className="learned-relationships">{estimates.length?estimates.map(c=><div key={c.id}><span className={`avatar ${c.color}`}>{c.initials}</span><div><strong>{c.name}</strong><small>{state.conversations.find(t=>t.source==='live'&&t.contactId===c.id)?.platform} · {c.relationshipEstimate!.messages} incoming messages observed</small></div><span className="estimated-relation">{c.relationship==='Unknown'?'Still learning':`Estimated ${c.relationship.toLowerCase()}`}<small>{c.relationshipEstimate!.score}/100 evidence</small></span></div>):<p>A new sender stays uncertain until their conversation provides enough evidence.</p>}</div>
      <small className="context-footnote">Evidence scores are estimates, not measured accuracy. A greeting alone cannot establish a relationship.</small>
    </section>
    <div className="context-card-grid">{(all?cards:cards.slice(0,6)).map(card=><article className="panel learned-context-card" key={card.id}>
      <div className="learned-card-top"><span><BookOpen size={14}/>Observed history</span><button className="icon-button" aria-label={`Hide summary ${card.topic} for ${state.contacts.find(c=>c.id===card.contactId)?.name}`} onClick={()=>onHide(card.id)}><X size={14}/></button></div>
      <h3>{card.topic}</h3><p>{state.contacts.find(c=>c.id===card.contactId)?.name} · {card.count} relevant messages</p><small>{new Date(card.firstObservedAt).toLocaleDateString()} – {new Date(card.lastObservedAt).toLocaleDateString()}</small>
      <details><summary>Supporting messages</summary>{card.evidence.map(e=><blockquote key={e.messageId}><small>{e.speaker==='owner'?'You':'Contact'} · {new Date(e.at).toLocaleDateString()}</small><p>{e.text}</p></blockquote>)}</details>
      <button className="text-button" onClick={()=>onOpen(card.conversationId)}>Open original conversation<ChevronRight size={13}/></button>
    </article>)}</div>
    {cards.length>6&&<button className="button secondary" onClick={()=>setAll(!all)}>{all?'Show fewer summaries':`Show all ${cards.length} summaries`}</button>}
    <p className="context-footnote">CR exports teach formal phrasing only. Their personal history is excluded. Hiding a summary keeps the original chat intact.</p>
    {error&&<p className="form-error" role="alert">{error}</p>}
  </section>;
}
