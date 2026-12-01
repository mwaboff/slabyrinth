/**
 * Composed objects (generator 7, `Level.objects`): the defaults a body takes when the plan leaves a field out, and the
 * rules the schema cannot hold (which fields each maker takes, what a part attaches to, which body layouts are built).
 * One reading for validation (plan/validate.ts) and the build (resolve/objects.ts, objects/composed.ts): ask these, never
 * re-derive a default. Every problem carries a hint that says what to write instead, since a field the build would
 * ignore must never be accepted (the model would believe it).
 */
import type {
  ComposedObject,
  ObjectBody,
  ObjectForm,
  ObjectMake,
  ObjectPart,
  ObjectRaised,
  ObjectStoreyUse,
} from "../contracts/plan";

/** A body's form (stated: a later body that leaves it out must not become a boat by its length). */
export const objectForm = (body: Pick<ObjectBody, "form">): ObjectForm => body.form;

/**
 * Whether a body is decked (has a main deck to walk and rooms under it: its hold one storey under the main deck). A
 * raft's platform is its only floor: no hold, no raised decks.
 */
export const isDecked = (body: Pick<ObjectBody, "form">): boolean =>
  body.form !== "open" && body.form !== "raft";

/** The raised decks a body has: as written, else ["back"] on a decked body and none on an open one. */
export function objectRaised(body: ObjectBody): readonly ObjectRaised[] {
  return body.raised ?? (isDecked(body) ? ["back"] : []);
}

/**
 * The narrowest decked body (tiles): its decks and hold need two whole cells across inside its sides and the rooms'
 * walls. A decked body's default beam is never narrower; a stated one is refused.
 */
export const DECKED_BEAM_MIN = 4;

/** The storeys inside a body, bottom up: as written, else one hold in a decked body and none in an open one. */
export function objectStoreys(body: ObjectBody): readonly ObjectStoreyUse[] {
  return body.storeys?.map((s) => s.use) ?? (isDecked(body) ? ["hold"] : []);
}

/**
 * Which forms a fitting or a bay row is built on (validation refuses the others): the boat stows in a deep body's waist,
 * seats and oars are an open body's, a lantern hangs on a decked body's rail, and guns and a capstan stand on the ship
 * kit's hull, which only a decked body can be.
 */
const FORMS_OF: Readonly<Record<string, readonly ObjectForm[]>> = {
  boat: ["deep"],
  thwarts: ["open"],
  oars: ["open"],
  lantern: ["flat", "deep"],
  capstan: ["flat", "deep"],
  guns: ["flat", "deep"],
  stores: ["flat", "deep"],
};

export interface ObjectProblem {
  /** JSON pointer below the object, e.g. "/parts/2/at". */
  readonly path: string;
  readonly message: string;
  readonly hint: string;
}

/** The fields of a part beyond id and make, and which makers take each. */
const TAKES: Readonly<
  Record<
    | "at"
    | "size"
    | "repeat"
    | "sails"
    | "bay"
    | "fitting"
    | "hint"
    | "rig"
    | "broken"
    | "side"
    | "place"
    | "facing"
    | "walls"
    | "roof"
    | "sag"
    | "from"
    | "to",
    readonly ObjectMake[]
  >
> = {
  at: ["mast", "fitting", "house", "pole"],
  size: ["mast", "house", "pole"],
  repeat: ["bay_row", "row"],
  sails: ["mast"],
  bay: ["bay_row"],
  fitting: ["fitting"],
  hint: ["fitting", "row", "line"],
  rig: ["mast"],
  broken: ["mast"],
  side: ["row", "line", "fitting"],
  place: ["row", "fitting"],
  facing: ["fitting"],
  walls: ["house"],
  roof: ["house"],
  sag: ["line"],
  from: ["line"],
  to: ["line"],
};

/** What one maker needs, said to the model. */
const NEEDS: Readonly<Record<ObjectMake, string>> = {
  shell: "a shell takes only id and make (the body describes it)",
  mast: 'a mast needs at: { "along": 0..1 }, optionally size: { "height": 3..60 } (else the body sets it), opts.sails, opts.rig and opts.broken',
  spar: "a spar takes only id and make (a bowsprit from the front end, 0.3 of the length)",
  band: "a band takes only id and make (a rubbing strake at the deck line)",
  bay_row: 'a bay row needs opts.bay ("guns" or "stores"), optionally repeat { count, pitch }',
  fitting:
    'a fitting needs opts.fitting (only "coils" takes at: { "on": <mast id>, "where": "foot" }) or opts.hint with at: { "along": 0..1, "across"?, "deck"? } and optionally opts.facing',
  row: "a row needs opts.hint, optionally opts.side, opts.place and repeat { count, pitch }",
  house:
    'a house needs at: { "along": 0..1, "across"? } and size: { "length", "width" } (and "height" when opts.walls is "open"), optionally opts.walls and opts.roof',
  pole: 'a pole needs at: { "along": 0..1, "across"? } and size: { "height": 3..60 }',
  line: 'a line needs from and to, each { "on": <a mast, pole, spar or house>, "where": "foot", "mid", "top", "end" or "rim" } or { "along": -1..2, "across"?, "height"? }; optionally opts.sag, opts.side and opts.hint',
};

