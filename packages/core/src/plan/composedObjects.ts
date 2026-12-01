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

/** Whether a body is decked (has a main deck to walk and rooms under it: its hold one storey under the main deck). */
export const isDecked = (body: Pick<ObjectBody, "form">): boolean => body.form !== "open";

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
const TAKES: Readonly<Record<"at" | "size" | "repeat" | "sails" | "bay" | "fitting", readonly ObjectMake[]>> =
  {
    at: ["mast", "fitting"],
    size: ["mast"],
    repeat: ["bay_row"],
    sails: ["mast"],
    bay: ["bay_row"],
    fitting: ["fitting"],
  };

/** What one maker needs, said to the model. */
const NEEDS: Readonly<Record<ObjectMake, string>> = {
  shell: "a shell takes only id and make (the body describes it)",
  mast: 'a mast needs at: { "along": 0..1 } and size: { "height": 3..60 }, optionally opts.sails',
  spar: "a spar takes only id and make (a bowsprit from the front end, 0.3 of the length)",
  band: "a band takes only id and make (a rubbing strake at the deck line)",
  bay_row: 'a bay row needs opts.bay ("guns" or "stores"), optionally repeat { count, pitch }',
  fitting: 'a fitting needs opts.fitting; only "coils" takes at: { "on": <mast id>, "where": "foot" }',
};

/** Everything the schema cannot hold about one object (see the file header). */
export function objectProblems(obj: ComposedObject): ObjectProblem[] {
  const out: ObjectProblem[] = [];
  const say = (path: string, message: string, hint: string): void => {
    out.push({ path, message, hint });
  };
  const { body } = obj;
  const form = objectForm(body);
  const decked = form !== "open";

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
      `object "${obj.id}": an open body has no deck to raise`,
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
  const storeys = body.storeys ?? [];
  if (!decked && storeys.length > 0)
    say(
      "/body/storeys",
      `object "${obj.id}": an open body has no storeys inside it`,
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
  switch (p.make) {
    case "mast":
      need(p.at !== undefined && "along" in p.at, `${base}/at`, 'at: { "along": 0..1 }');
      need(p.size !== undefined, `${base}/size`, 'size: { "height": 3..60 }');
      break;
    case "bay_row":
      need(p.opts?.bay !== undefined, `${base}/opts/bay`, 'opts.bay ("guns" or "stores")');
      break;
    case "fitting": {
      const f = p.opts?.fitting;
      need(f !== undefined, `${base}/opts/fitting`, "opts.fitting");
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
