import type { AppError } from "../../shared/ipc";

/** Throw inside services to produce a typed IPC error (`Result.ok === false`) with a user-safe message. */
export class AppFailure extends Error {
  readonly code: AppError["code"];
  readonly provider: AppError["provider"];

  constructor(code: AppError["code"], message: string, provider?: AppError["provider"]) {
    super(message);
    this.name = "AppFailure";
    this.code = code;
    this.provider = provider;
  }

  toAppError(): AppError {
    return this.provider === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, provider: this.provider };
  }
}

export const fail = (code: AppError["code"], message: string): never => {
  throw new AppFailure(code, message);
};

/** Maps anything thrown to an AppError. Unknown errors become "internal" without leaking details. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppFailure) return err.toAppError();
  if (isNodeError(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
    return { code: "not_found", message: "File or folder not found." };
  }
  if (isFileError(err)) return { code: "io", message: fileTrouble(err) };
  return { code: "internal", message: "Something went wrong in Slabyrinth. Details are in the log." };
}

/** An error of the file system: a system code ("EPERM"), not one of Node's own ("ERR_…"). */
export function isFileError(err: unknown): err is NodeJS.ErrnoException {
  return isNodeError(err) && typeof err.code === "string" && /^(E[A-Z0-9]+|UNKNOWN)$/.test(err.code);
}

/**
 * What a failed read or write means, in plain words. `writingTo`: the place that could not be written, when the caller
 * knows it ("your maps folder").
 */
export function fileTrouble(err: unknown, writingTo?: string): string {
  const code = isNodeError(err) ? err.code : undefined;
  switch (code) {
    case "ENOSPC":
    case "EDQUOT":
      return "The disk is full. Free some space, then try again.";
    case "EROFS":
      return `Slabyrinth isn't allowed to write to ${writingTo ?? "that file or folder"}.`;
    // (Windows gives EPERM for both: a folder without the right to write, and a file another program holds)
    case "EPERM":
    case "EACCES":
      return `Slabyrinth can't ${writingTo === undefined ? "use that file or folder" : `write to ${writingTo}`}: it isn't allowed to, or another program is using the file.`;
    case "EBUSY":
      return "Another program is using the file. Try again in a moment.";
    // (a drive that is gone: no such folder, no such device, or no answer)
    case "ENOENT":
    case "ENOTDIR":
    case "ENXIO":
    case "ENODEV":
    case "EIO":
    case "ETIMEDOUT":
    case "UNKNOWN":
      return `Slabyrinth can't reach ${writingTo ?? "that file or folder"}. Check that its drive is connected.`;
    default:
      return `The file couldn't be read or written${code === undefined ? "" : ` (${code})`}.`;
  }
}

export function isNodeError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && "code" in err;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
