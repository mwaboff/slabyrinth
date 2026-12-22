/**
 * What a map may be called, and when two maps have the same name. One rule for new maps, copies and renames, asked by
 * main and by the renderer's fake main, so the refusal and its words can't drift apart.
 */

/** Longest file name (without its extension) made from a map's name. */
const FILE_NAME_MAX = 80;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function sanitizeFileName(name: string): string {
  let s = name
    .replace(/[<>:"/\\|?*]/g, "-")
    .split("")
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (s.length === 0) s = "Untitled map";
  if (s.length > FILE_NAME_MAX) s = s.slice(0, FILE_NAME_MAX).trim();
  if (WINDOWS_RESERVED.test(s)) s = `_${s}`;
  return s;
}

/** A name as a map keeps it: no spaces around it, single ones inside. */
export const tidyName = (name: string): string => name.replace(/\s+/g, " ").trim();

/**
 * Names with one key are the same name: spaces and case don't count, nor does what a file name can't hold, nor whether
 * an accent was typed as one letter or two.
 */
const nameKey = (name: string): string => sanitizeFileName(tidyName(name.normalize("NFC"))).toLowerCase();

/** Why a map can't be called `name` (tidied) when the other maps are called `others`; null when it can. */
export function nameProblem(name: string, others: readonly string[]): string | null {
  if (name === "") return "A map needs a name.";
  const key = nameKey(name);
  const same = others.find((o) => nameKey(o) === key);
  return same === undefined ? null : `You already have a map called "${same}". Try another name.`;
}

/** `wanted`, or "`wanted` 2", "`wanted` 3"…: the first that is free. */
export async function firstFreeName(
  wanted: string,
  isFree: (name: string) => boolean | Promise<boolean>,
): Promise<string> {
  for (let n = 1; ; n++) {
    // a long name is cut before its number: the file name would lose the number instead, and no number would be free
    const number = ` ${String(n)}`;
    const name = n === 1 ? wanted : wanted.slice(0, FILE_NAME_MAX - number.length).trimEnd() + number;
    if (await isFree(name)) return name;
  }
}
