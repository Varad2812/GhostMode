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
}
export interface Contact {
  id: string;
  name: string;
  initials: string;
  relationship: Relationship;
  color: string;
  note: string;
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
