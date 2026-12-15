/**
 * The upper-storey programme table (generator 8, switch `upperRooms`; design 09 §1.2): what rooms a kind of building
 * has on the storeys above its ground storey, as sets of room units laid by the upper-storey layout
 * (resolve/building/storeyLayout.ts): a landing the way up arrives in, units (a room and the rooms entered only through
 * it: a bedroom with its own washroom) and rooms the storey shares off the landing (a shared washroom, a narrow linen
 * store). Room words are names the room classifier reads (gen/roomPurpose.ts), so each room is furnished and lit by its
 * kind like any named room (a test holds every name to its kind).
 *
 * The kind: words only an upper storey reads first (an office, a block of flats, a laboratory), then the ground
 * storey's kind (gen/buildingProgramme.ts `buildingKind`), in the same order of the building's words. A kind with no row
 * of its own repeats the private and service rooms of its own ground programmes upstairs, else a dwelling's rows.
 * A programme is drawn by weight among those the storey's cells hold, its weight scaled by the building's wealth.
 */
import type { CharacterWealth } from "../contracts/resolved";
import {
  BUILDING_KIND_NAMES,
  BUILDING_KINDS,
  type BuildingKind,
  type BuildingKindRow,
  type BuildingKindWords,
  ordinaryCells,
  type ProgrammeRoom,
  type RoomRole,
} from "./buildingProgramme";
import type { RoomKind } from "./roomPurpose";

/** The room the way up arrives in: a passage, never furnished (gen/roomPurpose.ts reads "landing" as one). */
export interface UpperLanding {
  readonly name: string;
  readonly share: readonly [number, number];
  readonly minCells: number;
  readonly minWidth: number;
  readonly doorway: "open";
}

/** A room unit: a room, the rooms entered only through it, how many, and whether it may be left out. */
export interface UpperUnit {
  readonly room: ProgrammeRoom;
  readonly attached?: readonly ProgrammeRoom[];
  readonly repeat?: readonly [number, number];
  /** Left out first when the storey is small. */
  readonly optional?: boolean;
  /** Its attached rooms may be left out and the room kept. */
  readonly detachable?: boolean;
  /** A room the storey shares, off the landing (a shared washroom, a linen store). */
  readonly shared?: boolean;
}

export interface UpperProgramme {
  readonly id: string;
  readonly weight: number;
  /** The fewest storey cells the programme is drawn for. */
  readonly minCells: number;
  /** Its weight scaled by the building's wealth (absent: 1). */
  readonly wealth?: Partial<Record<CharacterWealth, number>>;
  readonly landing: UpperLanding;
  readonly units: readonly UpperUnit[];
}

export interface UpperRow {
  readonly programmes: readonly [UpperProgramme, ...UpperProgramme[]];
  /** The top storey of a building of three storeys or more (absent: the programmes above). */
  readonly top?: readonly [UpperProgramme, ...UpperProgramme[]];
  /** A storey no programme fits: one room of this kind. */
  readonly single: ProgrammeRoom;
}

// ───────────────────────────── rooms ─────────────────────────────

const R = (
  name: string,
  kind: RoomKind,
  role: RoomRole,
  share: readonly [number, number],
  minCells: number,
  minWidth = 3,
): ProgrammeRoom => ({ name, kind, role, share, minCells, minWidth, doorway: "door" });

const LANDING: UpperLanding = {
  name: "Landing",
  share: [0.12, 0.2],
  minCells: 1,
  minWidth: 1,
  doorway: "open",
};
const GUEST = R("Guest room", "bedroom", "private", [0.15, 0.22], 9);
const KEEPER = R("Keeper's bedroom", "bedroom", "private", [0.18, 0.26], 9);
const OWNER = R("Owner's bedroom", "bedroom", "private", [0.28, 0.38], 9);
const BEDROOM = R("Bedroom", "bedroom", "private", [0.25, 0.35], 9);
const SMALL = R("Small bedroom", "bedroom", "private", [0.15, 0.22], 6, 2);
const WASH = R("Washroom", "washroom", "service", [0.06, 0.1], 4, 2);
const LINEN = R("Linen store", "storeroom", "service", [0.04, 0.07], 4, 2);
const STORE = R("Store room", "storeroom", "service", [0.1, 0.16], 4, 2);
const PARLOUR = R("Parlour", "lounge", "private", [0.25, 0.35], 9);
const STUDY = R("Study", "study", "private", [0.2, 0.3], 6);
const OFFICE = R("Office", "study", "private", [0.2, 0.3], 9);
const RECORDS = R("Records archive", "library", "service", [0.2, 0.3], 6, 2);
const KITCHEN = R("Kitchen", "kitchen", "service", [0.22, 0.3], 6);
// (kinds that are large by nature state their ordinary largest size; the rest are gen/buildingProgramme.ts
// `ordinaryCells`, three times their fewest cells)
const LABORATORY = { ...R("Laboratory", "laboratory", "private", [0.4, 0.55], 9), maxCells: 36 };
const BUNKROOM = R("Bunkroom", "barracks", "private", [0.4, 0.6], 12);
const ARMOURY = R("Armoury", "armoury", "service", [0.2, 0.3], 6, 2);
const COMMAND = { ...R("Command room", "command", "private", [0.5, 0.7], 9), maxCells: 36 };
const LIBRARY = { ...R("Library", "library", "private", [0.35, 0.5], 9), maxCells: 36 };
const WARD = { ...R("Ward", "ward", "private", [0.45, 0.6], 12), maxCells: 48 };
const HAY = { ...R("Hay store", "storeroom", "private", [0.6, 0.8], 6, 2), maxCells: 30 };

