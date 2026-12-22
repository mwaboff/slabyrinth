import { useId, useRef, useState } from "react";
import { tidyName } from "../../shared/mapName";
import { Icon } from "./Icon";

/** The longest name the field takes. */
const NAME_MAX = 60;

/**
 * On a card at the window's edge the reason would come up out of sight: scrolls the page the card is on as far as it
 * takes. (Not scrollIntoView: in a window smaller than the app it moves the whole app, title bar and all.)
 */
function intoView(el: HTMLElement | null): void {
  let page = el?.parentElement ?? null;
  while (page && !/auto|scroll/.test(getComputedStyle(page).overflowY)) page = page.parentElement;
  if (!el || !page) return;
  const edge = Math.min(page.getBoundingClientRect().bottom, window.innerHeight);
  page.scrollTop += Math.max(0, el.getBoundingClientRect().bottom - edge);
}

/**
 * The field a map's name is typed in (title bar, Home's cards). Enter, or leaving the field, saves the name; Escape,
 * and a name left empty or unchanged, keep the old one. A name the map can't have leaves the field open with what was
 * typed and the reason under it, read out as it appears, until the GM types on.
 */
export function MapNameField({
  name,
  save,
  onDone,
}: {
  name: string;
  /** Resolves to what stands in the way of the name, or null once the map has it. */
  save: (name: string) => Promise<string | null>;
  onDone: () => void;
}) {
  const [value, setValue] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // One save at a time, and none once the field is done: Enter and the blur that follows it are one.
  const settled = useRef(false);
  const problemId = useId();
  const close = () => {
    settled.current = true;
    onDone();
  };
  const finish = async () => {
    const wanted = tidyName(value).slice(0, NAME_MAX);
    if (wanted === "" || wanted === name) {
      close();
      return;
    }
    settled.current = true;
    setProblem(null);
    setSaving(true);
    const refused = await save(wanted);
    if (refused === null) {
      onDone();
      return;
    }
    settled.current = false;
    setSaving(false);
    setProblem(refused);
  };
  return (
    <div className="mapname">
      <input
        className="input"
        aria-label="Map name"
        aria-invalid={problem !== null}
        aria-describedby={problem !== null ? problemId : undefined}
        value={value}
        maxLength={NAME_MAX}
        readOnly={saving}
        autoFocus
        onChange={(e) => {
          setValue(e.target.value);
          setProblem(null);
        }}
        onBlur={() => {
          // (what is under the field already says why this name can't be had)
          if (!settled.current && problem === null) void finish();
        }}
        onKeyDown={(e) => {
          if (settled.current) return;
          if (e.key === "Enter") void finish();
          else if (e.key === "Escape") close();
        }}
      />
      {problem !== null && (
        <p ref={intoView} id={problemId} className="mapname__problem" role="alert">
          <Icon name="error" size="sm" />
          <span>{problem}</span>
        </p>
      )}
    </div>
  );
}
