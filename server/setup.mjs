import {
  readFile,
  writeFile,
  rename,
  unlink,
  lstat,
  chmod,
} from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { resolve, dirname, join } from "node:path";

// This module never sends or receives a message. Connecting validates identity
// before persisting credentials; all network errors are stripped of token URLs.
export async function checkTelegramToken(token, fetcher = fetch) {
  if (
    typeof token !== "string" ||
    !/^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(token.trim())
  )
    throw Error("Enter the complete bot token supplied by BotFather.");
  token = token.trim();
  let me, hook;
  try {
    const request = async (method) => {
      const response = await fetcher(
        `https://api.telegram.org/bot${token}/${method}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!data.ok) throw Error();
      return data.result;
    };
    me = await request("getMe");
    hook = await request("getWebhookInfo");
  } catch {
    throw Error(
      "Telegram could not verify this bot. Check the token and internet connection.",
    );
  }
  if (
    !me?.is_bot ||
    !Number.isSafeInteger(me.id) ||
    typeof me.username !== "string"
  )
    throw Error("Telegram did not return a valid bot identity.");
  if (hook?.url)
    throw Error(
      "This bot already uses a webhook. Use a separate bot, or deliberately remove its old webhook before connecting polling.",
    );
  return {
    id: me.id,
    username: me.username,
    name: me.first_name || me.username,
    verifiedAt: new Date().toISOString(),
    fingerprint: createHash("sha256").update(token).digest("hex"),
  };
}

export function parseGoogleCredentials(
  input,
  callback = "http://127.0.0.1:8787/auth/google/callback",
) {
  let parsed = input;
  if (typeof parsed === "string") {
    if (parsed.length > 64000) throw Error("Credential file is too large.");
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw Error("Choose the OAuth client JSON downloaded from Google Cloud.");
    }
  }
  const client = parsed?.web;
  if (!client)
    throw Error(
      "Create a Web application OAuth client. Desktop-client credentials use a different redirect flow.",
    );
  if (
    typeof client.client_id !== "string" ||
    !/^\S{1,250}\.apps\.googleusercontent\.com$/.test(client.client_id) ||
    typeof client.client_secret !== "string" ||
    client.client_secret.length < 10 ||
    client.client_secret.length > 300 ||
    /[\r\n\x00]/.test(client.client_secret)
  )
    throw Error(
      "The OAuth client JSON is missing a valid client ID or secret.",
    );
  if (
    !Array.isArray(client.redirect_uris) ||
    !client.redirect_uris.includes(callback)
  )
    throw Error(
      `Add ${callback} to the client's Authorized redirect URIs, then download its JSON again.`,
    );
  return {
    clientId: client.client_id,
    clientSecret: client.client_secret,
    projectId:
      typeof client.project_id === "string"
        ? client.project_id.slice(0, 100)
        : null,
  };
}

export async function savePrivateEnvironment(updates, path = resolve(".env")) {
  let contents = "";
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink())
      throw Error("The environment path must be a regular local file.");
    contents = await readFile(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const [key, value] of Object.entries(updates)) {
    if (
      !/^[A-Z][A-Z0-9_]*$/.test(key) ||
      typeof value !== "string" ||
      /[\r\n\x00]/.test(value)
    )
      throw Error("Invalid configuration value.");
    // Dotenv double-quoted values preserve characters without shell evaluation.
    const line = key + "=" + JSON.stringify(value);
    const match = new RegExp("^" + key + "=.*$", "m");
    contents = match.test(contents)
      ? contents.replace(match, () => line)
      : contents.replace(/\s*$/, "\n") + line + "\n";
  }
  const temporary = join(
    dirname(path),
    ".ghost-env-" + randomBytes(8).toString("hex") + ".tmp",
  );
  try {
    await writeFile(temporary, contents, { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
    await chmod(path, 0o600);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}
