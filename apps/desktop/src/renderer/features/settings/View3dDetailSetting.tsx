/**
 * Settings › AI › "3D detail" (AppSettings.ui.view3dDetail): how much of a map the 3D tab draws as real shapes. An
 * open 3D tab follows at once. What each choice draws: features/view3d/engine/detail.ts.
 */
import { VIEW3D_DETAILS, view3dDetail, type View3dDetail } from "../../../shared/view3dDetail";
import type { AppSettings } from "../../../shared/project";
import { useSettings } from "../../stores/settings";

const DETAIL: Record<View3dDetail, { label: string; note: string }> = {
  auto: {
    label: "Automatic",
    note: "As much as your graphics card draws smoothly. If turning a map gets slow, it draws less by itself.",
  },
  high: {
    label: "High",
    note: "Every piece in its real shape, near and far. Large maps need a strong graphics card.",
  },
  medium: { label: "Medium", note: "Real shapes near you, lighter copies of them far away." },
  low: {
    label: "Low",
    note: "Real shapes near you, plain coloured blocks far away. For weaker graphics cards.",
  },
};

export function View3dDetailSetting({ s }: { s: AppSettings }) {
  const update = useSettings((x) => x.update);
  const chosen = view3dDetail(s);
  return (
    <>
      <div className="segctl segctl--fit" role="radiogroup" aria-label="3D detail">
        {VIEW3D_DETAILS.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={chosen === id}
            onClick={() => void update({ ui: { view3dDetail: id } })}
          >
            {DETAIL[id].label}
          </button>
        ))}
      </div>
      <span className="muted" role="note">
        {DETAIL[chosen].note}
      </span>
      <span className="muted">
        Only how the 3D tab draws the map: what you paste into TaleSpire and Claude&apos;s pictures stay the
        same.
      </span>
    </>
  );
}
