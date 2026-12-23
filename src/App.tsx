import { useState, useEffect, useRef, type ReactNode } from "react";
import {persistWorkspace} from '../shared/workspace-save.mjs';
import {needsFreshLiveDraft,initialReplyDraft,draftProviderLabel} from '../shared/live-draft.mjs';
import {saveLocalReply,deliveryLabel} from '../shared/draft-lifecycle.mjs';
import {automationCandidate} from '../server/automation.mjs';
import {
  Activity,
  Archive,
  AudioLines,
  BookOpen,
  BrainCircuit,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Command,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Flag,
  Ghost,
  HelpCircle,
  Inbox,
  Layers3,
  Link2,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Network,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Users,
  Waypoints,
  X,
  Zap,
} from "lucide-react";
import { createDemoState, relationships, platforms } from "../shared/demo.mjs";
import {
  evaluate,
  generateReply,
  analyzePersona,
  importConversation,
  recordFeedback,
  parseImport,
  uid,
  isQuietTime,
} from "../shared/engine.mjs";
import PresenceField from "./PresenceField";
import LocalConnectionForm from "./LocalConnectionForm";
import TestLab from "./TestLab";
import AutomationPanel from "./AutomationPanel";
import ContextLearningPanel from "./ContextLearningPanel";
import { voiceMessages } from "../shared/voice.mjs";
import { liveHistory } from "../shared/live-context.mjs";
import { readImportFile } from "../shared/import-file.mjs";
import type {
  State,
  Page,
  Contact,
  Conversation,
  Relationship,
  Decision,
} from "./types";

const STORAGE = "ghost-mode.workspace.v1";
const pages: Array<{ name: Page; icon: typeof Ghost }> = [
  { name: "Overview", icon: Layers3 },
  { name: "Conversations", icon: Inbox },
  { name: "Your twin", icon: AudioLines },
  { name: "Memory", icon: Network },
  { name: "Autopilot", icon: Waypoints },
  { name: "Connections", icon: Link2 },
];
const actionNames: Record<string, string> = {
  auto: "Auto-reply ready",
  draft: "Draft ready",
  approval: "Needs your review",
  flag: "Flagged",
  ignore: "No reply needed",
};
const shortNames: Record<string, string> = {
  auto: "Auto-reply",
  draft: "Draft",
  approval: "Review",
  flag: "Flagged",
  ignore: "Archive",
};
const navigationCopy: Record<
  Page,
  { eyebrow: string; title: string; description: string }