/** Everything the schema cannot hold about one object (see the file header). */
export function objectProblems(obj: ComposedObject): ObjectProblem[] {
  const out: ObjectProblem[] = [];
  const say = (path: string, message: string, hint: string): void => {
    out.push({ path, message, hint });
  };
  const { body } = obj;
  const form = objectForm(body);
  const decked = isDecked(body);

  // ── the body ──
  const raised = body.raised ?? [];
  if (new Set(raised).size !== raised.length)
    say(
      "/body/raised",
      `object "${obj.id}": a raised end is named twice`,
      'write each of "back", "front" once',
    );
  if (!decked && raised.length > 0)
    say(
      "/body/raised",
      `object "${obj.id}": ${form === "raft" ? "a raft has only its platform" : "an open body has no deck to raise"}`,
      'remove raised, or make the body decked (form "flat" or "deep")',
    );
  if (form === "flat" && body.raised !== undefined && !(raised.length === 1 && raised[0] === "back"))
    say(
      "/body/raised",
      `object "${obj.id}": a flat body is built with a raised deck at the back only`,
      'write raised: ["back"] (or leave it out), or use form "deep" for other raised decks',
    );
  if (decked && body.beam !== undefined && body.beam < DECKED_BEAM_MIN)
    say(
      "/body/beam",
      `object "${obj.id}": a decked body ${body.beam} wide has no room for its decks and hold`,
      `write a beam of ${DECKED_BEAM_MIN} or more, or form "open" for a narrow boat`,
    );
  // a raft is square at both ends and flat along: its ends and sheer are not the plan's to say
  if (form === "raft")
    for (const f of ["back", "front", "sheer"] as const)
      if (body[f] !== undefined)
        say(
          `/body/${f}`,
          `object "${obj.id}": a raft's platform is square at both ends with no sheer; ${f} changes nothing on it`,
          `remove ${f}, or use form "open" (a boat) or "flat" (a barge) for a shaped hull`,
        );
  const storeys = body.storeys ?? [];
  if (!decked && storeys.length > 0)
    say(
      "/body/storeys",
      `object "${obj.id}": ${form === "raft" ? "a raft" : "an open body"} has no storeys inside it`,
      'remove storeys, or make the body decked (form "deep")',
    );
  if (form === "flat" && body.storeys !== undefined && !(storeys.length === 1 && storeys[0]?.use === "hold"))
    say(
      "/body/storeys",
      `object "${obj.id}": a flat body has one storey, its hold`,
      'write storeys: [{ "use": "hold" }] (or leave it out), or use form "deep" for a taller hull',
    );
  if (form === "deep" && storeys[0]?.use === "gun_deck")
    say(
      "/body/storeys/0",
      `object "${obj.id}": the bottom storey lies in the hull's bottom, under the water: no gun ports there`,
      'make the bottom storey "hold" or "berth" and put the gun deck over it',
    );

  // ── the parts ──
  const ids = new Map<string, number>();
  obj.parts.forEach((p, i) => {
    if (ids.has(p.id))
      say(
        `/parts/${i}/id`,
        `object "${obj.id}": part id "${p.id}" is used twice`,
        `rename one, e.g. "${p.id}_2"`,
      );
    else ids.set(p.id, i);
  });
  const shells = obj.parts.filter((p) => p.make === "shell").length;
  if (shells !== 1)
    say(
      "/parts",
      `object "${obj.id}" has ${shells} shell parts; the body is built by exactly one`,
      shells === 0 ? 'add { "id": "hull", "make": "shell" }' : "keep one shell part",
    );
  obj.parts.forEach((p, i) => {
    partProblems(obj, p, i, ids, say);
  });
  return out;
}

