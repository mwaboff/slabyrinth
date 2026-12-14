/**
 * The limit cards (design 4.3): Claude changed the map, or the things it builds from pieces, as many times as Settings
 * › AI allows for one message and wanted to go on, so the app stopped between steps (every change is kept) and asks.
 * "Keep going" grants another allowance of the same size, of the budget the turn stopped on; "That's enough" closes the
 * card and hands the GM the composer. The count and the cost run from the GM's own message, across earlier "Keep
 * going"s (chatStore.carried); a turn's versions are counted by what they changed (changeCounts).
 */
import { useState } from "react";
import { agentSettings, turnLimits } from "../../../shared/agentSettings";
import { useApp } from "../../stores/app";
import { useChat } from "../../stores/chat";
import { addCosts, type TurnState } from "../../stores/chatReducer";
import { useSettings } from "../../stores/settings";
import { money } from "../../lib/format";
import { Icon } from "../../ui/Icon";
import { useChangeCounts } from "../../stores/changeCounts";

/** "once", "twice", "4 times". */
export function timesWord(n: number): string {
  return n === 1 ? "once" : n === 2 ? "twice" : `${n} times`;
}

/** The words of each card (the map's as before; built pieces' signed, 02-contract-text §6). */
const CARD = {
  map: {
    what: (n: number) =>
      `Claude has changed the map ${timesWord(n)} for this message and wants to keep going.`,
    setting: "Settings › AI › Map changes per message",
  },
  assembly: {
    what: (n: number) =>
      `Claude has changed its built pieces ${timesWord(n)} for this message and wants to keep going.`,
    setting: "Settings › AI › Changes to built pieces per message",
  },
} as const;

export function RevisionLimitCard({ turn }: { turn: TurnState }) {
  const [closed, setClosed] = useState(false);
  const carried = useChat((s) => s.carried);
  const inFlight = useChat((s) => s.inFlight);
  const budget = turn.stopReason === "assembly_limit" ? "assembly" : "map";
  const allowance = useSettings((s) =>
    budget === "assembly"
      ? turnLimits(s.settings).assemblyRevisions
      : agentSettings(s.settings).maxRevisionsPerTurn,
  );
  const counts = useChangeCounts(turn.newVersions);
  if (closed || (turn.stopReason !== "revision_limit" && turn.stopReason !== "assembly_limit")) return null;
  // (the card waits for its versions to be read: it never says a count it does not know)
  if (counts === null) return null;
  const changes =
    budget === "assembly"
      ? (carried?.assemblyChanges ?? 0) + counts.assembly
      : (carried?.changes ?? 0) + counts.map;
  const cost = addCosts(carried?.cost, turn.turnCost);
  return (
    <div className="msg-ai">
      <span aria-hidden="true" />
      <div className="card limitcard" role="status" aria-label="Claude is waiting for you">
        <div className="upd__h">
          <Icon name="info" className="limitcard__icon" />
          <span className="upd__t">{CARD[budget].what(changes)}</span>
        </div>
        <p className="limitcard__body">
          {cost !== null && `This message has cost about ${money(cost.amount)} so far. `}
          Every change so far is kept.
        </p>
        <div className="card-actions">
          <button
            className="btn btn--sm"
            disabled={inFlight}
            onClick={() => void useChat.getState().continueTurn(allowance, budget)}
          >
            Keep going (up to {allowance} more change{allowance === 1 ? "" : "s"})
          </button>
          <button
            className="btn btn--sm"
            onClick={() => {
              setClosed(true);
              useChat.getState().focusComposer();
            }}
          >
            That&apos;s enough
          </button>
          <button
            className="btn btn--sm btn--link limitcard__settings"
            title={CARD[budget].setting}
            onClick={() => {
              useApp.getState().openSettings("ai");
            }}
          >
            Change the limit…
          </button>
        </div>
      </div>
    </div>
  );
}
