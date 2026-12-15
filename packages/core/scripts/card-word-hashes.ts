/**
 * Writes the committed file of salted hashes the technique-card lint checks every card against
 * (test/unit/agent/cardWordHashes.json): no card may contain a word or phrase of the owner's private lists (the owner's
 * test list and the training set names). The lists stay private; only hashes are written, and this script never
 * prints or stores a listed word.
 *
 *   npm run cards:word-hashes -- <list file> [<list file> ...]
 *
 * A list file is plain text, one entry per line (a word or a name of several words); blank lines and lines starting
 * with `#` are skipped. Each run draws a new salt, so the whole file changes; commit it as written.
 *
 * Normalisation (the same for list entries and card text): Unicode NFKD with accents dropped, lower case, split into
 * runs of letters and digits (so hyphens, apostrophes and punctuation separate words), the words a, an, the, of and and
 * dropped, and a plural ending taken off each word (-ies → -y; -ches, -shes, -xes, -sses → without -es; else a final
 * -s, not -ss). An entry of several words is hashed as one phrase; the lint hashes every run of 1 to `maxWords`
 * consecutive words of each card section, so a name matches only where its words stand together in that order.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const WORD_HASH_FILE = fileURLToPath(
  new URL("../test/unit/agent/cardWordHashes.json", import.meta.url),
);

export interface WordHashFile {
  about: string;
  /** Hex; "none" in the empty file. */
  salt: string;
  /** The most words in one hashed entry (0: no entries). */
  maxWords: number;
  /** First 16 hex digits of SHA-256(salt + ":" + normalised phrase), sorted. */
  hashes: string[];
}

const ABOUT =
  "Salted hashes of the normalised words and names no technique card may contain (the owner's private lists). Written by `npm run cards:word-hashes -- <list files>` (packages/core/scripts/card-word-hashes.ts); do not edit by hand.";

/** The file as committed before the owner first runs the script: valid, and it stops nothing. */
export const EMPTY_WORD_HASHES: WordHashFile = {
  about: `${ABOUT} EMPTY: no list has been hashed yet, so the check passes trivially.`,
  salt: "none",
  maxWords: 0,
  hashes: [],
};

const DROPPED = new Set(["a", "an", "the", "of", "and"]);

function singular(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** The normalised words of a text (see the header). */
export function normalisedWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !DROPPED.has(w))
    .map(singular);
}

export function phraseHash(salt: string, phrase: string): string {
  return createHash("sha256").update(`${salt}:${phrase}`).digest("hex").slice(0, 16);
}

/** The hash file for list texts (each a file's content), under `salt`. */
export function hashLists(texts: readonly string[], salt: string): WordHashFile {
  const phrases = new Set<string>();
  for (const text of texts)
    for (const line of text.split(/\r?\n/)) {
      if (line.trim().startsWith("#")) continue;
      const words = normalisedWords(line);
      if (words.length > 0) phrases.add(words.join(" "));
    }
  const maxWords = Math.max(0, ...[...phrases].map((p) => p.split(" ").length));
  const hashes = [...new Set([...phrases].map((p) => phraseHash(salt, p)))].sort();
  return { about: ABOUT, salt, maxWords, hashes };
}

/**
 * Whether a text holds a listed word or phrase: every run of 1 to maxWords consecutive normalised words is hashed and
 * looked up. Returns the number of hits only, never which words.
 */
export function listedHits(text: string, file: WordHashFile): number {
  if (file.hashes.length === 0) return 0;
  const set = new Set(file.hashes);
  const words = normalisedWords(text);
  let hits = 0;
  for (let i = 0; i < words.length; i++)
    for (let n = 1; n <= file.maxWords && i + n <= words.length; n++)
      if (set.has(phraseHash(file.salt, words.slice(i, i + n).join(" ")))) hits++;
  return hits;
}

/** The file's text as written (two-space JSON and a final newline). */
export const wordHashFileText = (file: WordHashFile): string => `${JSON.stringify(file, null, 2)}\n`;

/** How the script reaches files (the real file system by default; a test passes its own). */
export interface WordHashIo {
  read: (path: string) => string;
  write: (path: string, text: string) => void;
}
const FS_IO: WordHashIo = {
  read: (p) => readFileSync(p, "utf8"),
  write: (p, t) => {
    writeFileSync(p, t);
  },
};

/** Reads the list files, writes the hash file; returns counts only. */
export function writeWordHashes(
  listPaths: readonly string[],
  out: string = WORD_HASH_FILE,
  salt: string = randomBytes(16).toString("hex"),
  io: WordHashIo = FS_IO,
): { files: number; entries: number; maxWords: number } {
  const file = hashLists(
    listPaths.map((p) => io.read(p)),
    salt,
  );
  io.write(out, wordHashFileText(file));
  return { files: listPaths.length, entries: file.hashes.length, maxWords: file.maxWords };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const paths = process.argv.slice(2);
  if (paths.length === 0) {
    console.error("usage: npm run cards:word-hashes -- <list file> [<list file> ...]");
    process.exit(1);
  }
  const r = writeWordHashes(paths);
  console.log(
    `wrote ${WORD_HASH_FILE}: ${String(r.entries)} hashed entries from ${String(r.files)} file(s), the longest ${String(r.maxWords)} word(s). Now run the card lint (npx vitest run packages/core/test/unit/agent/cards.test.ts); a failure names the card and section, never the word.`,
  );
}
