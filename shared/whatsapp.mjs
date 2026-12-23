const marks = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
export function isChatText(text) {
  const s = text.replace(marks, "").trim();
  return !!s && !/^(?:<?(?:image|video|audio|sticker|gif|document|contact card|media) omitted>?|this message was deleted\.?|you deleted this message\.?|(?:voice|video) call\b|missed (?:voice|video) call\b|\d+ (?:contacts?|files?) omitted)/i.test(s)
    && !/^(?:(?:you (?:sent|received)|[^\n]{1,100} sent) a view once message\.|.*\b(?:document|image|video|audio|sticker|contact card) omitted\s*$)/i.test(s)
    && !/^.*<attached:.*>\s*$/i.test(s);
}

// WhatsApp's export dates are local wall-clock times, not UTC timestamps.
export function whatsappDate(value, { dateOrder = "DMY", offsetMinutes = -new Date().getTimezoneOffset() } = {}) {
  const match = value.replace(/[\u00a0\u202f]/g, " ").match(/^(\d{1,4})[/.\-](\d{1,2})[/.\-](\d{1,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) throw Error("Unrecognized WhatsApp timestamp. Use an unedited chat export.");
  let [, a, b, c, hh, mm, ss = "0", period] = match;
  let year, month, day;
  if (a.length === 4) [year, month, day] = [+a, +b, +c];
  else {
    year = +c < 100 ? 2000 + +c : +c;
    const mdy = +b > 12 || (+a <= 12 && dateOrder === "MDY");
    [month, day] = mdy ? [+a, +b] : [+b, +a];
  }
  let hour = +hh;
  if (period) {
    if (hour < 1 || hour > 12) throw Error("Invalid WhatsApp hour.");
    hour = hour % 12 + (period.toUpperCase() === "PM" ? 12 : 0);
  }
  const stamp = new Date(Date.UTC(year, month - 1, day, hour, +mm, +ss));
  if (stamp.getUTCFullYear() !== year || stamp.getUTCMonth() !== month - 1 || stamp.getUTCDate() !== day || hour > 23 || +mm > 59 || +ss > 59)
    throw Error("Invalid WhatsApp date.");
  return new Date(stamp.getTime() - offsetMinutes * 60000).toISOString();
}

export function parseWhatsApp(content, ownerName, options = {}) {
  const rows = [];
  const owner = ownerName.trim().normalize("NFKC").toLocaleLowerCase();
  let current = null;
  for (const raw of content.replace(marks, "").split(/\r?\n/)) {
    const header = raw.match(/^\[([^\]]+)\]\s?(.*)$/) || raw.match(/^(\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AP]M)?)\s+-\s+(.*)$/i);
    if (!header) {
      if (current) current.text += "\n" + raw;
      continue;
    }
    current = null; // System notices break turns; never append them to the owner's text.
    const message = header[2].match(/^([^:]{1,200}):\s?(.*)$/);
    if (!message) continue;
    const sender = message[1].trim();
    current = {
      id: globalThis.crypto.randomUUID(), sender,
      direction: sender.normalize("NFKC").toLocaleLowerCase() === owner ? "outbound" : "inbound",
      text: message[2], at: whatsappDate(header[1], options),
      authorship: sender.normalize("NFKC").toLocaleLowerCase() === owner ? "owner" : "contact",
    };
    rows.push(current);
  }
  return rows.filter(m => isChatText(m.text));
}
