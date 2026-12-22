/**
 * What the chat says when Anthropic turns a request down: from the error as Anthropic's docs describe it (provider/
 * anthropic/errors.ts names the pages), through main's real engine, to the card in the window (liveApp.ts).
 */
import { APIError } from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { mapAnthropicError } from "../main/agent/provider/anthropic/errors";
import { Thread } from "../renderer/features/chat/Thread";
import { liveApp, type LiveApp } from "./liveApp";

let app: LiveApp | null = null;
afterEach(async () => {
  cleanup();
  await app?.close();
  app = null;
});

/**
 * The card after `status` with this error (null: a page instead of Anthropic's JSON), asked `times` (more than one: main
 * tries again by itself).
 */
async function card(
  status: number,
  error: { type: string; message: string; details?: { error_code: string } } | null,
  times = 1,
): Promise<{ text: string; buttons: string[] }> {
  const info = mapAnthropicError(
    error === null
      ? APIError.generate(status, undefined, "<html>Forbidden</html>", new Headers())
      : APIError.generate(status, { type: "error", error }, undefined, new Headers()),
  );
  app = await liveApp(Array.from({ length: times }, () => ({ kind: "error" as const, info })));
  render(<Thread />);
  await app.run("An inn");
  expect(app.requests).toHaveLength(times);
  const alert = screen.getByRole("alert");
  return {
    text: alert.textContent,
    buttons: within(alert)
      .getAllByRole("button")
      .map((b) => b.textContent),
  };
}
const UNTIL = "You will regain access on 2027-01-01 at 00:00 UTC.";

describe("a request Anthropic turns down", () => {
  it("the account's monthly cap is not 'busy', and is not tried again", async () => {
    const c = await card(429, {
      type: "rate_limit_error",
      message: `You have reached your API usage limits: the monthly limit. ${UNTIL}`,
      details: { error_code: "enforced_spend_limit_reached" },
    });
    expect(c.text).toContain(
      "Your Anthropic account has reached its monthly spending cap.Requests work again on 2027-01-01 at 00:00 UTC.",
    );
    expect(c.text).not.toMatch(/busy|minute/);
    expect(c.buttons.join()).toContain("Console");
  });

  it("the user's own limit is named", async () => {
    const c = await card(400, {
      type: "invalid_request_error",
      message: `You have reached your specified API usage limits. ${UNTIL}`,
    });
    expect(c.text).toContain("You've reached the spending limit set in your Anthropic account.");
    expect(c.text).toContain("raise or remove the limit in the Anthropic Console");
  });

  it("a model the key may not use has nothing to do with credit", async () => {
    const c = await card(403, { type: "permission_error", message: "Your key can't use this model." });
    expect(c.text).toContain("Your API key doesn't have permission for this request.");
    expect(c.text).toContain('Anthropic says: "Your key can\'t use this model."');
    expect(c.text).not.toMatch(/credit/);
  });

  it("an unknown refusal is said in Anthropic's own words", async () => {
    const c = await card(400, { type: "invalid_request_error", message: "Something <b>new</b>." });
    expect(c.text).toContain('Anthropic refused the request.Anthropic says: "Something <b>new</b>."');
  });

  it("a refusal without a word from Anthropic (a proxy's page) is not called Anthropic's, nor the key's fault", async () => {
    const c = await card(403, null);
    expect(c.text).toContain(
      "The request was refused.The answer gave no reason (HTTP 403). A proxy, VPN or security program between you and Anthropic may have blocked the request. Check your connection, then try again.",
    );
    expect(c.text).not.toMatch(/Anthropic says|API key|<html>/);
  });

  it("too much in a short time (requests or tokens) passes by itself, and is said so when it doesn't", async () => {
    const c = await card(
      429,
      { type: "rate_limit_error", message: "This would exceed your input tokens per minute." },
      4,
    );
    expect(c.text).toContain("Your Anthropic account sent too much in a short time.");
    expect(c.text).toContain("Try again in a minute, or switch model.");
  });
});
