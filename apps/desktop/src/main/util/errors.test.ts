import { describe, expect, it } from "vitest";
import { AppFailure, fileTrouble, isFileError, toAppError } from "./errors";

const sys = (code: string): Error => Object.assign(new Error(`${code}: open 'C:\\Users\\gm\\x'`), { code });
const BOTH = "it isn't allowed to, or another program is using the file.";

describe("what a failed read or write means, in plain words", () => {
  it.each([
    ["ENOSPC", "The disk is full. Free some space, then try again."],
    // (what Windows says for a folder without the right to write, and for a file that is locked)
    ["EPERM", `Slabyrinth can't write to your maps folder: ${BOTH}`],
    ["EACCES", `Slabyrinth can't write to your maps folder: ${BOTH}`],
    ["EROFS", "Slabyrinth isn't allowed to write to your maps folder."],
    ["EBUSY", "Another program is using the file. Try again in a moment."],
    ["ENOENT", "Slabyrinth can't reach your maps folder. Check that its drive is connected."],
    ["UNKNOWN", "Slabyrinth can't reach your maps folder. Check that its drive is connected."],
    ["ETIMEDOUT", "Slabyrinth can't reach your maps folder. Check that its drive is connected."],
    ["EMFILE", "The file couldn't be read or written (EMFILE)."],
  ])("%s", (code, words) => {
    expect(fileTrouble(sys(code), "your maps folder")).toBe(words);
  });

  it("any call from the window that fails on a file says it so, without the path", () => {
    expect(toAppError(sys("EPERM"))).toEqual({
      code: "io",
      message: `Slabyrinth can't use that file or folder: ${BOTH}`,
    });
    expect(toAppError(sys("ENOENT"))).toEqual({ code: "not_found", message: "File or folder not found." });
  });

  it("Node's own errors are not the file system's", () => {
    expect(isFileError(sys("ERR_INVALID_ARG_TYPE"))).toBe(false);
    expect(isFileError(new AppFailure("busy", "x"))).toBe(false);
    expect(toAppError(sys("ERR_INVALID_ARG_TYPE")).code).toBe("internal");
  });
});