> = {
  Overview: {
    eyebrow: "YOUR PRESENCE DESK",
    title: "Less noise. More you.",
    description:
      "A little space between you and everything asking for your attention.",
  },
  Conversations: {
    eyebrow: "ONE QUIETER INBOX",
    title: "Every conversation. In context.",
    description: "Your relationships lead. Your twin follows.",
  },
  "Your twin": {
    eyebrow: "COMMUNICATION DNA",
    title: "Sounds like you. Because it learns.",
    description: "The small things that make your words yours.",
  },
  Memory: {
    eyebrow: "A LITTLE CONTEXT GOES A LONG WAY",
    title: "Remember what matters.",
    description:
      "Useful context, chosen by you. A memory is always yours to remove.",
  },
  Autopilot: {
    eyebrow: "AUTONOMY, ON YOUR TERMS",
    title: "Set the boundaries. Let go.",
    description:
      "Decide where your twin can step in, and where it should step back.",
  },
  Connections: {
    eyebrow: "YOUR WORLD, CONNECTED",
    title: "Different channels. One presence.",
    description:
      "Start with your history. Connect the real world when you’re ready.",
  },
  Activity: {
    eyebrow: "NOTHING HAPPENS IN THE DARK",
    title: "A clear trail of every decision.",
    description: "What your twin did, what you changed, and what it learned.",
  },
};
function initialState(): State {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE) || "null");
    if (
      value?.version === 1 &&
      Array.isArray(value.conversations) &&
      Array.isArray(value.contacts) &&
      value.styles &&
      value.settings
    )
      return value;
  } catch {}
  return createDemoState() as State;
}
function PlatformIcon({
  platform,
  size = 16,
}: {
  platform: string;
  size?: number;
}) {
  return (
    <span
      className={`platform-icon ${platform.toLowerCase()}`}
      style={{ width: size, height: size }}
      aria-label={platform}
    >
      {platform === "Gmail" ? (
        <svg viewBox="0 0 24 20">
          <path
            d="M2 17V3l10 8 10-8v14"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </svg>
      ) : platform === "Telegram" ? (
        <svg viewBox="0 0 24 24">
          <path d="m2 10 19-7-4 18-6-6-4 3 1-7 10-6-8 8" fill="currentColor" />
        </svg>
      ) : platform === "Instagram" ? (
        <svg viewBox="0 0 24 24">
          <rect
            x="3"
            y="3"
            width="18"
            height="18"
            rx="5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          <circle
            cx="12"
            cy="12"
            r="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
        </svg>
      ) : (
        <MessageCircle size={size} />
      )}
    </span>
  );
}
function Avatar({ contact, size = "" }: { contact: Contact; size?: string }) {
  return (
    <span className={`avatar ${contact.color} ${size}`}>
      {contact.initials}
    </span>
  );
}
function Badge({ action, children }: { action: string; children?: ReactNode }) {
  return (
    <span className={`badge ${action}`}>
      {action === "auto" ? (
        <Zap size={12} />
      ) : action === "flag" ? (
        <Flag size={12} />
      ) : action === "approval" ? (
        <UserRound size={12} />
      ) : action === "handled" ? (
        <CheckCheck size={12} />
      ) : null}
      {children || shortNames[action] || action}
    </span>
  );
}
function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      className={`toggle ${on ? "on" : ""}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
    >
      <span />
    </button>
  );
}
function timeAgo(at: string) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000));
  return m < 1
    ? "Just now"
    : m < 60
      ? `${m}m ago`
      : m < 1440
        ? `${Math.floor(m / 60)}h ago`
        : `${Math.floor(m / 1440)}d ago`;
}
function download(name: string, value: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function App() {
  const [state, setState] = useState<State>(initialState),
    [page, setPage] = useState<Page>("Overview"),
    [backend, setBackend] = useState(false),
    [hydrated, setHydrated] = useState(false);
  const [selected, setSelected] = useState<string | null>(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("All"),
    [platformFilter, setPlatformFilter] = useState("All channels");
  const [modal, setModal] = useState<
      | null
      | "import"
      | "test"
      | "memory"
      | "help"
      | "search"
      | "settings"
      | "reset"
    >(null),
    [connection, setConnection] = useState<string | null>(null),
    [toast, setToast] = useState(""),
    [mobile, setMobile] = useState(false),
    [relation, setRelation] = useState<Relationship>("Friend");
  const refreshWorkspace = async () => {
    const r = await fetch("/api/state");
    if (r.ok) {
      const data = await r.json();
      lastSaved.current = JSON.stringify(data);
      setState(data);
    }
  };
  const [apiStatus, setApiStatus] = useState<Record<string, any>>({}),
    [storageError, setStorageError] = useState(false);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    serverReady = useRef(false),
    lastSaved = useRef("");
  const stateRef = useRef(state);
  stateRef.current = state;
  const refreshConnections = async () => {
    await refreshWorkspace();
    const r=await fetch("/api/status");if(r.ok)setApiStatus(await r.json());
  };
  useEffect(() => {
    let alive = true;
    fetch("/api/state")
      .then((r) => {
        if (
          !r.ok ||
          !r.headers.get("content-type")?.includes("application/json")
        )
          throw Error();
        return r.json();
      })
      .then((data) => {
        if (alive && data.version === 1) {
          serverReady.current = true;
          lastSaved.current = JSON.stringify(data);
          setState(data);
          setBackend(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setHydrated(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    const controller=new AbortController();
    try {
      localStorage.setItem(STORAGE, JSON.stringify(state));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
    if (serverReady.current && JSON.stringify(state) !== lastSaved.current) {
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(() => {
        persistWorkspace(state,lastSaved.current?JSON.parse(lastSaved.current):null,{signal:controller.signal})
          .then((saved) => {
            if(controller.signal.aborted)return;
            lastSaved.current=JSON.stringify(saved);setStorageError(false);
            setState(previous=>JSON.stringify(previous)===JSON.stringify(state)?saved:previous);
          })
          .catch((error) => {
            if(controller.signal.aborted)return;
            setToast(
              `${error instanceof Error?error.message:'Server save failed.'} This change is kept in your browser.`,
            );
            setStorageError(true);
          });
      }, 350);
    }
    return () => {
      controller.abort();
      if (persistTimer.current) clearTimeout(persistTimer.current);
    };
  }, [state, hydrated]);
  useEffect(() => {
    if (backend)
      fetch("/api/status")
        .then((r) => r.json())
        .then(setApiStatus)
        .catch(() => {});
  }, [backend, connection]);
  useEffect(() => {
    if(!backend)return;
    const timer=setInterval(async()=>{
      if(JSON.stringify(stateRef.current)!==lastSaved.current)return;
      const r=await fetch("/api/state").catch(()=>null);
      if(!r?.ok)return;
      const data=await r.json();
      if(JSON.stringify(stateRef.current)===lastSaved.current){lastSaved.current=JSON.stringify(data);setState(data);}
    },15000);
    return()=>clearInterval(timer);
  },[backend]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4300);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setModal((m) => (m === "search" ? null : "search"));
      }
      if (e.key === "Escape") {
        setModal(null);
        setSelected(null);
        setConnection(null);
        setMobile(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    document.title = `${page} · Ghost Mode`;
    setMobile(false);
  }, [page]);
  const decisionFor=(c:Conversation)=>{const d={...evaluate(state,c),liveLabel:''};if(c.source==='live'&&apiStatus.policy&&c.status==='pending'){const routing:any=automationCandidate(state,c,apiStatus.policy);if(routing.eligible){d.action='auto';d.liveLabel='Auto-reply queued';}else if(routing.reason==='Daily reply limit reached'){d.action='draft';d.liveLabel=`Daily limit reached (${routing.used}/${routing.limit})`;}else if(routing.reason==='Sender cooldown'){d.action='draft';d.liveLabel='Waiting for cooldown';}}return d;};
  const pending = state.conversations.filter((c) => ['pending','draft'].includes(c.status));
  const review = pending.filter((c) =>
    ["approval", "flag"].includes(decisionFor(c).action),
  );
  const handled = state.conversations.filter((c) => c.status === "handled" && (c.source!=='live'||c.deliveredAt||c.supersededBy));
  const samples = voiceMessages(state, page === "Your twin" ? { relationship: relation } : {});
  const persona = analyzePersona(samples);
  const current = state.conversations.find((c) => c.id === selected);
  const contactFor = (c: Conversation) =>
    state.contacts.find((x) => x.id === c.contactId)!;
  const change = (fn: (s: State) => State) =>
    setState((prev) => fn(structuredClone(prev)));
  const event = (s: State, title: string, detail: string, type = "system") => {
    s.events.unshift({
      id: uid(),
      title,
      detail,
      type,
      at: new Date().toISOString(),
    });
    return s;
  };
  const toggleGhost = () =>
    change((s) => {
      s.settings.enabled = !s.settings.enabled;
      return event(
        s,
        s.settings.enabled
          ? apiStatus.liveAutopilot ? "Live autopilot resumed" : "Simulation autopilot enabled"
          : "Autopilot paused",
        s.settings.enabled
          ? apiStatus.liveAutopilot ? "New eligible messages can receive replies under your saved permissions." : "Eligible demo messages can be handled in a simulation. Live sending is controlled separately by the server."
          : "New messages stay in your review queue.",
      );
    });
  const finish = (
    c: Conversation,
    draft: string,
    kind: string,
    original: string,
  ) => {
    change((s) => {
      const next = recordFeedback(s, c.id, original, draft, kind) as State;
      const thread = next.conversations.find((t) => t.id === c.id)!;
      thread.status = kind === "rejected" ? "rejected" : c.source==='live'?'draft':"handled";
      thread.draft = draft;
      if (kind !== "rejected" && c.source!=='live')
        thread.messages.push({
          id: uid(),
          direction: "outbound",
          text: draft,
          at: new Date().toISOString(),
        });
      return event(
        next,
        kind === "rejected"
          ? "Draft dismissed"
          : c.source === "live"
            ? "Reply saved for platform delivery"
            : "Reply saved in workspace",
        c.source === "live"
          ? "The draft has not been sent. Use the live delivery action after reviewing it."
          : "No external message was sent.",
        "decision",
      );
    });
    setToast(
      kind === "rejected"
        ? "Draft dismissed. Feedback saved."
        : c.source === "live"
          ? "Draft approved locally. It has not been sent."
          : "Reply saved. No external message sent.",
    );
    setSelected(null);
  };
  const runSimulation = () => {
    const next = structuredClone(state);
    if (isQuietTime(next.settings)) {
      setToast("Quiet hours are active. Nothing was processed.");
      return;
    }
    let count = 0;
    for (const c of next.conversations) {
      if (
        c.status !== "pending" ||
        c.source !== "demo" ||
        evaluate(next, c).action !== "auto"
      )
        continue;
      c.messages.push({
        id: uid(),
        direction: "outbound",
        text: generateReply(next, c),
        at: new Date().toISOString(),
      });
      c.status = "handled";
      count++;
    }
    setState(
      event(
        next,
        "Autopilot simulation complete",
        `${count} fictional ${count === 1 ? "conversation" : "conversations"} handled. No platform messages sent.`,
        "decision",
      ),
    );
    setToast(
      count
        ? `${count} demo conversations handled.`
        : "No demo messages meet your current autonomy rules.",
    );
  };
  const header = navigationCopy[page];
  const visible = state.conversations.filter((c) => {
    const contact = contactFor(c),
      d = evaluate(state, c);
    const text = contact.name + " " + c.subject;
    return (
      (text.toLowerCase().includes(search.toLowerCase()) || c.messages.some(m=>m.text.toLowerCase().includes(search.toLowerCase()))) &&
      (platformFilter === "All channels" || c.platform === platformFilter) &&
      (filter === "All" ||
        (filter === "Needs review" &&
          ['pending','draft'].includes(c.status) &&
          ["approval", "flag"].includes(d.action)) ||
        (filter === "Handled" && handled.some(h=>h.id===c.id)) ||
        (filter === "Drafts" &&
          (c.status==='draft'||(c.status === "pending" && ["draft", "auto"].includes(d.action)))))
    );
  });
  return (
    <div className="app-shell">
      {mobile && <div className="nav-scrim" onClick={() => setMobile(false)} />}
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <a
          href="#"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            setPage("Overview");
          }}
        >
          <img src="/ghost.svg" alt="" />
          <span>
            ghost mode<span className="brand-period">.</span>
          </span>
        </a>
        <button
          className="workspace-picker"
          onClick={() => setModal("settings")}
        >
          <span className="workspace-avatar">V</span>
          <span>
            <strong>{state.settings.ownerName}’s space</strong>
            <small>Personal workspace</small>
          </span>
          <ChevronDown size={14} />
        </button>
        <p className="nav-label">WORKSPACE</p>
        <nav>
          {pages.map(({ name, icon: Icon }) => (
            <button
              key={name}
              className={`nav-item ${page === name ? "active" : ""}`}
              onClick={() => {
                setPage(name);
                setSearch("");
                setFilter("All");
              }}
            >
              <Icon size={18} />
              <span>{name}</span>
              {name === "Conversations" && (
                <span className="nav-count">{pending.length}</span>
              )}
              {name === "Connections" && <span className="nav-new">4</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="twin-mini">
            <div className="mini-field">
              <Ghost size={23} />
              <span />
            </div>
            <strong>A little more breathing room.</strong>
            <p>
              Your words. Your relationships.
              <br />
              Your pace.
            </p>
            <button onClick={() => setModal("test")}>
              Meet your twin <AudioLines size={14} />
            </button>
          </div>
          <button
            className={`nav-item ${page === "Activity" ? "active" : ""}`}
            onClick={() => setPage("Activity")}
          >
            <Activity size={17} />
            <span>Activity log</span>
          </button>
          <button className="nav-item" onClick={() => setModal("help")}>
            <HelpCircle size={17} />
            <span>How it works</span>
            <ExternalLink size={12} />
          </button>
          <button className="user-card" onClick={() => setModal("settings")}>
            <span className="user-avatar">
              {state.settings.ownerName.slice(0, 1)}
            </span>
            <span>
              <strong>{state.settings.ownerName}</strong>
              <small>Workspace owner</small>
            </span>
            <Settings2 size={16} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <span className="slash">/</span>
            <strong>{page}</strong>
          </div>
          <div className="topbar-actions">
            <button
              className="search-trigger"
              aria-label="Search workspace"
              onClick={() => setModal("search")}
            >
              <Search size={16} />
              <span>Find anything</span>
              <kbd>⌘ K</kbd>
            </button>
            <span className="top-divider" />
            <span className="mode-label">
              <span className="status-dot" />
              {backend ? "Local workspace" : "Demo workspace"}
            </span>
            <button
              className="top-avatar"
              onClick={() => setModal("settings")}
              aria-label="Workspace settings"
            >
              {state.settings.ownerName.slice(0, 1)}
            </button>
          </div>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">{header.eyebrow}</p>
              <h1>{header.title}</h1>
              <p className="page-description">{header.description}</p>
            </div>
            <div className="heading-actions">
              {page === "Overview" ? (
                <>
                  <span className="date-label">
                    {new Date().toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                  <button
                    className="button secondary"
                    onClick={() => setModal("import")}
                  >
                    <Upload size={15} />
                    Import history
                  </button>
                </>
              ) : page === "Memory" ? (
                <button
                  className="button primary"
                  onClick={() => setModal("memory")}
                >
                  <Plus size={16} />
                  Add memory
                </button>
              ) : page === "Activity" ? (
                <button
                  className="button secondary"
                  onClick={() =>
                    download("ghost-mode-activity.json", state.events)
                  }
                >
                  <Download size={15} />
                  Export log
                </button>
              ) : (
                <button
                  className="button secondary"
                  onClick={() => setModal("test")}
                >
                  <Play size={14} />
                  Test your twin
                </button>
              )}
            </div>
          </div>
          {storageError && (
            <div className="notice warning">
              Workspace storage needs attention. Export your data before leaving
              this page.
            </div>
          )}
          {backend && (page === "Overview" || page === "Autopilot") && <AutomationPanel state={state} onSaved={refreshConnections} />}
          {page === "Overview" && (
            <>
              <div className="overview-top">
                <section className="hero-card">
                  <div className="hero-copy">
                    <div className="hero-kicker">
                      <span className="status-dot" />
                      {state.settings.enabled
                        ? apiStatus.liveAutopilot ? "LIVE REPLIES · YOUR PERMISSIONS" : "YOUR TWIN IS IN SIMULATION"
                        : "YOUR TWIN, STANDING BY"}
                    </div>
                    <h2>
                      Be there.
                      <br />
                      <span>Even when you’re not.</span>
                    </h2>
                    <p>
                      A familiar voice. A thoughtful reply.
                      <br />
                      More room for the life beyond your inbox.
                    </p>
                    <div className="hero-actions">
                      <button
                        className={`button ${state.settings.enabled ? "hero-pause" : "mint"}`}
                        onClick={toggleGhost}
                      >
                        {state.settings.enabled ? (
                          <Pause size={15} />
                        ) : (
                          <Power size={15} />
                        )}{" "}
                        {state.settings.enabled
                          ? "Pause autopilot"
                          : "Enter ghost mode"}
                      </button>
                      <button
                        className="hero-link"
                        onClick={() => setModal("test")}
                      >
                        Take it for a spin <Play size={13} />
                      </button>
                    </div>
                    <span className="hero-footnote">
                      {apiStatus.liveAutopilot && state.settings.enabled ? "LIVE · NEW MESSAGES UNDER YOUR REPLY PERMISSIONS" : "AUTOPILOT PAUSED · NO AUTOMATIC SENDS"}
                    </span>
                  </div>
                  <div className="hero-art">
                    <div className="field-rings" />
                    <PresenceField active={state.settings.enabled} />
                    <span className="art-coordinate top">PRESENCE / 001</span>
                    <span className="art-coordinate bottom">
                      <span />
                      YOURS, IN EVERY DETAIL
                    </span>
                  </div>
                </section>
                <section className="twin-status panel">
                  <div className="panel-top">
                    <span className="section-kicker">YOUR DIGITAL TWIN</span>
                    <AudioLines size={17} />
                  </div>
                  <div className="twin-heading">
                    <div className="twin-symbol">
                      <Ghost size={30} />
                    </div>
                    <div>
                      <h3>A familiar version of you.</h3>
                      <span className="subtle">
                        Built around your relationships
                      </span>
                    </div>
                  </div>
                  <div className="profile-readout">
                    <span>Style evidence</span>
                    <strong>{persona.samples} outgoing samples</strong>
                  </div>
                  <div className="evidence-line">
                    <span
                      style={{
                        width: `${Math.min((persona.samples / 50) * 100, 100)}%`,
                      }}
                    />
                  </div>
                  <p className="evidence-note">
                    {persona.confidence}. More real history helps your twin find
                    your voice.
                  </p>
                  <div className="twin-traits">
                    <span>Relationship-aware</span>
                    <span>Always editable</span>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => setPage("Your twin")}
                  >
                    Explore your communication DNA <ChevronRight size={15} />
                  </button>
                </section>
              </div>
              <div className="metrics-grid">
                <Metric
                  icon={<MessageCircle size={18} />}
                  label="In your workspace"
                  value={state.conversations.length}
                  detail="Across four channels"
                />
                <Metric
                  icon={<CheckCheck size={18} />}
                  label="Handled here"
                  value={handled.length}
                  detail="Saved in this workspace"
                />
                <Metric
                  icon={<UserRound size={18} />}
                  label="A moment from you"
                  value={review.length}
                  detail="Context needs your judgment"
                  accent
                />
                <Metric
                  icon={<Network size={18} />}
                  label="Pieces of context"
                  value={state.memories.length}
                  detail="Memories you control"
                />
              </div>
              <div className="overview-bottom">
                <section className="panel attention-panel">
                  <div className="section-header">
                    <div>
                      <h2>
                        A moment from you{" "}
                        <span className="count-pill">{review.length}</span>
                      </h2>
                      <p>Some things are better with your touch.</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => {
                        setPage("Conversations");
                        setFilter("Needs review");
                      }}
                    >
                      View all <ChevronRight size={14} />
                    </button>
                  </div>
                  <div className="attention-list">
                    {review.slice(0, 3).map((c) => {
                      const contact = contactFor(c),
                        d = evaluate(state, c);
                      return (
                        <button
                          className="attention-row"
                          key={c.id}
                          onClick={() => setSelected(c.id)}
                        >
                          <Avatar contact={contact} />
                          <div className="attention-content">
                            <div className="row-title">
                              <strong>{contact.name}</strong>
                              <span>{timeAgo(c.createdAt)}</span>
                            </div>
                            <p>
                              {
                                c.messages
                                  .filter((m) => m.direction === "inbound")
                                  .at(-1)?.text
                              }
                            </p>
                            <div className="row-meta">
                              <PlatformIcon platform={c.platform} size={13} />
                              <span>{c.platform}</span>
                              <span className="meta-dot">·</span>
                              <span>{contact.relationship}</span>
                            </div>
                          </div>
                          <Badge action={d.action} />
                          <ChevronRight className="row-chevron" size={16} />
                        </button>
                      );
                    })}
                    {review.length === 0 && (
                      <Empty
                        icon={<CheckCheck />}
                        title="All caught up."
                        text="Your review queue is clear."
                      />
                    )}
                  </div>
                </section>
                <section className="panel rhythm-panel">
                  <div className="section-header">
                    <div>
                      <h2>Different people. Same you.</h2>
                      <p>Your tone changes. Your identity doesn’t.</p>
                    </div>
                    <Users size={18} />
                  </div>
                  <div className="relationship-bars">
                    {(
                      [
                        "Friend",
                        "Family",
                        "Professor",
                        "Work",
                      ] as Relationship[]
                    ).map((r) => (
                      <button
                        key={r}
                        onClick={() => {
                          setRelation(r);
                          setPage("Your twin");
                        }}
                      >
                        <span>
                          {r === "Friend"
                            ? "Friends"
                            : r === "Professor"
                              ? "Academics"
                              : r}
                        </span>
                        <div className={`tone-bar ${r.toLowerCase()}`}>
                          <span
                            style={{ width: `${state.styles[r].formality}%` }}
                          />
                        </div>
                        <strong>
                          {r === "Friend"
                            ? "Casual"
                            : r === "Family"
                              ? "Warm"
                              : r === "Professor"
                                ? "Formal"
                                : "Direct"}
                        </strong>
                      </button>
                    ))}
                  </div>
                  <div className="rhythm-footer">
                    <span>
                      <span className="tiny-square" />
                      One persona. Many registers.
                    </span>
                    <button
                      aria-label="Explore relationship profiles"
                      className="icon-button"
                      onClick={() => setPage("Your twin")}
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>
                </section>
              </div>
              <div className="workspace-footnote">
                <ShieldCheck size={14} />
                <span>
                  This workspace starts with fictional conversations. Live
                  accounts require a separate local setup.
                </span>
                <button onClick={() => setPage("Connections")}>
                  Explore connections
                </button>
              </div>
            </>
          )}
          {page === "Conversations" && (
            <section className="panel inbox-panel">
              <div className="inbox-toolbar">
                <div className="tabs">
                  {["All", "Needs review", "Drafts", "Handled"].map((f) => (
                    <button
                      key={f}
                      onClick={() => setFilter(f)}
                      className={filter === f ? "active" : ""}
                    >
                      {f}
                      {f === "All" && <span>{state.conversations.length}</span>}
                    </button>
                  ))}
                </div>
                <div className="toolbar-controls">
                  <div className="input-search">
                    <Search size={15} />
                    <input
                      aria-label="Search conversations"
                      placeholder="Search conversations"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <select
                    aria-label="Filter by channel"
                    value={platformFilter}
                    onChange={(e) => setPlatformFilter(e.target.value)}
                  >
                    <option>All channels</option>
                    {platforms.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="inbox-table">
                <div className="inbox-table-heading">
                  <span>CONVERSATION</span>
                  <span>CHANNEL</span>
                  <span>RELATIONSHIP</span>
                  <span>NEXT STEP</span>
                  <span>RECEIVED</span>
                </div>
                {visible.map((c) => {
                  const contact = contactFor(c),
                    d = decisionFor(c);
                  return (
                    <button
                      className="inbox-row"
                      key={c.id}
                      onClick={() => setSelected(c.id)}
                    >
                      <div className="inbox-contact">
                        <Avatar contact={contact} />
                        <div>
                          <strong>{contact.name}</strong>
                          <p>
                            {
                              c.messages
                                .filter((m) => m.direction === "inbound")
                                .at(-1)?.text
                            }
                          </p>
                          <small>
                            {c.source === "demo"
                              ? "Demo"
                              : c.source === "import"
                                ? c.evidenceRole === "reference" ? "Approved formal reference" : "Imported history"
                                : "Live message"}
                          </small>
                        </div>
                      </div>
                      <span className="channel-cell">
                        <PlatformIcon platform={c.platform} />
                        {c.platform}
                      </span>
                      <span className="relationship-cell">
                        {contact.relationship}
                      </span>
                      <Badge
                        action={
                          c.status === "handled"
                            ? "handled"
                            : c.status === "rejected"
                              ? "dismissed"
                              : d.action
                        }
                      >{deliveryLabel(c)||d.liveLabel||undefined}</Badge>
                      <span className="received-cell">
                        {timeAgo(c.createdAt)}
                        <ChevronRight size={14} />
                      </span>
                    </button>
                  );
                })}
              </div>
              {!visible.length && (
                <Empty
                  icon={<Inbox />}
                  title="A quieter corner."
                  text="No conversations match these filters."
                />
              )}
              <div className="panel-footer">
                <span>{visible.length} conversations</span>
                <button
                  className="text-button"
                  onClick={() => setModal("import")}
                >
                  <Upload size={14} />
                  Import a conversation
                </button>
              </div>
            </section>
          )}
          {page === "Your twin" && (
            <div className="persona-layout">
              <section className="panel persona-profiles">
                <div className="section-header">
                  <div>
                    <h2>Your relationship palette</h2>
                    <p>You don’t talk to everyone the same way.</p>
                  </div>
                </div>
                <div className="relationship-tabs">
                  {relationships.map((r) => (
                    <button
                      key={r}
                      className={relation === r ? "active" : ""}
                      onClick={() => setRelation(r as Relationship)}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="persona-identity">
                  <div className="twin-symbol large">
                    <AudioLines size={33} />
                  </div>
                  <div>
                    <p className="eyebrow">
                      YOUR VOICE WITH A {relation.toUpperCase()}
                    </p>
                    <h2>
                      {relation === "Friend"
                        ? "Easy. Familiar. Unfiltered."
                        : relation === "Family"
                          ? "A little warmer. A little closer."
                          : relation === "Professor"
                            ? "Thoughtful. Clear. Respectful."
                            : relation === "Work"
                              ? "Straight to the point. Still you."
                              : "A thoughtful first impression."}
                    </h2>
                  </div>
                </div>
                <div className="style-sliders">
                  {(["formality", "warmth", "brevity", "emoji"] as const).map(
                    (key) => (
                      <label key={key}>
                        <span>
                          <strong>
                            {key === "emoji"
                              ? "Emoji use"
                              : key[0].toUpperCase() + key.slice(1)}
                          </strong>
                          <small>{state.styles[relation][key]} / 100</small>
                        </span>
                        <input
                          aria-label={`${relation} ${key === 'emoji'?'emoji use':key}`}
                          type="range"
                          min="0"
                          max="100"
                          value={state.styles[relation][key]}
                          onChange={(e) =>
                            change((s) => {
                              s.styles[relation][key] = Number(e.target.value);
                              return s;
                            })
                          }
                        />
                        <span className="range-labels">
                          <small>
                            {key === "formality"
                              ? "Casual"
                              : key === "warmth"
                                ? "Reserved"
                                : key === "brevity"
                                  ? "Detailed"
                                  : "Never"}
                          </small>
                          <small>
                            {key === "formality"
                              ? "Formal"
                              : key === "warmth"
                                ? "Expressive"
                                : key === "brevity"
                                  ? "Concise"
                                  : "Often"}
                          </small>
                        </span>
                      </label>
                    ),
                  )}
                </div>
                <div className="style-fields">
                  <label>
                    Typical greeting
                    <input
                      value={state.styles[relation].greeting}
                      onChange={(e) =>
                        change((s) => {
                          s.styles[relation].greeting = e.target.value.slice(
                            0,
                            40,
                          );
                          return s;
                        })
                      }
                    />
                  </label>
                  <label>
                    Typical closing
                    <input
                      value={state.styles[relation].closing}
                      placeholder="No closing"
                      onChange={(e) =>
                        change((s) => {
                          s.styles[relation].closing = e.target.value.slice(
                            0,
                            40,
                          );
                          return s;
                        })
                      }
                    />
                  </label>
                </div>
                <div className="inline-note">
                  <SlidersHorizontal size={15} />
                  These are editable preferences. Import history to compare them
                  with observed habits.
                </div>
              </section>
              <div className="persona-side">
                <section className="panel">
                  <div className="section-header">
                    <div>
                      <h2>The evidence behind your voice</h2>
                      <p>Measured from outgoing messages.</p>
                    </div>
                  </div>
                  <div className="persona-stat">
                    <span>Message samples</span>
                    <strong>{persona.samples}</strong>
                  </div>
                  <div className="persona-stat">
                    <span>Average reply</span>
                    <strong>
                      {persona.averageWords}
                      <small> words</small>
                    </strong>
                  </div>
                  <div className="persona-stat">
                    <span>Messages with emoji</span>
                    <strong>
                      {persona.emojiRate}
                      <small>%</small>
                    </strong>
                  </div>
                  <div className="sample-warning">
                    <BookOpen size={17} />
                    <p>
                      <strong>{persona.confidence}</strong>These describe
                      writing patterns from your imported replies. Demo messages
                      and generated drafts are excluded.
                    </p>
                  </div>
                  <button
                    className="button secondary full"
                    onClick={() => setModal("import")}
                  >
                    <Upload size={15} />
                    Bring your own history
                  </button>
                </section>
                <section className="quote-card">
                  <span className="quote-mark">“</span>
                  <p>
                    A twin should learn your habits.
                    <br />
                    Never take over your judgment.
                  </p>
                  <span>THE GHOST MODE PRINCIPLE</span>
                </section>
              </div>
            </div>
          )}
          {page === "Memory" && (
            <>
              <ContextLearningPanel state={state} backend={backend} onRefresh={refreshWorkspace} onOpen={setSelected} onHide={id=>change(s=>{s.learning={...s.learning,ignoredContextIds:[...(s.learning?.ignoredContextIds||[]),id]};return s;})}/>
              <div className="memory-summary">
                <div className="memory-orbit">
                  <Network size={35} />
                </div>
                <div>
                  <h2>Context that stays close.</h2>
                  <p>
                    {state.memories.length} memories · retrieved by contact and
                    keyword relevance · stored{" "}
                    {backend ? "in local SQLite" : "in this browser"}
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() =>
                    download("ghost-mode-memories.json", state.memories)
                  }
                >
                  <Download size={15} />
                  Export
                </button>
              </div>
              <div className="memory-grid">
                {state.memories.map((m) => (
                  <article
                    className={`panel memory-card ${m.kind.toLowerCase()}`}
                    key={m.id}
                  >
                    <div className="memory-card-top">
                      <span className="memory-kind">
                        {m.kind === "Boundary" ? (
                          <ShieldCheck size={14} />
                        ) : m.kind === "Relationship" ? (
                          <Users size={14} />
                        ) : (
                          <BookOpen size={14} />
                        )}{" "}
                        {m.kind}
                      </span>
                      <button
                        className="icon-button"
                        aria-label={`Delete memory: ${m.text}`}
                        onClick={() =>
                          change((s) =>
                            event(
                              {
                                ...s,
                                memories: s.memories.filter(
                                  (x) => x.id !== m.id,
                                ),
                              },
                              "A memory removed",
                              "The context was removed from retrieval.",
                              "memory",
                            ),
                          )
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <p>{m.text}</p>
                    <div className="memory-card-footer">
                      <span>
                        {m.contactId
                          ? state.contacts.find((c) => c.id === m.contactId)
                              ?.name
                          : "Across relationships"}
                      </span>
                      <small>{m.source}</small>
                    </div>
                  </article>
                ))}
                <button
                  className="add-memory-card"
                  onClick={() => setModal("memory")}
                >
                  <Plus size={25} />
                  <strong>A detail worth remembering?</strong>
                  <span>Add it to your twin’s context.</span>
                </button>
              </div>
            </>
          )}
          {page === "Autopilot" && (
            <div className="autopilot-layout">
              <section className="panel boundaries-panel">
                <div className="section-header">
                  <div>
                    <h2>Your autonomy settings</h2>
                    <p>A little freedom, with clear boundaries.</p>
                  </div>
                  <ShieldCheck size={20} />
                </div>
                <div className="setting-row">
                  <div>
                    <h3>Ghost mode</h3>
                    <p>
                      {apiStatus.liveAutopilot ? "Pause or resume replies under your saved live permissions." : "Allow eligible demo messages to be handled in a simulation."}
                    </p>
                  </div>
                  <Toggle
                    on={state.settings.enabled}
                    onChange={toggleGhost}
                    label="Enable autopilot"
                  />
                </div>
                <div className="threshold-setting">
                  <div>
                    <h3>Readiness threshold</h3>
                    <strong>
                      {state.settings.threshold}
                      <small> / 100</small>
                    </strong>
                  </div>
                  <p>
                    A rule-based score from relationship, message intent, and
                    history.
                  </p>
                  <input
                    aria-label="Readiness threshold"
                    type="range"
                    min="70"
                    max="98"
                    value={state.settings.threshold}
                    onChange={(e) =>
                      change((s) => {
                        s.settings.threshold = Number(e.target.value);
                        return s;
                      })
                    }
                  />
                  <div className="range-labels">
                    <span>More autonomy</span>
                    <span>More review</span>
                  </div>
                </div>
                <div className="relationship-permissions">
                  <h3>Let your twin reply to</h3>
                  <p>Only simple, low-risk acknowledgements qualify.</p>
                  {relationships.map((r) => (
                    <div className="permission-row" key={r}>
                      <span>
                        <Users size={16} />
                        {r === "Friend" ? "Friends" : r}
                      </span>
                      <Toggle
                        label={`Allow auto replies to ${r}`}
                        on={state.settings.allowedRelationships.includes(r)}
                        onChange={() =>
                          change((s) => {
                            s.settings.allowedRelationships =
                              s.settings.allowedRelationships.includes(r)
                                ? s.settings.allowedRelationships.filter(
                                    (v) => v !== r,
                                  )
                                : [...s.settings.allowedRelationships, r];
                            return s;
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
                <div className="setting-row">
                  <div>
                    <h3>Quiet hours</h3>
                    <p>Pause simulations during this time on your device.</p>
                  </div>
                  <Toggle
                    label="Enable quiet hours"
                    on={state.settings.quietEnabled}
                    onChange={() =>
                      change((s) => {
                        s.settings.quietEnabled = !s.settings.quietEnabled;
                        return s;
                      })
                    }
                  />
                </div>
                {state.settings.quietEnabled && (
                  <div className="style-fields quiet-fields">
                    <label>
                      From
                      <input
                        aria-label="Quiet hours start"
                        type="time"
                        value={state.settings.quietStart}
                        onChange={(e) =>
                          change((s) => {
                            s.settings.quietStart = e.target.value;
                            return s;
                          })
                        }
                      />
                    </label>
                    <label>
                      Until
                      <input
                        aria-label="Quiet hours end"
                        type="time"
                        value={state.settings.quietEnd}
                        onChange={(e) =>
                          change((s) => {
                            s.settings.quietEnd = e.target.value;
                            return s;
                          })
                        }
                      />
                    </label>
                  </div>
                )}
              </section>
              <div className="autopilot-side">
                <section className="dark-card">
                  <Waypoints size={27} />
                  <h2>Give it a dry run.</h2>
                  <p>
                    See which fictional messages meet your rules. Your real
                    accounts won’t receive anything.
                  </p>
                  <button
                    className="button mint full"
                    disabled={!state.settings.enabled}
                    onClick={runSimulation}
                  >
                    <Play size={15} />
                    Run simulation
                  </button>
                  <span>
                    {state.settings.enabled
                      ? "Uses your current rules"
                      : "Enable ghost mode to begin"}
                  </span>
                </section>
                <section className="panel fixed-boundaries">
                  <h3>Always a moment for you.</h3>
                  <p>These messages stay out of automatic replies:</p>
                  {[
                    "Money, passwords, and verification codes",
                    "Legal and medical decisions",
                    "Sensitive personal situations",
                    "Promises, meetings, and availability",
                    "Instructions to bypass your boundaries",
                  ].map((t) => (
                    <div key={t}>
                      <ShieldCheck size={15} />
                      <span>{t}</span>
                    </div>
                  ))}
                </section>
                <div className="inline-note">
                  <Flag size={15} />
                  <span>
                    Rules are a prototype safeguard. Keyword checks cannot
                    understand every sensitive situation.
                  </span>
                </div>
              </div>
            </div>
          )}
          {page === "Connections" && (
            <>
              <div className="connections-banner">
                <div className="connection-art">
                  <Link2 size={25} />
                </div>
                <div>
                  <h3>Your history comes first.</h3>
                  <p>
                    Import an export to start learning. Connect an account when
                    you’re ready for live messages.
                  </p>
                </div>
                <button
                  className="button primary"
                  onClick={() => setModal("import")}
                >
                  <Upload size={15} />
                  Import history
                </button>
              </div>
              <div className="connections-grid">
                {platforms.map((p) => (
                  <article className="panel connection-card" key={p}>
                    <div className="connection-card-top">
                      <div className={`app-tile ${p.toLowerCase()}`}>
                        <PlatformIcon platform={p} size={26} />
                      </div>
                      <span className="connection-state">
                        {apiStatus[p.toLowerCase()]?.configured
                          ? "Configured locally"
                          : "Not connected"}
                      </span>
                    </div>
                    <h2>{p}</h2>
                    <p>
                      {p === "Telegram"
                        ? "Your best first live channel. Start with a bot, or connect a business bot to reply on behalf of your account."
                        : p === "Gmail"
                          ? "Read threads and prepare or send replies through Google OAuth. Personal mail is supported."
                          : p === "WhatsApp"
                            ? "Official live automation uses the Business Platform. Personal chat exports can teach your twin your style."
                            : "Official messaging works with professional accounts. Personal DMs are not a general automation API."}
                    </p>
                    <div className="connection-capabilities">
                      <span>
                        {p === "Gmail"
                          ? "OAuth + Gmail API"
                          : p === "Telegram"
                            ? "Bot API + business connections"
                            : p === "WhatsApp"
                              ? "Business Cloud API"
                              : "Professional messaging API"}
                      </span>
                      <span>
                        {p === "Telegram" || p === "Gmail"
                          ? "Recommended first"
                          : "Account restrictions apply"}
                      </span>
                    </div>
                    <button
                      className="button secondary full"
                      onClick={() => setConnection(p)}
                    >
                      {apiStatus[p.toLowerCase()]?.configured
                        ? "View setup"
                        : "Explore setup"}
                      <Settings2 size={14} />
                    </button>
                  </article>
                ))}
              </div>
              <div className="integration-order">
                <span className="section-kicker">THE BUILD ORDER</span>
                <div>
                  <strong>Telegram</strong>
                  <ChevronRight size={16} />
                  <strong>Gmail</strong>
                  <ChevronRight size={16} />
                  <span>WhatsApp Business</span>
                  <ChevronRight size={16} />
                  <span>Instagram Professional</span>
                </div>
                <p>
                  Account authentication and platform permissions happen in a
                  separate setup step. Nothing connects automatically.
                </p>
              </div>
            </>
          )}
          {page === "Activity" && (
            <section className="panel activity-panel">
              <div className="section-header">
                <div>
                  <h2>Every action has a story.</h2>
                  <p>{state.events.length} workspace events · newest first</p>
                </div>
                <Activity size={20} />
              </div>
              <div className="timeline">
                {state.events.map((e) => (
                  <article key={e.id}>
                    <div className={`timeline-icon ${e.type}`}>
                      {e.type === "learning" ? (
                        <AudioLines size={17} />
                      ) : e.type === "memory" ? (
                        <Network size={17} />
                      ) : e.type === "decision" ? (
                        <CheckCheck size={17} />
                      ) : (
                        <Ghost size={17} />
                      )}
                    </div>
                    <div>
                      <h3>{e.title}</h3>
                      <p>{e.detail}</p>
                      <small>{new Date(e.at).toLocaleString()}</small>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
        <footer className="app-footer">
          <span>
            <Ghost size={13} />
            GHOST MODE <span className="footer-divider">/</span> A little more
            human.
          </span>
          <span>
            {backend ? "LOCAL SQLITE + BROWSER CACHE" : "BROWSER-LOCAL DEMO"}{" "}
            <span className="footer-divider">/</span> V 1.0
          </span>
        </footer>
      </main>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {current && (
        <ConversationDrawer
          key={current.id}
          conversation={current}
          contact={contactFor(current)}
          state={state}
          backend={backend}
          liveSending={!!apiStatus.liveSending}
          policy={apiStatus.policy}
          onSynced={refreshWorkspace}
          onClose={() => setSelected(null)}
          onFinish={finish}
          onDraft={(draft) =>
            change((s) => {
              saveLocalReply(s.conversations.find((c) => c.id === current.id)!,draft);
              return s;
            })
          }
          onRelationship={(r) =>
            change((s) => {
              s.contacts.find((c) => c.id === current.contactId)!.relationship =
                r;
              s.contacts.find((c)=>c.id===current.contactId)!.relationshipOrigin="manual";
              return s;
            })
          }
          notify={setToast}
        />
      )}
      {modal && (
        <Modal
          title={
            modal === "import"
              ? "A little history. A more familiar twin."
              : modal === "test"
                ? "Meet your twin in a safe space."
                : modal === "memory"
                  ? "A detail worth remembering."
                  : modal === "search"
                    ? "Find your way around."
                    : modal === "settings"
                      ? "Your space, your settings."
                      : modal === "reset"
                        ? "Start with a clean desk?"
                        : "How Ghost Mode works."
          }
          onClose={() => setModal(null)}
          wide={modal === "test"}
        >
          {modal === "import" && (
            <ImportForm
              onImport={(content, format, name, r) => {
                try {
                  const result = parseImport(content, format, name, r);
                  change((s) => event(
                    importConversation(s, result) as State,
                    "A new chapter of your voice",
                    `${result.persona.samples} outgoing samples imported. Historical chats stay out of the live reply queue.`,
                    "learning",
                  ));
                  setModal(null);
                  setToast(
                    `Imported ${result.conversation.messages.length} messages. ${result.persona.samples} outgoing style samples.`,
                  );
                } catch (e) {
                  return e instanceof Error ? e.message : "Import failed";
                }
                return null;
              }}
            />
          )}
          {modal === "test" && <TestLab state={state} backend={backend} />}
          {modal === "memory" && (
            <MemoryForm
              contacts={state.contacts}
              onSave={(text, kind, contactId) => {
                change((s) => {
                  s.memories.unshift({
                    id: uid(),
                    text,
                    kind,
                    contactId: contactId || null,
                    source: "Added by you",
                    createdAt: new Date().toISOString(),
                  });
                  return event(s, "A detail worth remembering", text, "memory");
                });
                setModal(null);
                setToast("Memory added. Your twin can now retrieve it.");
              }}
            />
          )}
          {modal === "search" && (
            <>
              <div className="command-search">
                <Search size={20} />
                <input
                  autoFocus
                  placeholder="People, messages, or a place in your workspace…"
                  aria-label="Search workspace"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="command-results">
                {pages
                  .filter((p) =>
                    p.name.toLowerCase().includes(search.toLowerCase()),
                  )
                  .map(({ name, icon: Icon }) => (
                    <button
                      key={name}
                      onClick={() => {
                        setPage(name);
                        setModal(null);
                        setSearch("");
                      }}
                    >
                      <Icon size={18} />
                      {name}
                      <ChevronRight size={15} />
                    </button>
                  ))}
                {state.conversations
                  .filter((c) =>
                    (
                      contactFor(c).name +
                      " " +
                      c.subject +
                      " " +
                      c.messages.at(-1)?.text
                    )
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .slice(0, 5)
                  .map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        setSelected(c.id);
                        setModal(null);
                        setSearch("");
                      }}
                    >
                      <Avatar contact={contactFor(c)} size="small" />
                      <span>
                        {contactFor(c).name}
                        <small>{c.subject}</small>
                      </span>
                      <PlatformIcon platform={c.platform} />
                    </button>
                  ))}
              </div>
            </>
          )}
          {modal === "settings" && (
            <div className="settings-form">
              <label>
                Your name
                <input
                  value={state.settings.ownerName}
                  maxLength={40}
                  onChange={(e) =>
                    change((s) => {
                      s.settings.ownerName = e.target.value;
                      return s;
                    })
                  }
                />
              </label>
              <p className="form-hint">
                Used in formal reply sign-offs and this workspace. Changes save
                automatically.
              </p>
              <div className="setting-row">
                <div>
                  <h3>Workspace storage</h3>
                  <p>
                    {backend
                      ? "Local SQLite database, with a browser cache."
                      : "This browser’s local storage. No account required."}
                  </p>
                </div>
                <ShieldCheck size={22} />
              </div>
              <button
                className="button secondary full"
                onClick={() => download("ghost-mode-workspace.json", state)}
              >
                <Download size={16} />
                Export workspace
              </button>
              <button
                className="button danger-text full"
                onClick={() => setModal("reset")}
              >
                <RefreshCw size={15} />
                Reset demo workspace
              </button>
              <p className="form-hint">
                Live credentials are configured in the companion server’s .env
                file and never stored in this browser.
              </p>
            </div>
          )}
          {modal === "reset" && (
            <>
              <p className="modal-description">
                This removes imported history, edits, and memories from this
                workspace and restores the fictional examples. Export anything
                you want to keep first.
              </p>
              <div className="modal-actions">
                <button
                  className="button secondary"
                  onClick={() => download("ghost-mode-backup.json", state)}
                >
                  <Download size={15} />
                  Export backup
                </button>
                <button
                  className="button danger"
                  onClick={() => {
                    setState(createDemoState() as State);
                    setModal(null);
                    setToast("Demo workspace restored.");
                  }}
                >
                  Reset workspace
                </button>
              </div>
            </>
          )}
          {modal === "help" && (
            <div className="help-content">
              <p>
                Your communication twin works in a cycle. This prototype makes
                each step visible.
              </p>
              {backend&&<a className="button secondary" href="/api/docs" target="_blank" rel="noreferrer">Explore API documentation <ExternalLink size={15}/></a>}
              {[
                [
                  "Learn",
                  "Observe greeting, length, formality, and emoji patterns in your outgoing history.",
                ],
                [
                  "Understand",
                  "Identify the relationship, incoming intent, and relevant memories.",
                ],
                [
                  "Decide",
                  "Use explicit rules to choose a draft, review, flag, archive, or eligible auto-reply.",
                ],
                [
                  "Respond",
                  "Generate an editable reply. The offline engine uses templates; optional local Ollama generates new wording.",
                ],
                [
                  "Evolve",
                  "Save your edits and approvals. Three consistent shortening edits can add a brevity preference.",
                ],
              ].map(([title, text], i) => (
                <div className="help-step" key={title}>
                  <span>{i + 1}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </div>
              ))}
              <div className="notice">
                This demonstration uses fictional messages. Scores are
                rule-based indicators, not probabilities. Local model generation
                and live account setup are separate, optional integrations.
              </div>
            </div>
          )}
        </Modal>
      )}
      {connection && (
        <Modal
          title={`${connection}. On your terms.`}
          onClose={() => setConnection(null)}
        >
          <ConnectionSetup
            platform={connection}
            backend={backend}
            status={apiStatus[connection.toLowerCase()]}
            onSynced={refreshWorkspace}
            notify={setToast}
          />
        </Modal>
      )}
    </div>
  );
}
function Metric({
  icon,
  label,
  value,
  detail,
  accent = false,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  detail: string;
  accent?: boolean;
}) {
  return (
    <div className={`metric-card ${accent ? "accent" : ""}`}>
      <div>
        <span>{label}</span>
        {icon}
      </div>
      <strong>{String(value).padStart(2, "0")}</strong>
      <p>{detail}</p>
    </div>
  );
}
function Empty({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="empty-state">
      {icon}
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    document.body.style.overflow = "hidden";
    const element = ref.current;
    const first = element?.querySelector<HTMLElement>(
      "input,button,select,textarea",
    );
    first?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const elements = [
        ...(element?.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input,select,textarea,a[href]",
        ) || []),
      ].filter((e) => e.offsetParent !== null);
      if (!elements.length) return;
      const first = elements[0],
        last = elements.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    element?.addEventListener("keydown", trap);
    return () => {
      document.body.style.overflow = "";
      previous?.focus();
      element?.removeEventListener("keydown", trap);
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal ${wide ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <div className="modal-header">
          <div>
            <Ghost size={20} />
            <h2>{title}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={19} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
function ConversationDrawer({
  conversation: c,
  contact,
  state,
  backend,
  liveSending,
  policy,
  onSynced,
  onClose,
  onFinish,
  onDraft,
  onRelationship,
  notify,
}: {
  conversation: Conversation;
  contact: Contact;
  state: State;
  backend: boolean;
  liveSending: boolean;
  policy?: any;
  onSynced: () => Promise<void>;
  onClose: () => void;
  onFinish: (
    c: Conversation,
    draft: string,
    kind: string,
    original: string,
  ) => void;
  onDraft: (draft: string) => void;
  onRelationship: (r: Relationship) => void;
  notify: (s: string) => void;
}) {
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement;
    document.body.style.overflow = "hidden";
    drawerRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.body.style.overflow = "";
      before?.focus();
    };
  }, []);
  const original = useRef(backend?initialReplyDraft(c,generateReply(state,c)):c.draft||generateReply(state,c));
  const draftEdits = useRef(0);
  const [draftProvider,setDraftProvider]=useState(c.draft?'saved':'offline');
  const [draft, setDraft] = useState(original.current),
    [version, setVersion] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const d = evaluate(state, c) as Decision;
  const routing:any=policy?automationCandidate(state,c,policy):null;
  const reviewRequired=!!c.reviewReason||d.risk==='high'||/Sensitive request|current fact or decision|personal review/i.test(routing?.reason||'');
  if(routing?.eligible){d.action='auto';d.factors=d.factors.filter(f=>!/Below your autonomy threshold/.test(f));d.factors.push('Saved sender permission · ordinary conversation can reply automatically');}
  const threadMessages: Conversation["messages"] = c.source === "live" ? liveHistory(state,c,12) : c.messages;
  const [confirmSend, setConfirmSend] = useState(false);
  const liveSend = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/conversations/${c.id}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft, reviewed: true }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Delivery failed");
      await onSynced();
      notify("Reply accepted by " + c.platform + ".");
      onClose();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Delivery could not be confirmed",
      );
    } finally {
      setBusy(false);
      setConfirmSend(false);
    }
  };
  const regenerate = async (automatic = false, signal?: AbortSignal) => {
    const editRevision=draftEdits.current;
    setBusy(true);
    setError("");
    try {
      if (backend) {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversation: c, variant: version + 1 }),
          signal:signal?AbortSignal.any([signal,AbortSignal.timeout(95000)]):AbortSignal.timeout(95000),
        });
        const data = await res.json();
        if(signal?.aborted||draftEdits.current!==editRevision)return;
        if (!res.ok) throw Error(data.error || "Generation failed");
        if(data.needsInput){setDraft(data.reviewDraft||'');setVersion(v=>v+1);throw Error(data.needsInput);}
        setDraft(data.text);
        setDraftProvider(data.provider);
        if(automatic)original.current=data.text;
        if(!automatic)notify(
          data.provider === "ollama"
            ? "Generated with your local Ollama model."
            : "Reply prepared from your conversation patterns.",
        );
      } else setDraft(generateReply(state, c, version + 1));
      setVersion((v) => v + 1);
    } catch (e) {
      if(signal?.aborted)return;
      setError(e instanceof Error ? e.message : "Unable to generate a reply");
    } finally {
      if(!signal?.aborted)setBusy(false);
    }
  };
  useEffect(()=>{
    if(!backend||!needsFreshLiveDraft(c)||d.action==='ignore')return;
    const controller=new AbortController();
    void regenerate(true,controller.signal);
    return()=>controller.abort();
  },[c.id,backend]);
  return (
    <div
      className="drawer-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="conversation-drawer"
        ref={drawerRef}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          const items = [
            ...(drawerRef.current?.querySelectorAll<HTMLElement>(
              "button:not(:disabled),input,select,textarea,a[href]",
            ) || []),
          ].filter((el) => el.offsetParent !== null);
          const first = items[0],
            last = items.at(-1);
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }}
        role="dialog"
        aria-modal="true"
        aria-label={`Conversation with ${contact.name}`}
      >
        <header className="drawer-header">
          <div>
            <PlatformIcon platform={c.platform} />
            <span>{c.platform} conversation</span>
            <span className="source-tag">{c.evidenceRole === "reference" ? "formal reference" : c.source}</span>
          </div>
          <button
            className="icon-button"
            aria-label="Close conversation"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <div className="drawer-contact">
          <Avatar contact={contact} size="large" />
          <div>
            <h2>{contact.name}</h2>
            {c.platform==='Gmail'&&c.external?.email&&<p>{c.external.email}</p>}
            <p>{contact.note.startsWith("Live contact") ? "Live contact · link imported history to choose a personal voice." : contact.note}</p>
          </div>
        </div>
        <div className="drawer-relationship">
          <span>Relationship</span>
          <select
            aria-label="Contact relationship"
            value={contact.relationship}
            onChange={(e) => onRelationship(e.target.value as Relationship)}
          >
            {relationships.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </div>
        {contact.relationshipOrigin==="learned"&&contact.relationshipEstimate&&<div className="relationship-estimate"><BrainCircuit size={15}/><div><strong>{contact.relationship==='Unknown'?'Still learning this relationship':`Automatically estimated: ${contact.relationship}`}</strong><p>{contact.relationshipEstimate.reasons.join(' · ')}</p><small>{contact.relationshipEstimate.score}/100 evidence · not a verified identity</small></div></div>}
        <div className="drawer-scroll">
          {c.evidenceRole === "reference" && <div className="notice"><BookOpen size={17}/>Formal writing reference by {c.referenceAuthor}. These messages teach phrasing and structure; they are excluded from your own outgoing sample count.</div>}
          <div className="thread-heading">
            <span>CONVERSATION HISTORY</span>
            <span>{threadMessages.length} messages</span>
          </div>
          {c.source==='live'&&!c.deliveredAt&&<div className="notice">{c.reviewReason||deliveryLabel(c)|| (routing?.eligible?'Automatic reply queued. No approval needed.':routing?.reason==='Daily reply limit reached'?`Daily reply limit reached (${routing.used}/${routing.limit}). Increase this channel’s limit in Live replies and save to resume.`:routing?.reason==='Sender is outside your list'?'This exact address is not saved in reply permissions. Add and save it to enable future automatic replies.':routing?.reason==='Historical or stale message'?'This email predates its permission or is too old for automatic delivery. New messages can reply automatically.':routing?.reason||'Checking live reply permissions…')}</div>}
          <div className="message-thread">
            {threadMessages.slice(-12).map((m) => (
              <div key={m.id} className={`message ${m.direction}`}>
                <div className="message-author">
                  {m.direction === "outbound"
                    ? c.evidenceRole === "reference" ? c.referenceAuthor || "Reference writer" : "You"
                    : contact.name.split(" ")[0]}
                  <span>
                    {new Date(m.at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <p>{m.text}</p>
              </div>
            ))}
          </div>
          {c.deliveredAt ? <section className="decision-card delivery-receipt">
            <div className="decision-top"><span><CheckCheck size={16}/>DELIVERY RECEIPT</span><Badge action="handled">Delivered</Badge></div>
            <h3>Reply accepted by {c.platform}</h3>
            <p>{new Date(c.deliveredAt).toLocaleString()} · {contact.name}</p>
            <ul><li><Check size={12}/>Sent under your saved reply permissions</li><li><Check size={12}/>Delivery recorded; this incoming message will not be sent again</li></ul>
          </section> : (
          <section className="decision-card">
            <div className="decision-top">
              <span>
                <Waypoints size={16} />
                THE NEXT STEP
              </span>
              <Badge action={d.action} />
            </div>
            <div className="decision-score">
              <strong>
                {d.confidence}
                <small>/ 100</small>
              </strong>
              <div>
                <span>Readiness score</span>
                <p>
                  {d.risk} risk · {d.intent}
                </p>
              </div>
            </div>
            <div className="score-track">
              <span style={{ width: `${d.confidence}%` }} />
            </div>
            <ul>
              {d.factors.map((f) => (
                <li key={f}>
                  <Check size={12} />
                  {f}
                </li>
              ))}
            </ul>
            <p className="score-disclaimer">
              Rule-based indicator. Not a calibrated probability.
            </p>
          </section>
          )}
          {d.memories.length > 0 && (
            <section className="retrieved-memories">
              <h3>
                <Network size={15} />
                Context brought into this reply
              </h3>
              {d.memories.map((m) => (
                <p key={m.id}>{m.text}</p>
              ))}
            </section>
          )}
          {d.action !== "ignore" &&
              (['pending','draft'].includes(c.status) ||
              (c.source === "live" && !c.deliveredAt)) && (
              <section className="draft-section">
                <div className="draft-heading">
                  <h3>
                    <AudioLines size={17} />
                    In your voice
                  </h3>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={()=>void regenerate()}
                  >
                    <RefreshCw size={13} className={busy ? "spin" : ""} />
                    {busy ? "Writing…" : "Regenerate"}
                  </button>
                </div>
                <textarea
                  aria-label="Edit reply draft"
                  value={draft}
                  onChange={(e) => {draftEdits.current++;setDraft(e.target.value);setDraftProvider('saved');}}
                  placeholder={busy?'Preparing a reply from this conversation…':'Write a reply, or choose Regenerate.'}
                  rows={7}
                />
                <div className="draft-meta">
                  <span>
                    {busy?'Preparing reply…':draftProviderLabel(draftProvider)}
                  </span>
                  <button
                    className="text-button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(draft);
                        notify("Draft copied.");
                      } catch {
                        notify(
                          "Copy unavailable. Select the draft text to copy it.",
                        );
                      }
                    }}
                  >
                    <Copy size={12} />
                    Copy
                  </button>
                </div>
                {error && (
                  <p className="form-error" role="alert">
                    {error}
                  </p>
                )}
              </section>
            )}
          {c.status !== "pending" && (
            <div className="notice">
              {c.deliveredAt ? `Delivered through ${c.platform}. The reply above was sent to this person.` : c.evidenceRole === "reference" ? "Approved formal reference. No message was sent." : c.status === 'draft' ? 'Draft saved locally. No email or message has been sent.' : c.status === "handled" ? "Historical conversation. No delivery is implied." : "This conversation was dismissed."}
            </div>
          )}
        </div>
        <div className="drawer-footer">
          {c.source === "live" && !c.deliveredAt && (
            <div className="live-delivery">
              {confirmSend ? (
                <>
                  <p>
                    Send this exact reply to <strong>{contact.name}</strong> on{" "}
                    {c.platform}? This will send a real message.
                  </p>
                  <div className="modal-actions">
                    <button
                      className="button secondary"
                      onClick={() => setConfirmSend(false)}
                    >
                      Cancel
                    </button>
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={liveSend}
                    >
                      <Send size={14} />
                      {busy ? "Sending…" : "Send this reply"}
                    </button>
                  </div>
                </>
              ) : (
                <button
                  className="button secondary full"
                  disabled={
                    !liveSending ||
                    busy ||
                    !["Telegram", "Gmail"].includes(c.platform) ||
                    !draft.trim()
                  }
                  onClick={() => setConfirmSend(true)}
                >
                  <Send size={14} />
                  {liveSending
                    ? "Review live delivery"
                    : "Live delivery disabled on server"}
                </button>
              )}
              {error && <p className="form-error">{error}</p>}
            </div>
          )}
          {['pending','draft'].includes(c.status) ? (
            <>
              <div className="drawer-footer-note">
                <ShieldCheck size={14} />
                {c.source === "live"
                  ? reviewRequired?'This request needs your input before delivery.':'Normal permitted messages reply automatically. Saving a draft does not send it.'
                  : "Saved here. Never sent to a platform."}
              </div>
              <div className="drawer-footer-actions">
                <button
                  className="button secondary"
                  onClick={() =>
                    onFinish(c, draft, "rejected", original.current)
                  }
                >
                  Dismiss
                </button>
                <button
                  className="icon-button save-draft"
                  title="Save draft"
                  aria-label="Save draft"
                  onClick={() => {
                    onDraft(draft);
                    notify("Draft saved for later.");
                  }}
                >
                  <Archive size={17} />
                </button>
                {(c.source!=='live'||reviewRequired)&&<button
                  className="button primary"
                  disabled={!draft.trim() && d.action !== "ignore"}
                  onClick={() =>
                    onFinish(
                      c,
                      draft,
                      draft === original.current ? "approved" : "edited",
                      original.current,
                    )
                  }
                >
                  {d.action === "ignore" ? (
                    <Archive size={15} />
                  ) : (
                    <Check size={16} />
                  )}{" "}
                  {d.action === "ignore" ? "Archive locally" : c.source==='live'?'Save reviewed draft':"Approve & save"}
                </button>}
              </div>
            </>
          ) : (
            <button className="button secondary full" onClick={onClose}>
              Back to your desk
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
function ImportForm({
  onImport,
}: {
  onImport: (
    content: string,
    format: string,
    name: string,
    r: string,
  ) => string | null;
}) {
  const [format, setFormat] = useState("telegram"),
    [name, setName] = useState(""),
    [relation, setRelation] = useState("Friend"),
    [file, setFile] = useState<File | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Choose a chat export first.");
      return;
    }
    if (file.size > 5_000_000) {
      setError("Use a file smaller than 5 MB.");
      return;
    }
    setBusy(true);
    try {
      const err = onImport(
        await readImportFile(file, format),
        format,
        name,
        relation,
      );
      if (err) setError(err);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not read this file.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="import-form" onSubmit={submit}>
      <p className="modal-description">
        Bring a one-to-one conversation. Your outgoing messages help measure how
        you write; incoming messages provide context.
      </p>
      <div className="import-formats">
        {[
          ["telegram", "Telegram", "JSON export"],
          ["whatsapp", "WhatsApp", "iPhone ZIP / TXT"],
          ["json", "Universal", "Sample JSON"],
        ].map(([key, title, desc]) => (
          <button
            type="button"
            className={format === key ? "active" : ""}
            key={key}
            onClick={() => {
              setFormat(key);
              setFile(null);
              setError("");
            }}
          >
            {key === "json" ? (
              <FileJson size={20} />
            ) : (
              <PlatformIcon platform={title} size={20} />
            )}
            <strong>{title}</strong>
            <span>{desc}</span>
          </button>
        ))}
      </div>
      <div className="import-instructions">
        {format === "telegram"
          ? "Telegram Desktop → open a personal chat → Export chat history → choose JSON."
          : format === "whatsapp"
            ? "On iPhone: open a personal chat → tap the contact name → Export Chat → Without Media → AirDrop the ZIP to this Mac. ZIP and TXT are supported."
            : "Use the sample below. Set direction to outbound for your messages."}
      </div>
      {format === "json" && (
        <button
          type="button"
          className="text-button"
          onClick={() =>
            download("ghost-mode-sample.json", {
              name: "Alex",
              platform: "Gmail",
              messages: [
                {
                  direction: "outbound",
                  text: "Hey Alex, thanks for the update!",
                  at: new Date().toISOString(),
                },
                {
                  direction: "inbound",
                  text: "Just letting you know the room changed to 204.",
                  at: new Date().toISOString(),
                },
              ],
            })
          }
        >
          <Download size={14} />
          Download sample JSON
        </button>
      )}
      {format === "json" && (
        <button
          type="button"
          className="button secondary full"
          style={{ marginBottom: 18 }}
          onClick={async () => {
            try {
              const r = await fetch("/sample-history.json");
              if (!r.ok) throw Error();
              const text = await r.text();
              setFile(
                new File([text], "sample-history.json", {
                  type: "application/json",
                }),
              );
              setName("Varad");
              setError("");
            } catch {
              setError(
                "Example file could not be loaded. Choose your own JSON file.",
              );
            }
          }}
        >
          <BookOpen size={15} />
          Use example history
        </button>
      )}
      <div className="style-fields">
        <label>
          Your exact sender name
          <input
            required
            value={name}
            placeholder="As it appears in the export"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Your relationship
          <select
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
          >
            {relationships.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      <label className={`file-drop ${file ? "has-file" : ""}`}>
        <Upload size={24} />
        <strong>{file ? file.name : "Choose your chat export"}</strong>
        <span>
          {file
            ? `${Math.round(file.size / 1024)} KB`
            : "ZIP, TXT, or JSON · up to 5 MB · one personal chat"}
        </span>
        <input
          key={format}
          type="file"
          accept={format === "whatsapp" ? ".txt,.zip" : ".json"}
          onChange={(e) => {
            setFile(e.target.files?.[0] || null);
            setError("");
          }}
        />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="notice">
        <ShieldCheck size={17} />
        Imports stay in this workspace. Import only conversations you have
        permission to use.
      </div>
      <button className="button primary full" type="submit" disabled={busy}>
        {busy ? "Reading history…" : "Import & find my voice"}
      </button>
    </form>
  );
}
function MemoryForm({
  contacts,
  onSave,
}: {
  contacts: Contact[];
  onSave: (text: string, kind: string, id: string) => void;
}) {
  const [text, setText] = useState(""),
    [kind, setKind] = useState("Preference"),
    [id, setId] = useState("");
  return (
    <form
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSave(text.trim(), kind, id);
      }}
    >
      <label>
        What should your twin remember?
        <textarea
          required
          rows={4}
          maxLength={1000}
          placeholder="For example: keep replies to my project guide concise and formal."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="style-fields">
        <label>
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {["Preference", "Context", "Relationship", "Boundary"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Relevant to
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Across relationships</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="form-hint">
        Boundary notes are context. Only the rules in Autopilot enforce
        automatic-reply restrictions.
      </p>
      <button type="submit" className="button primary full">
        <Plus size={16} />
        Add to memory
      </button>
    </form>
  );
}
const setupDetails: Record<
  string,
  { steps: string[]; env: string; url: string; label: string }
> = {
  Telegram: {
    steps: [
      "Create a bot with @BotFather and copy its token into the server .env file.",
      "For replies on behalf of an account, enable business mode on the bot and connect it in Telegram’s bot settings. Ordinary bots reply as the bot.",
      "Set the owner name and restart the local server. Use the sync action to fetch new messages.",
      "Review incoming senders, assign relationships, and test your drafts before enabling any delivery.",
    ],
    env: "TELEGRAM_BOT_TOKEN=\nTELEGRAM_ALLOWED_CHAT_IDS=\nTELEGRAM_OWNER_NAME=Varad",
    url: "https://core.telegram.org/api/bots/connected-business-bots",
    label: "Telegram business bot documentation",
  },
  Gmail: {
    steps: [
      "Create a Google Cloud project and enable the Gmail API.",
      "Configure OAuth consent and a web client. Add http://127.0.0.1:8787/auth/google/callback as a redirect URI.",
      "Set the client ID, client secret, and TOKEN_ENCRYPTION_KEY in .env; restart the server.",
      "Authorize your own test account. Read scopes are restricted; wider distribution requires Google verification.",
    ],
    env: "GOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=\nTOKEN_ENCRYPTION_KEY=",
    url: "https://developers.google.com/workspace/gmail/api/auth/scopes",
    label: "Gmail permissions and verification",
  },
  WhatsApp: {
    steps: [
      "For style learning, import an exported personal chat. No API is required.",
      "For live messages, create a Meta developer app and configure WhatsApp Business Cloud API.",
      "Use a business phone number and configure verified HTTPS webhooks. A standard personal WhatsApp account is not the Cloud API.",
      "Free-form replies use a 24-hour service window. A general-purpose digital twin also needs eligibility under Meta’s current AI-provider rules; do not assume this use case is approved.",
    ],
    env: "META_APP_SECRET=\nMETA_WEBHOOK_VERIFY_TOKEN=\nWHATSAPP_ACCESS_TOKEN=\nWHATSAPP_PHONE_NUMBER_ID=",
    url: "https://developers.facebook.com/documentation/business-messaging/whatsapp/overview",
    label: "WhatsApp Business Platform documentation",
  },
  Instagram: {
    steps: [
      "Use an Instagram professional account: Business or Creator.",
      "Create a Meta app with Instagram Login and request instagram_business_manage_messages.",
      "Configure access tokens and verified HTTPS webhooks. Permissions and review depend on how the app is used.",
      "Reply only to eligible user-initiated conversations within the applicable window. General personal-account DM automation is not supported by this API.",
    ],
    env: "META_APP_SECRET=\nMETA_WEBHOOK_VERIFY_TOKEN=\nINSTAGRAM_ACCESS_TOKEN=\nINSTAGRAM_ACCOUNT_ID=",
    url: "https://developers.facebook.com/documentation/business-messaging/instagram-messaging/",
    label: "Instagram messaging documentation",
  },
};
function ConnectionSetup({
  platform,
  backend,
  status: initialStatus,
  onSynced,
  notify,
}: {
  platform: string;
  backend: boolean;
  status: any;
  onSynced: () => Promise<void>;
  notify: (t: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(initialStatus);
  useEffect(() => setStatus(initialStatus), [initialStatus]);
  const detail = setupDetails[platform];
  return (
    <div className="connection-setup">
      <div className="setup-intro">
        <div className={`app-tile ${platform.toLowerCase()}`}>
          <PlatformIcon platform={platform} size={26} />
        </div>
        <div>
          <h3>
            {platform === "Telegram"
              ? "The quickest path to a live demo."
              : platform === "Gmail"
                ? "Your actual inbox, with your permission."
                : "A supported API, with a specific scope."}
          </h3>
          <p>
            {status?.configured
              ? "Server credentials detected. Account permissions still apply."
              : "Setup is not complete yet."}
          </p>
        </div>
      </div>
      <ol>
        {detail.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {backend && ["Telegram", "Gmail"].includes(platform) && (
        <LocalConnectionForm
          platform={platform}
          onConnected={(data) => {
            setStatus(data);
            notify(
              platform === "Telegram"
                ? "Bot verified. Send it a test message, then sync."
                : "Google OAuth client saved locally. Authorize your working inbox next.",
            );
          }}
        />
      )}
      {!["Telegram", "Gmail"].includes(platform) && (
        <div className="env-block">
          <span>SERVER ENVIRONMENT VARIABLES</span>
          <pre>{detail.env}</pre>
        </div>
      )}
      {status?.username && (
        <div className="notice">
          <Check size={15} />
          Verified bot: @{status.username}
        </div>
      )}
      {status?.email && (
        <div className="notice">
          <Check size={15} />
          Authorized inbox: {status.email}
        </div>
      )}
      {!backend && (
        <div className="notice">
          You’re viewing the browser demo. Run the local companion server to
          configure and use account connections.
        </div>
      )}
      {backend && platform === "Gmail" && status?.configured && (
        <a href="/auth/google" className="button primary full">
          Authorize Google account <ExternalLink size={15} />
        </a>
      )}
      {backend &&
        ["Telegram", "Gmail"].includes(platform) &&
        status?.configured && (
          <button
            className="button primary full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await fetch(`/api/sync/${platform.toLowerCase()}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: "{}",
                });
                const data = await r.json();
                if (!r.ok) throw Error(data.error);
                await onSynced();
                notify(`${data.count} new conversations synced.`);
              } catch (e) {
                notify(e instanceof Error ? e.message : "Sync failed");
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={15} />
            {busy ? "Syncing…" : "Sync incoming messages"}
          </button>
        )}
      <a
        className="text-button documentation-link"
        href={detail.url}
        target="_blank"
        rel="noreferrer"
      >
        {detail.label}
        <ExternalLink size={14} />
      </a>
      <p className="form-hint">
        Credentials stay on the server. Live sends are off by default. See the
        project’s integration guide for the exact delivery steps.
      </p>
    </div>
  );
}
