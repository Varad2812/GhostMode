export type Relationship =
  "Friend" | "Family" | "Professor" | "Work" | "Unknown";
export type Page =
  | "Overview"
  | "Conversations"
  | "Your twin"
  | "Memory"
  | "Autopilot"
  | "Connections"
  | "Activity";
export interface Message {
  id: string;
  direction: string;
  text: string;
  at: string;
  sender?: string;
  authorship?: string;
}
export interface Contact {
  id: string;
  name: string;
  initials: string;
  relationship: Relationship;
  color: string;
  note: string;
  voiceContactId?: string;
  relationshipOrigin?: "manual" | "learned" | "linked";
  relationshipEstimate?: { relationship: string; source:string; score:number; reasons:string[]; messages:number; scoreLabel?:string };
}
export interface Conversation {
  id: string;
  contactId: string;
  platform: string;
  subject: string;
  source: string;
  status: string;
  createdAt: string;
  messages: Message[];
  draft?: string;
  external?: Record<string, string>;
  deliveredAt?: string;
  supersededBy?: string;
  reviewReason?: string;
  evidenceRole?: "reference";
  referenceAuthor?: string;
}
export interface Style {
  formality: number;
  warmth: number;
  brevity: number;
  emoji: number;
  greeting: string;
  closing: string;
  phrases: string[];
}
export interface Memory {
  id: string;
  text: string;
  contactId: string | null;
  kind: string;
  source: string;
  createdAt: string;
}
export interface Event {
  id: string;
  type: string;
  title: string;
  detail: string;
  at: string;
}
export interface State {
  version: number;
  styleRevision?:number;
  owner: string;
  contacts: Contact[];
  conversations: Conversation[];
  styles: Record<Relationship, Style>;
  memories: Memory[];
  settings: {
    enabled: boolean;
    threshold: number;
    allowedRelationships: string[];
    disclosure: boolean;
    ownerName: string;
    quietStart: string;
    quietEnd: string;
    quietEnabled: boolean;
  };
  events: Event[];
  feedback: Array<{
    id: string;
    relationship: string;
    kind: string;
    original: string;
    edited: string;
    at: string;
  }>;
  learning?: {enabled?:boolean;learnedAt?:string;signature?:string;passageCount?:number;topicCount?:number;trainingChats?:number;ignoredContextIds?:string[];analysisVersion?:number;analyzedMessages?:number;pairedReplies?:number};
}
export interface Decision {
  action: string;
  risk: string;
  intent: string;
  confidence: number;
  factors: string[];
  memories: Array<Memory & { score: number }>;
  relationship: string;
  evidence: number;
  scoreLabel: string;
}
