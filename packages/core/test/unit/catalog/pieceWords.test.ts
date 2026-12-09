/**
 * The general synonym table of piece search (catalog/pieceWords.ts) holds words only: lower-case single words, each in
 * one group, every shape a measured class (or glow), no asset id, no hexadecimal id prefix; a word finds its group by
 * its singular or plural; an unknown word stands for itself alone.
 */
import { describe, expect, it } from "vitest";
import { PIECE_SHAPE_CLASSES, PIECE_WORD_GROUPS, pieceWordStem, pieceWordsFor } from "../../../src/catalog";

describe("piece words", () => {
  it("are plain lower-case words, each in one group, with known shapes", () => {
    const seen = new Map<string, number>();
    PIECE_WORD_GROUPS.forEach((g, i) => {
      expect(g.words.length, `group ${String(i)}`).toBeGreaterThan(1);
      for (const w of g.words) {
        expect(w, "a lower-case word of letters").toMatch(/^[a-z]+$/);
        expect(seen.has(w), `"${w}" is in groups ${String(seen.get(w))} and ${String(i)}`).toBe(false);
        seen.set(w, i);
        expect(pieceWordStem(w), `"${w}" is written singular`).toBe(w);
      }
      for (const s of g.shapes) expect([...PIECE_SHAPE_CLASSES, "glow"]).toContain(s);
    });
  });

  it("hold no asset id or id prefix", () => {
    const text = JSON.stringify(PIECE_WORD_GROUPS);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(text).not.toMatch(/\b[0-9a-f]{8,}\b/);
  });

  it("find a word's group by its singular or plural, and leave an unknown word alone", () => {
    expect(pieceWordsFor("Wheels").shapes).toEqual(["round", "upright_round"]);
    expect(pieceWordsFor("boxes").words).toContain("crate");
    expect(pieceWordsFor("cases").words).toContain("crate");
    expect(pieceWordStem("benches")).toBe("bench");
    expect(pieceWordStem("vases")).toBe("vase");
    expect(pieceWordsFor("stairs").words).toContain("step");
    expect(pieceWordsFor("bodies").words).toEqual(["body"]);
    expect(pieceWordsFor("zzz")).toEqual({ words: ["zzz"], shapes: [] });
  });
});
