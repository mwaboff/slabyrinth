/**
 * What Claude looked at in 3D, said to the GM in one short sentence. The captions under a picture are written for the
 * model ("close:wheel front three-quarter from the south-west (boxes: 12)"): here each is read for what it shows, and
 * said with the names the plan and the picture itself have. A caption of a kind not known here, and a part of the map
 * without a name, are left out, never shown by their label; with none left the sentence is a plain one.
 *
 * The captions are made in scene3d's shots/ and in shared/view3dPictures.ts (conformance/look3d holds every kind of
 * them against this).
 */
import type { MapPlan } from "@slabyrinth/core";
import { namer, withThe } from "../stage/issueWords";

/** What one view shows. */
type Shown =
  | { kind: "map" | "spot" | "change" }
  | { kind: "level"; name: string }
  /** `side`: the one it is seen from; absent, it is seen inside. */
  | { kind: "place"; id: string; side?: string }
  | { kind: "close"; id: string; design: boolean };

function shown(caption: string): Shown | null {
  if (caption.startsWith("The whole map from ")) return { kind: "map" };
  if (caption.startsWith("Flagged by the review: ")) return { kind: "spot" };
  if (caption.startsWith("What the last change touched: ")) return { kind: "change" };
  const inside = /^Inside ([^\s,:]+)(,.*)?: roofs and everything above hidden/.exec(caption)?.[1];
  if (inside !== undefined) return { kind: "place", id: inside };
  const level = /^(.+): levels above and roofs hidden/.exec(caption)?.[1];
  if (level !== undefined) return { kind: "level", name: level };
  const [, by, near] = /^(close|design):(\S+) .*\bfrom the /.exec(caption) ?? [];
  if (near !== undefined) return { kind: "close", id: near, design: by === "design" };
  const [, front, side] = /^(\S+) from the (\S+) \(the side /.exec(caption) ?? [];
  if (front !== undefined && side !== undefined) return { kind: "place", id: front, side };
  return null;
}

const COUNT = ["no", "one", "two", "three", "four"];
const count = (n: number): string => COUNT[n] ?? String(n);

const list = (parts: readonly string[]): string =>
  parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;

/** "from outside and inside", "from the south": how one place was seen (undefined: inside; it has one front). */
function seenFrom(sides: ReadonlySet<string | undefined>): string {
  const [first] = sides;
  if (sides.has(undefined)) return sides.size > 1 ? "from outside and inside" : "from inside";
  return `from the ${first ?? ""}`;
}

/** Several places with one name: "four buildings" where that is the app's word for them, else "Guest room in two places". */
function several(name: string, n: number): string {
  const word = /^the (building|yard|room|corridor|cave|courtyard|zone)$/.exec(name)?.[1];
  return word === undefined ? `${name} in ${count(n)} places` : `${count(n)} ${word}s`;
}

/** The sentence for the pictures under `captions` (without its full stop), with names from `plan`, the open map's. */
export function lookWords(captions: readonly string[], plan: MapPlan | null): string {
  const views = captions.flatMap((c) => shown(c) ?? []);
  let names: ReturnType<typeof namer> | undefined; // (made when the first view needs it)
  const nameOf = (id: string): string | undefined =>
    plan === null ? undefined : (names ??= namer(plan))(id)?.name;

  const near = views.flatMap((v) => (v.kind === "close" ? [v] : []));
  const one = new Set(near.map((v) => v.id)).size === 1;
  // (a close-up's sheet ends with what was measured, which begins with the design's name as it was then)
  const measured = one
    ? captions.flatMap((c) => /^Measured: (.+): \d+ pieces\b/.exec(c)?.[1] ?? [])[0]
    : undefined;
  const designs = new Set(
    near.map(({ id, design }) => {
      const own = measured ?? (design ? plan?.assemblies?.find((a) => a.id === id)?.name : undefined);
      return (own === undefined ? !design && nameOf(id) : withThe(own)) || "one of its designs";
    }),
  );
  if (near.length > 0 && near.length === views.length) {
    const sides = one && near.length > 1 ? `, from ${count(near.length)} sides` : "";
    return `Claude looked at ${list([...designs])} up close${sides}`;
  }

  const parts = new Set<string>();
  /** By name, then by id (two buildings can have one name): the sides each was seen from. */
  const places = new Map<string, Map<string, Set<string | undefined>>>();
  if (views.some((v) => v.kind === "map")) parts.add("the whole map");
  for (const v of views) {
    if (v.kind === "level") parts.add(v.name);
    if (v.kind !== "place") continue;
    const name = nameOf(v.id);
    if (name === undefined) continue;
    const ids = places.get(name) ?? new Map<string, Set<string | undefined>>();
    places.set(name, ids.set(v.id, (ids.get(v.id) ?? new Set()).add(v.side)));
  }
  for (const [name, ids] of places) {
    const [sides] = ids.values();
    parts.add(ids.size === 1 && sides ? `${name} ${seenFrom(sides)}` : several(name, ids.size));
  }
  for (const name of designs) parts.add(`${name} up close`);
  const spots = views.filter((v) => v.kind === "spot").length;
  if (spots > 0) parts.add(`${count(spots)} ${spots === 1 ? "spot" : "spots"} that may need work`);
  if (views.some((v) => v.kind === "change")) parts.add("what changed last");

  if (parts.size === 0) return "Claude looked at the map in 3D";
  if (parts.size === 1 && parts.has("the whole map")) return "Claude looked at the whole map in 3D";
  return `Claude looked at the map in 3D: ${list([...parts])}`;
}
