import { describe, expect, it } from "vitest";
import { firstFreeName, nameProblem, sanitizeFileName, tidyName } from "./mapName";

describe("map names", () => {
  it("file names hold only what every system allows", () => {
    expect(sanitizeFileName('a<b>c:"d/e\\f|g?h*')).toBe("a-b-c--d-e-f-g-h-");
    expect(sanitizeFileName("CON")).toBe("_CON");
    expect(sanitizeFileName("  ..  ")).toBe("Untitled map");
  });

  it("the same name is the same but for case, spaces and what a file name can't hold", () => {
    const others = ["Saltmarsh", "Hall: of  Ash"];
    const problem = 'You already have a map called "Hall: of  Ash". Try another name.';
    for (const name of ["Hall: of Ash", "hall: OF ash", "Hall* of Ash", "Hall:\tof Ash"])
      expect(nameProblem(tidyName(name), others), name).toBe(problem);
    for (const name of ["Hall of Ash", "Hall: of Ash 2", "Salt marsh"])
      expect(nameProblem(name, others), name).toBeNull();
    expect(nameProblem(tidyName(" \t "), [])).toBe("A map needs a name.");
  });

  it("an accent typed as one letter or as two is the same name", () => {
    const [one, two] = ["Ch\u00e2teau", "Cha\u0302teau"];
    expect(one).not.toBe(two);
    expect(nameProblem(two, [one])).toBe(`You already have a map called "${one}". Try another name.`);
    expect(nameProblem(one, [two])).toBe(`You already have a map called "${two}". Try another name.`);
    expect(nameProblem("Chateau", [one, two])).toBeNull();
  });

  it("the first free name is numbered from 2, and a long one makes room for its number", async () => {
    const free = (...used: string[]) => firstFreeName("Crypt", (n) => nameProblem(n, used) === null);
    expect(await free()).toBe("Crypt");
    expect(await free("crypt", "Crypt 3")).toBe("Crypt 2");
    expect(await free("Crypt", "Crypt 2")).toBe("Crypt 3");
    const long = "x".repeat(100);
    expect(await firstFreeName(long, (n) => nameProblem(n, [long]) === null)).toBe(`${"x".repeat(78)} 2`);
  });
});