const P = (
  id: string,
  weight: number,
  minCells: number,
  units: readonly UpperUnit[],
  wealth?: UpperProgramme["wealth"],
): UpperProgramme => ({ id, weight, minCells, landing: LANDING, units, ...(wealth ? { wealth } : {}) });

// ───────────────────────────── the table ─────────────────────────────

/** The upper kinds: the ground kinds' rows (some shared) and the rows only an upper storey has. */
export type UpperKind =
  | "inn"
  | "shop"
  | "dwelling"
  | "office"
  | "apartments"
  | "laboratory"
  | "guard"
  | "sacred"
  | "barn"
  | "infirmary";

/** First guesses (design 09 §1.2), at least two programmes a row; every name classifies as its kind. */
export const UPPER_PROGRAMMES: Readonly<Record<UpperKind, UpperRow>> = {
  inn: {
    programmes: [
      P(
        "inn-suites",
        1,
        48,
        [
          { room: GUEST, attached: [WASH], repeat: [2, 6], detachable: true },
          { room: LINEN, shared: true, optional: true },
        ],
        { poor: 0, modest: 0.5, wealthy: 2, lavish: 3 },
      ),
      P("inn-guest-rooms", 2, 36, [
        { room: GUEST, repeat: [2, 8] },
        { room: WASH, shared: true },
        { room: LINEN, shared: true, optional: true },
      ]),
      P("inn-keeper", 1, 30, [
        { room: GUEST, repeat: [1, 6] },
        { room: KEEPER, attached: [WASH], detachable: true },
      ]),
      P("inn-small", 1, 20, [
        { room: GUEST, repeat: [1, 2] },
        { room: WASH, shared: true },
      ]),
      P(
        "inn-bunkroom",
        1,
        20,
        [
          { room: BUNKROOM, repeat: [1, 3] },
          { room: WASH, shared: true },
        ],
        {
          poor: 3,
          wealthy: 0.3,
          lavish: 0,
        },
      ),
    ],
    single: GUEST,
  },
  shop: {
    programmes: [
      P("shop-owner", 2, 24, [
        { room: OWNER, attached: [WASH], detachable: true },
        { room: SMALL, optional: true, repeat: [1, 3] },
        { room: STORE, shared: true },
      ]),
      P("shop-parlour", 1, 28, [
        { room: BEDROOM, repeat: [1, 3] },
        { room: PARLOUR },
        { room: WASH, shared: true },
      ]),
    ],
    single: BEDROOM,
  },
  dwelling: {
    programmes: [
      P("house-family", 2, 24, [
        { room: OWNER },
        { room: SMALL, repeat: [1, 3] },
        { room: WASH, shared: true },
      ]),
      P("house-study", 1, 24, [
        { room: BEDROOM, repeat: [1, 3] },
        { room: STUDY },
        { room: LINEN, shared: true },
      ]),
    ],
    single: BEDROOM,
  },
  office: {
    programmes: [
      P("offices", 2, 24, [
        { room: OFFICE, repeat: [2, 6] },
        { room: WASH, shared: true },
      ]),
      P("office-records", 1, 18, [{ room: OFFICE, repeat: [1, 4] }, { room: RECORDS }]),
    ],
    top: [P("office-records-top", 1, 18, [{ room: OFFICE, repeat: [1, 4] }, { room: RECORDS }])],
    single: OFFICE,
  },
  apartments: {
    // a flat is a unit: its kitchen off the landing, its bedroom (and washroom) entered through it
    programmes: [
      P("flats", 2, 30, [
        { room: KITCHEN, attached: [BEDROOM], repeat: [1, 4] },
        { room: WASH, shared: true },
      ]),
      P("flats-own-washrooms", 1, 40, [{ room: KITCHEN, attached: [BEDROOM, WASH], repeat: [1, 3] }]),
    ],
    single: BEDROOM,
  },
  laboratory: {
    programmes: [
      P("laboratory-store", 2, 20, [
        { room: LABORATORY },
        { room: STUDY, optional: true, repeat: [1, 2] },
        { room: STORE, shared: true },
      ]),
      P("laboratory-study", 1, 30, [
        { room: LABORATORY },
        { room: STUDY, repeat: [1, 2] },
        { room: WASH, shared: true },
      ]),
    ],
    single: LABORATORY,
  },
  guard: {
    programmes: [
      P("bunkroom-armoury", 2, 24, [{ room: BUNKROOM, repeat: [1, 4] }, { room: ARMOURY }]),
      P("bunkroom-store", 1, 30, [
        { room: BUNKROOM, repeat: [1, 4] },
        { room: STORE, shared: true },
        { room: WASH, shared: true },
      ]),
    ],
    top: [
      P("command", 1, 12, [{ room: COMMAND }, { room: ARMOURY, optional: true, repeat: [1, 3] }]),
      P("command-armoury", 1, 24, [{ room: COMMAND }, { room: ARMOURY, repeat: [1, 3] }]),
    ],
    single: BUNKROOM,
  },
  sacred: {
    programmes: [
      P("study-bedroom", 2, 24, [{ room: STUDY }, { room: BEDROOM, repeat: [1, 4] }]),
      P("library-bedroom", 1, 30, [
        { room: LIBRARY },
        { room: BEDROOM, attached: [WASH], detachable: true, repeat: [1, 3] },
      ]),
    ],
    top: [
      P("library-top", 1, 12, [{ room: LIBRARY }, { room: STUDY, optional: true, repeat: [1, 3] }]),
      P("study-top", 1, 9, [{ room: STUDY, repeat: [1, 3] }]),
    ],
    single: STUDY,
  },
  barn: {
    programmes: [
      P("hay-store", 2, 9, [{ room: HAY, repeat: [1, 4] }]),
      P("hay-store-bedroom", 1, 24, [{ room: HAY, repeat: [1, 3] }, { room: SMALL }]),
    ],
    single: HAY,
  },
  infirmary: {
    programmes: [
      P("ward-study", 2, 30, [{ room: WARD, repeat: [1, 3] }, { room: STUDY }]),
      P("ward-store", 1, 30, [
        { room: WARD, repeat: [1, 3] },
        { room: STORE, shared: true },
        { room: WASH, shared: true },
      ]),
    ],
    single: WARD,
  },
};