function partProblems(
  obj: ComposedObject,
  p: ObjectPart,
  i: number,
  ids: ReadonlyMap<string, number>,
  say: (path: string, message: string, hint: string) => void,
): void {
  const base = `/parts/${i}`;
  const label = `object "${obj.id}" part "${p.id}" (${p.make})`;
  const fields: Array<[keyof typeof TAKES, unknown, string]> = [
    ["at", p.at, `${base}/at`],
    ["size", p.size, `${base}/size`],
    ["repeat", p.repeat, `${base}/repeat`],
    ["sails", p.opts?.sails, `${base}/opts/sails`],
    ["bay", p.opts?.bay, `${base}/opts/bay`],
    ["fitting", p.opts?.fitting, `${base}/opts/fitting`],
    ["hint", p.opts?.hint, `${base}/opts/hint`],
    ["rig", p.opts?.rig, `${base}/opts/rig`],
    ["broken", p.opts?.broken, `${base}/opts/broken`],
    ["side", p.opts?.side, `${base}/opts/side`],
    ["place", p.opts?.place, `${base}/opts/place`],
    ["facing", p.opts?.facing, `${base}/opts/facing`],
    ["walls", p.opts?.walls, `${base}/opts/walls`],
    ["roof", p.opts?.roof, `${base}/opts/roof`],
    ["sag", p.opts?.sag, `${base}/opts/sag`],
    ["from", p.from, `${base}/from`],
    ["to", p.to, `${base}/to`],
  ];
  for (const [field, value, path] of fields)
    if (value !== undefined && !TAKES[field].includes(p.make))
      say(path, `${label} does not take ${field}`, `remove it: ${NEEDS[p.make]}`);
  const need = (ok: boolean, path: string, what: string): void => {
    if (!ok) say(path, `${label} needs ${what}`, NEEDS[p.make]);
  };
  // a fitting or a bay row the body's form never carries
  const word = p.make === "fitting" ? p.opts?.fitting : p.make === "bay_row" ? p.opts?.bay : undefined;
  const forms = word !== undefined ? FORMS_OF[word] : undefined;
  if (word !== undefined && forms !== undefined && !forms.includes(obj.body.form))
    say(
      `${base}/opts/${p.make === "fitting" ? "fitting" : "bay"}`,
      `${label}: a ${word} is built only on a ${forms.join(" or ")} body; this body is ${obj.body.form}`,
      `remove the part, or change the body's form to ${forms.map((f) => `"${f}"`).join(" or ")}`,
    );
  const along = p.at !== undefined && "along" in p.at;
  // a place across or on a deck is a fitting by hint's or a house's (a house stands on the main deck)
  if (p.at !== undefined && "along" in p.at) {
    const byHint = p.make === "fitting" && p.opts?.hint !== undefined;
    if (p.at.across !== undefined && !byHint && p.make !== "house" && p.make !== "pole")
      say(`${base}/at/across`, `${label} does not take at.across`, `remove it: ${NEEDS[p.make]}`);
    if (p.at.deck !== undefined && !byHint)
      say(`${base}/at/deck`, `${label} does not take at.deck`, `remove it: ${NEEDS[p.make]}`);
  }
  // the size fields each maker takes
  const sizeFields = (allowed: readonly ("height" | "length" | "width")[]): void => {
    for (const k of ["height", "length", "width"] as const)
      if (p.size?.[k] !== undefined && !allowed.includes(k))
        say(`${base}/size/${k}`, `${label} does not take size.${k}`, `remove it: ${NEEDS[p.make]}`);
  };
  switch (p.make) {
    case "mast":
    case "pole":
      need(along, `${base}/at`, 'at: { "along": 0..1 }');
      // (a mast's height, unstated, is its body's: objects/makers/mast.ts mastHeightOf)
      if (p.make === "pole") need(p.size?.height !== undefined, `${base}/size`, 'size: { "height": 3..60 }');
      sizeFields(["height"]);
      if (p.size?.height !== undefined && p.size.height < 3)
        say(`${base}/size/height`, `${label} is too short to stand (under 3)`, NEEDS[p.make]);
      break;
    case "bay_row":
      need(p.opts?.bay !== undefined, `${base}/opts/bay`, 'opts.bay ("guns" or "stores")');
      break;
    case "row":
      need(p.opts?.hint !== undefined, `${base}/opts/hint`, "opts.hint (the thing repeated, in a few words)");
      break;
    case "line": {
      need(p.from !== undefined, `${base}/from`, "from");
      need(p.to !== undefined, `${base}/to`, "to");
      // each end on another part names a part that can hold a line, and a place that part has
      const HOLDS: Readonly<Record<string, readonly string[]>> = {
        mast: ["foot", "mid", "top", "end", "rim"],
        pole: ["foot", "mid", "top", "rim"],
        spar: ["foot", "end"],
        house: ["foot", "mid", "top"],
      };
      for (const [key, end] of [
        ["from", p.from],
        ["to", p.to],
      ] as const) {
        if (end === undefined || !("on" in end)) continue;
        const target = obj.parts.find((q) => q.id === end.on && q !== p);
        const holds = target ? HOLDS[target.make] : undefined;
        if (!target || !holds)
          say(
            `${base}/${key}/on`,
            `${label}: its ${key} is on "${end.on}", ${target ? `a ${target.make}, which holds no line` : "which is not another part of this object"}`,
            "write on: a mast, pole, spar or house of this object, or a point { along, across, height }",
          );
        else if (!holds.includes(end.where))
          say(
            `${base}/${key}/where`,
            `${label}: a ${target.make} has no ${end.where} to fix a line to`,
            `write where: ${holds.map((w) => `"${w}"`).join(", ")}`,
          );
      }
      break;
    }
    case "house": {
      need(along, `${base}/at`, 'at: { "along": 0..1 }');
      need(
        p.size?.length !== undefined && p.size.width !== undefined,
        `${base}/size`,
        "size.length and size.width",
      );
      const open = p.opts?.walls === "open";
      sizeFields(open ? ["height", "length", "width"] : ["length", "width"]);
      if (open)
        need(p.size?.height !== undefined, `${base}/size/height`, "size.height (1.5..4) for an open house");
      if (p.size?.height !== undefined && (p.size.height < 1.5 || p.size.height > 4))
        say(`${base}/size/height`, `${label}: an open house stands 1.5 to 4 tall`, NEEDS.house);
      break;
    }
    case "fitting": {
      const f = p.opts?.fitting;
      const hint = p.opts?.hint;
      need(f !== undefined || hint !== undefined, `${base}/opts/fitting`, "opts.fitting or opts.hint");
      if (f !== undefined && hint !== undefined)
        say(
          `${base}/opts/hint`,
          `${label} names both a fitting and a hint`,
          "keep one: opts.fitting for a fitting where it belongs, opts.hint for a thing of your choosing at a place",
        );
      // a ship's boat stows in the waist (place "on") or hangs slung outside the rail (place "outside", on a side);
      // no other fitting takes a place or a side
      const boat = f === "boat";
      if (p.opts?.place !== undefined && !(boat && p.opts.place !== "over"))
        say(
          `${base}/opts/place`,
          `${label}: ${boat ? 'a boat is stowed "on" deck or slung "outside" the rail' : `a ${f ?? "fitting"} stands where it belongs`}`,
          boat ? 'write place: "on" or "outside"' : "remove opts.place",
        );
      if (p.opts?.side !== undefined && !(boat && p.opts.place === "outside" && p.opts.side !== "both"))
        say(
          `${base}/opts/side`,
          `${label}: only a boat slung outside takes a side, left or right`,
          boat ? 'write place: "outside" and side: "left" or "right", or remove side' : "remove opts.side",
        );
      if (hint !== undefined) {
        need(along, `${base}/at`, 'at: { "along": 0..1 } (a thing by hint stands where you put it)');
        break;
      }
      if (p.opts?.facing !== undefined)
        say(
          `${base}/opts/facing`,
          `${label}: a ${f ?? "fitting"} faces where it belongs`,
          `remove opts.facing`,
        );
      if (f === "coils") {
        if (p.at === undefined || !("on" in p.at))
          say(
            `${base}/at`,
            `${label}: coils stand round a mast's foot`,
            'write at: { "on": <the mast part\'s id>, "where": "foot" }',
          );
      } else if (p.at !== undefined)
        say(
          `${base}/at`,
          `${label}: a ${f ?? "fitting"} stands where it belongs, not at a place of your choosing`,
          `remove at: ${NEEDS.fitting}`,
        );
      break;
    }
    default:
      break;
  }
  // a part on another part: the other must exist and be one this part can stand on
  if (p.at !== undefined && "on" in p.at) {
    const target = ids.has(p.at.on) ? obj.parts[ids.get(p.at.on) as number] : undefined;
    const masts = obj.parts.filter((q) => q.make === "mast").map((q) => `"${q.id}"`);
    if (target === undefined || target === p)
      say(
        `${base}/at/on`,
        `${label} is on "${p.at.on}", which is not another part of this object: it attaches to nothing`,
        masts.length > 0 ? `write on: one of ${masts.join(", ")}` : "add the mast it stands round first",
      );
    else if (target.make !== "mast")
      say(
        `${base}/at/on`,
        `${label} stands round a mast's foot; "${target.id}" is a ${target.make}`,
        masts.length > 0 ? `write on: one of ${masts.join(", ")}` : "add the mast it stands round first",
      );
  }
}
