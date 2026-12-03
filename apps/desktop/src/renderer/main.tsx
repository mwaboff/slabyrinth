// Global styles first, so component styles (imported by the components) override the primitives.
import "./styles/tokens.css";
import "./styles/base.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";

const container = document.getElementById("root");
if (container === null) throw new Error("#root element missing from index.html");

// Test builds only (`electron-vite build --mode test`): the e2e suite mounts the 3D viewer on a synthetic scene.
if (import.meta.env.MODE === "test") {
  const w = window as unknown as {
    __slabyrinthMountView3d: (side?: number, o?: { detail?: boolean }) => Promise<void>;
    __slabyrinthColourProbe: () => Promise<unknown>;
  };
  w.__slabyrinthMountView3d = (side, o) =>
    import("./features/view3d/harness").then((m) => m.mountView3dHarness(side, o));
  // the real-colour pixel probe: a hand-made coloured scene through the real WebGL2 backend
  w.__slabyrinthColourProbe = () => import("./features/view3d/harness").then((m) => m.mountColourProbe());
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
