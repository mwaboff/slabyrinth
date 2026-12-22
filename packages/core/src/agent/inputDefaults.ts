/**
 * Plan content a tool call may leave out because it has one obvious value, filled in before the plan's own schema
 * checks the call: a stored plan always states it. (A tool envelope's own defaults stand in its schema, inputs.ts.)
 *   - a placement's `rot`: 0, as the assembly was drawn (create_plan's stamps, edit_plan's add);
 *   - the `centre` of a ring or a revolve: [0, 0] ([0, 0, 0] for a ring with an axis), the origin of the frame it is
 *     written in, the assembly's own or that of the group round it (write_assembly's parts and added parts).
 */
type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** An object with one field changed by `f`, or as it is when it has no such field. */
const at = (v: unknown, key: string, f: (inner: unknown) => unknown): unknown =>
  isRec(v) && v[key] !== undefined ? { ...v, [key]: f(v[key]) } : v;
const each =
  (f: (item: unknown) => unknown) =>
  (v: unknown): unknown =>
    Array.isArray(v) ? v.map(f) : v;

const stamp = (v: unknown): unknown => (isRec(v) ? { rot: 0, ...v } : v);

const part = (v: unknown): unknown => {
  const inner = at(v, "parts", each(part));
  return isRec(inner) && (inner["op"] === "ring" || inner["op"] === "revolve")
    ? { centre: inner["axis"] === undefined ? [0, 0] : [0, 0, 0], ...inner }
    : inner;
};

const addOp = (op: unknown): unknown =>
  isRec(op) && op["op"] === "add"
    ? at(op, "element", (e) => (isRec(e) && e["kind"] === "stamp" ? at(e, "value", stamp) : e))
    : op;

/** A tool's input with what it left out filled in; the input itself is not changed. */
export function withDefaults(tool: string, input: unknown): unknown {
  switch (tool) {
    case "create_plan":
      return at(input, "plan", (p) =>
        at(
          p,
          "levels",
          each((l) => at(l, "stamps", each(stamp))),
        ),
      );
    case "edit_plan":
      return at(input, "ops", each(addOp));
    case "write_assembly":
      return at(
        at(input, "parts", each(part)),
        "edits",
        each((e) => at(e, "add", part)),
      );
    default:
      return input;
  }
}
