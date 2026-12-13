/**
 * How deep plain JSON nests, read without recursion, so input nested past what the schemas can walk (an assembly's
 * parts are recursive) is refused in words before a parse runs out of stack.
 */

/** The deepest nesting a plan or a tool input may have: arrays and objects inside each other. */
export const JSON_DEPTH_MAX = 64;

/** True when `value` nests arrays and objects more than `max` deep. */
export function nestsDeeperThan(value: unknown, max: number = JSON_DEPTH_MAX): boolean {
  const stack: Array<{ v: unknown; d: number }> = [{ v: value, d: 0 }];
  while (stack.length > 0) {
    const top = stack.pop();
    if (top === undefined || top.v === null || typeof top.v !== "object") continue;
    const d = top.d + 1;
    if (d > max) return true;
    const children: unknown[] = Array.isArray(top.v) ? top.v : Object.values(top.v);
    for (const c of children) if (c !== null && typeof c === "object") stack.push({ v: c, d });
  }
  return false;
}
