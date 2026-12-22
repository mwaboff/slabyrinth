// Vitest setup for renderer (jsdom) tests.
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom lays nothing out, so it has nothing to scroll
Element.prototype.scrollIntoView = function scrollIntoView(): void {};

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset["slabyrinthReady"];
});
