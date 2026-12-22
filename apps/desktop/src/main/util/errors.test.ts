import { describe, expect, it } from "vitest";
import { AppFailure, fileTrouble, isFileError, toAppError } from "./errors";

const sys = (code: string): Error => Object.assign(new Error(`${code}: open 'C:\\Users\\gm\\x'`), { code });

describe("what a failed read or write means, in plain words", () => {
  it.each([
    ["ENOSPC", "The disk is full. Free some space, then try again."],
    ["EPERM", "Slabyrinth isn't allowed to write to your maps folder."],
    ["EACCES", "Slabyrinth isn't allowed to write to your maps folder."],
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
      message: "Slabyrinth isn't allowed to use that file or folder.",
    });
    expect(toAppError(sys("ENOENT"))).toEqual({ code: "not_found", message: "File or folder not found." });
  });

  it("Node's own errors are not the file system's", () => {
    expect(isFileError(sys("ERR_INVALID_ARG_TYPE"))).toBe(false);
    expect(isFileError(new AppFailure("busy", "x"))).toBe(false);
    expect(toAppError(sys("ERR_INVALID_ARG_TYPE")).code).toBe("internal");
  });
});
