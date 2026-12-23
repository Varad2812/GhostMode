import { Unzip, UnzipInflate, strFromU8 } from "fflate";
export const MAX_IMPORT_BYTES = 5_000_000;

export function extractWhatsAppZip(bytes) {
  if (bytes.length > MAX_IMPORT_BYTES)
    throw Error(
      "Use an export smaller than 5 MB. Choose Without Media on your iPhone.",
    );
  const decoder = new Unzip();
  decoder.register(UnzipInflate);
  let result = null,
    problem = null,
    entries = 0,
    textFiles = 0,
    total = 0;
  decoder.onfile = (file) => {
    entries++;
    if (entries > 128) {
      problem = Error(
        "This archive contains too many files. Export one chat without media.",
      );
      return;
    }
    if (
      !/\.txt$/i.test(file.name) ||
      file.name.startsWith("__MACOSX/") ||
      file.name.split("/").some((p) => p.startsWith("."))
    )
      return;
    textFiles++;
    if (textFiles > 1) {
      problem = Error(
        "This ZIP contains multiple text chats. Import one one-to-one conversation at a time.",
      );
      return;
    }
    if (file.originalSize > MAX_IMPORT_BYTES) {
      problem = Error(
        "The chat text is larger than 5 MB. Use a smaller export.",
      );
      return;
    }
    const chunks = [];
    file.ondata = (error, chunk, final) => {
      if (problem) return;
      if (error) {
        problem = Error("The ZIP could not be read. Export the chat again.");
        return;
      }
      total += chunk.length;
      if (total > MAX_IMPORT_BYTES) {
        problem = Error("The expanded chat exceeds 5 MB.");
        file.terminate();
        return;
      }
      chunks.push(chunk);
      if (final) {
        const all = new Uint8Array(total);
        let offset = 0;
        for (const part of chunks) {
          all.set(part, offset);
          offset += part.length;
        }
        result = { name: file.name.split("/").at(-1), text: strFromU8(all) };
      }
    };
    file.start();
  };
  try {
    decoder.push(bytes, true);
  } catch {
    throw problem || Error("This is not a readable WhatsApp ZIP export.");
  }
  if (problem) throw problem;
  if (!result)
    throw Error(
      "No chat text was found in this ZIP. Choose Without Media when exporting.",
    );
  return result;
}

export async function readImportFile(file, format) {
  if (file.size > MAX_IMPORT_BYTES)
    throw Error("Use an export smaller than 5 MB.");
  if (/\.zip$/i.test(file.name)) {
    if (format !== "whatsapp")
      throw Error("Choose WhatsApp to import an iPhone chat ZIP.");
    return extractWhatsAppZip(new Uint8Array(await file.arrayBuffer())).text;
  }
  return file.text();
}
