/**
 * Settings › AI's generator-8 limits (AppSettings.agent.maxAssemblyRevisionsPerTurn, maxCloseUpsPerTurn and
 * maxStepsPerTurn, 02-contract-text §1.9; labels and help lines signed): each a list whose first choice is "Automatic
 * (n)", the value derived from the GM's other settings while the field is unset (shared/agentSettings.ts turnLimits).
 * Choosing Automatic sends the whole agent group without that field (shared/settingsPatch.ts replaces a whole group).
 * Close-ups are off while Claude may take no 3D pictures, as the pictures list is while 3D is off. The help line of
 * close-ups leaves out the pieces Claude is choosing until the app draws piece sheets (engine.budgets.test.ts todo).
 */
import {
  ASSEMBLY_REVISIONS_RANGE,
  CLOSE_UPS_RANGE,
  STEPS_RANGE,
  agentSettings,
  turnLimits,
  type AgentSettings,
  type TurnLimits,
} from "../../../shared/agentSettings";
import type { AppSettings } from "../../../shared/project";
import { useSettings } from "../../stores/settings";

type Field = "maxAssemblyRevisionsPerTurn" | "maxCloseUpsPerTurn" | "maxStepsPerTurn";

/** Each row: its label (the Row's and the list's name), its range, what it derives and its help line. */
export const TURN_LIMIT_ROWS: ReadonlyArray<{
  field: Field;
  label: string;
  range: { min: number; max: number };
  derived: keyof TurnLimits;
  help: string;
}> = [
  {
    field: "maxAssemblyRevisionsPerTurn",
    label: "Changes to built pieces per message",
    range: ASSEMBLY_REVISIONS_RANGE,
    derived: "assemblyRevisions",
    help: "Changes Claude makes only to the things it builds from single pieces (a statue, a machine, an airship) and where they stand. At the limit Claude asks you before going on; every change is kept. Automatic is 4 for each map change, at most 16.",
  },
  {
    field: "maxCloseUpsPerTurn",
    label: "Close-ups per message",
    range: CLOSE_UPS_RANGE,
    derived: "closeUps",
    help: "Close-up pictures of the things Claude builds from pieces, counted apart from the map's 3D pictures; at most 4 of any one design. When they run out, Claude goes on without them. None while Claude may take no 3D pictures. Automatic is twice your 3D pictures, at most 12.",
  },
  {
    field: "maxStepsPerTurn",
    label: "Steps per message",
    range: STEPS_RANGE,
    derived: "steps",
    help: "A step is one reply from Claude with the tools it uses in it, including the reminders the app sends. At the limit Claude pauses; send a message to keep going. Conversations started in an earlier version of Slabyrinth stop at 24.",
  },
];

const AUTOMATIC = "automatic";

/** The group without `field`: what the limit is while it is unset. */
function without(group: AgentSettings, field: Field): AgentSettings {
  const { maxAssemblyRevisionsPerTurn, maxCloseUpsPerTurn, maxStepsPerTurn, ...required } = group;
  const kept = { maxAssemblyRevisionsPerTurn, maxCloseUpsPerTurn, maxStepsPerTurn };
  return {
    ...required,
    ...(field !== "maxAssemblyRevisionsPerTurn" && kept.maxAssemblyRevisionsPerTurn !== undefined
      ? { maxAssemblyRevisionsPerTurn: kept.maxAssemblyRevisionsPerTurn }
      : {}),
    ...(field !== "maxCloseUpsPerTurn" && kept.maxCloseUpsPerTurn !== undefined
      ? { maxCloseUpsPerTurn: kept.maxCloseUpsPerTurn }
      : {}),
    ...(field !== "maxStepsPerTurn" && kept.maxStepsPerTurn !== undefined
      ? { maxStepsPerTurn: kept.maxStepsPerTurn }
      : {}),
  };
}

export function TurnLimitSetting({ s, row }: { s: AppSettings; row: (typeof TURN_LIMIT_ROWS)[number] }) {
  const update = useSettings((x) => x.update);
  const group = agentSettings(s);
  const set = group[row.field];
  const automatic = turnLimits({ agent: without(group, row.field) })[row.derived];
  // close-ups: none while Claude may take no 3D pictures
  const off = row.field === "maxCloseUpsPerTurn" && turnLimits(s).pictures <= 0;
  const id = `turnlimit-${row.field}`;
  return (
    <div className="revlimit">
      <select
        className="select"
        aria-label={row.label}
        aria-describedby={`${id}-help`}
        value={set === undefined ? AUTOMATIC : String(set)}
        disabled={off}
        onChange={(e) => {
          const v = e.target.value;
          if (v === AUTOMATIC) {
            if (set !== undefined) void update({ agent: without(group, row.field) });
            return;
          }
          const n = Number(v);
          if (n !== set) void update({ agent: { ...group, [row.field]: n } });
        }}
      >
        <option value={AUTOMATIC}>Automatic ({automatic})</option>
        {Array.from({ length: row.range.max - row.range.min + 1 }, (_, i) => row.range.min + i).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <small id={`${id}-help`} className="muted">
        {row.help}
      </small>
    </div>
  );
}
