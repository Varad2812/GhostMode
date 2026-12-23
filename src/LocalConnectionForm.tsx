import { useState } from "react";
import { Check, KeyRound, Link2, ShieldCheck, Upload } from "lucide-react";

export default function LocalConnectionForm({
  platform,
  onConnected,
}: {
  platform: string;
  onConnected: (status: Record<string, unknown>) => void;
}) {
  const [token, setToken] = useState(""),
    [credentials, setCredentials] = useState(""),
    [clientId, setClientId] = useState(""),
    [clientSecret, setClientSecret] = useState(""),
    [filename, setFilename] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  const telegram = platform === "Telegram";
  const googleCredentials = credentials || (clientId.trim() && clientSecret.trim()
    ? JSON.stringify({ web: {
        client_id: clientId.trim(), client_secret: clientSecret.trim(),
        redirect_uris: ["http://127.0.0.1:8787/auth/google/callback"],
      } })
    : "");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setDone("");
    try {
      const r = await fetch(`/api/setup/${telegram ? "telegram" : "gmail"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(telegram ? { token } : { credentials: googleCredentials }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Connection setup failed.");
      setToken("");
      setCredentials("");
      setClientId("");
      setClientSecret("");
      setFilename("");
      onConnected(data);
      setDone(
        telegram
          ? `Verified @${data.username}. Open this bot in Telegram and send it a test message, then sync incoming messages below.`
          : "OAuth client saved locally. Authorize your working college account using the button below.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection setup failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="local-connection-form"
      onSubmit={submit}
      autoComplete="off"
    >
      <h3>
        <KeyRound size={16} />
        Connect on this Mac
      </h3>
      {telegram ? (
        <>
          <p>
            In the verified{" "}
            <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">
              @BotFather
            </a>{" "}
            chat, send <code>/newbot</code>, choose a name and a username ending
            in <code>bot</code>, then copy its HTTP API token here.
          </p>
          <label>
            BotFather token
            <input
              type="password"
              name="ghost-telegram-token"
              autoComplete="new-password"
              spellCheck={false}
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="123456789:…"
              maxLength={150}
            />
          </label>
        </>
      ) : (
        <>
          <p>
            Create a <strong>Web application</strong> OAuth client in Google
            Cloud. Add <code>http://127.0.0.1:8787/auth/google/callback</code>{" "}
            as an authorized redirect URI, then download its JSON file.
          </p>
          <label className="credential-file">
            <Upload size={18} />
            <span>{filename || "Choose Google OAuth client JSON"}</span>
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 64000) {
                  setError(
                    "Choose the small OAuth client JSON, not a mailbox export.",
                  );
                  return;
                }
                try {
                  setCredentials(await file.text());
                  setClientId("");
                  setClientSecret("");
                  setFilename(file.name);
                  setError("");
                } catch {
                  setError("Could not read the client JSON.");
                }
              }}
            />
          </label>
          <details className="manual-google-client">
            <summary>Paste client ID and secret instead</summary>
            <label>
              Google client ID
              <input type="text" autoComplete="off" spellCheck={false}
                value={clientId} maxLength={300}
                onChange={(e) => { setClientId(e.target.value); setCredentials(""); setFilename(""); }} />
            </label>
            <label>
              Google client secret
              <input type="password" autoComplete="new-password" spellCheck={false}
                value={clientSecret} maxLength={300}
                onChange={(e) => { setClientSecret(e.target.value); setCredentials(""); setFilename(""); }} />
            </label>
          </details>
          <p className="form-hint">
            This configures the app. You’ll choose and authorize the actual
            mailbox in Google’s own sign-in screen.
          </p>
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="notice" role="status">
          <Check size={16} />
          {done}
        </p>
      )}
      <button
        className="button primary full"
        type="submit"
        disabled={busy || !(telegram ? token.trim() : googleCredentials)}
      >
        <Link2 size={15} />
        {busy
          ? "Checking connection…"
          : telegram
            ? "Verify & connect Telegram"
            : "Save Google client locally"}
      </button>
      <p className="local-secret-note">
        <ShieldCheck size={14} />
        Credentials are saved in the private server environment file. They are
        not added to browser storage, your exported workspace, or the hosted
        demo. Live sending stays off.
      </p>
    </form>
  );
}