/** Words only an upper storey reads, tried before the ground kinds at each step of the building's words. */
const UPPER_ONLY: ReadonlyArray<readonly [UpperKind, RegExp]> = [
  [
    "office",
    /\b(offices?|banks?|town ?halls?|guild ?halls?|counting ?houses?|courthouses?|chancer(y|ies)|bureaus?|ministr(y|ies)|council ?houses?)\b/,
  ],
  ["apartments", /\b(apartments?|tenements?|flats|lodging ?houses?|boarding ?houses?|rooming ?houses?)\b/],
  ["laboratory", /\b(laborator(y|ies)|alchemists?|alchemy)\b/],
];

/** The upper row a ground kind takes (a kind not listed repeats its own ground storey's private side). */
const FROM_GROUND: Readonly<Partial<Record<BuildingKind, UpperKind>>> = {
  inn: "inn",
  workshop: "shop",
  shop: "shop",
  dwelling: "dwelling",
  guard: "guard",
  sacred: "sacred",
  stable: "barn",
  barn: "barn",
  infirmary: "infirmary",
};

/**
 * The row a building's upper storeys take: its words read in the ground storey's order (use, name and tags, notes, a
 * shopfront, style), each step trying the upper-only words and then the ground kinds; then the ground kind's row, or a
 * row repeating that kind's own ground storey's private side.
 */
export function upperRow(w: BuildingKindWords): { kind: string; row: UpperRow } {
  const lower = (s: string | undefined): string => (s ?? "").toLowerCase();
  const steps = [
    lower(w.use),
    [w.name, ...(w.tags ?? [])].map(lower).join(" "),
    lower(w.notes).slice(0, 160),
    w.shopfront === true ? "shop" : "",
    lower(w.style),
  ];
  for (const text of steps) {
    if (text === "") continue;
    const upper = UPPER_ONLY.find(([, re]) => re.test(text));
    if (upper) return { kind: upper[0], row: UPPER_PROGRAMMES[upper[0]] };
    const ground = BUILDING_KIND_NAMES.find((k) => k !== "dwelling" && BUILDING_KINDS[k].words.test(text));
    if (ground) return groundRow(ground);
  }
  return groundRow("dwelling");
}

const groundRow = (kind: BuildingKind): { kind: string; row: UpperRow } => {
  const upper = FROM_GROUND[kind];
  return upper !== undefined
    ? { kind: upper, row: UPPER_PROGRAMMES[upper] }
    : { kind, row: derivedUpperRow(BUILDING_KINDS[kind]) };
};

/**
 * A kind with no upper row: the private and service rooms of its own ground programmes again, one programme each (a
 * room with a hearth stays downstairs); a dwelling's rows when none has any.
 */
export function derivedUpperRow(row: BuildingKindRow): UpperRow {
  const programmes = row.programmes.flatMap((p, i): UpperProgramme[] => {
    const rooms = p.rooms.filter((r) => r.role !== "public" && r.hearth !== true);
    if (rooms.length === 0) return [];
    const minCells = rooms.reduce((t, r) => t + r.minCells, 0) + 4;
    return [
      P(
        `${p.id}-upstairs-${String(i)}`,
        p.weight,
        minCells,
        // (a private room may repeat, so a large storey is several rooms, not one)
        rooms.map((r) =>
          r.role === "service" ? { room: r, shared: true } : { room: r, repeat: [1, 3] as const },
        ),
      ),
    ];
  });
  const [first, ...rest] = programmes;
  if (first === undefined) return UPPER_PROGRAMMES.dwelling;
  return { programmes: [first, ...rest], single: first.units[0]?.room ?? BEDROOM };
}

/**
 * The programmes a storey may take, in a weighted draw order (`u`: draws in [0, 1), one per pick): those its cells hold,
 * of the row's top programmes for the top storey of a building of three or more, each weight scaled by the wealth.
 */
export function upperProgrammes(
  row: UpperRow,
  cells: number,
  top: boolean,
  wealth: CharacterWealth | undefined,
  u: () => number,
): UpperProgramme[] {
  const held = (top && row.top ? row.top : row.programmes)
    .map((p) => ({ p, w: p.weight * (wealth !== undefined ? (p.wealth?.[wealth] ?? 1) : 1) }))
    .filter((x) => x.w > 0 && cells >= x.p.minCells);
  // those whose rooms at their ordinary largest fill the storey (but for a landing's share) first: a programme too few
  // rooms for the storey would lay rooms past their size (the layout weighs that down; this keeps it from being drawn)
  const fills = (p: UpperProgramme): boolean => capacity(p) >= (1 - LANDING_ALLOWANCE) * cells;
  const out: UpperProgramme[] = [];
  for (const group of [held.filter((x) => fills(x.p)), held.filter((x) => !fills(x.p))])
    drawInto(out, group, u);
  return out;
}

/** The share of a storey a landing may take before the programme counts as too small for the storey. */
const LANDING_ALLOWANCE = 0.3;

/**
 * The programme as a storey of `cells` lays it: where its rooms at their ordinary largest do not fill the storey (but
 * for a landing's share), its repeatable unit (the one repeated most; else its first unit) repeats up to what the
 * storey holds, so a big storey is more rooms of an ordinary size, never a few vast ones.
 */
export function filledFor(p: UpperProgramme, cells: number): UpperProgramme {
  const short = (1 - LANDING_ALLOWANCE) * cells - capacity(p);
  if (short <= 0) return p;
  const own = p.units.map((u, i) => ({ u, i })).filter((x) => x.u.shared !== true);
  const pick = own.reduce<(typeof own)[number] | undefined>(
    (best, x) => (best === undefined || (x.u.repeat?.[1] ?? 1) > (best.u.repeat?.[1] ?? 1) ? x : best),
    undefined,
  );
  if (pick === undefined) return p;
  const per = ordinaryCells(pick.u.room) + (pick.u.attached ?? []).reduce((s, a) => s + ordinaryCells(a), 0);
  const most = (pick.u.repeat?.[1] ?? 1) + Math.ceil(short / per);
  return {
    ...p,
    units: p.units.map((u, i) => (i === pick.i ? { ...u, repeat: [u.repeat?.[0] ?? 1, most] as const } : u)),
  };
}

/** The most floor a programme's rooms take at their ordinary largest, every repeated unit at its most. */
export function capacity(p: UpperProgramme): number {
  return p.units.reduce(
    (t, u) =>
      t +
      (u.repeat?.[1] ?? 1) *
        (ordinaryCells(u.room) + (u.attached ?? []).reduce((s, a) => s + ordinaryCells(a), 0)),
    0,
  );
}

/** Appends `list` to `out` in a weighted draw order. */
function drawInto(
  out: UpperProgramme[],
  list: Array<{ p: UpperProgramme; w: number }>,
  u: () => number,
): void {
  while (list.length > 0) {
    const total = list.reduce((s, x) => s + x.w, 0);
    let r = u() * total;
    let k = 0;
    for (; k < list.length - 1; k++) {
      r -= (list[k] as (typeof list)[number]).w;
      if (r < 0) break;
    }
    out.push((list.splice(k, 1)[0] as (typeof list)[number]).p);
  }
}
