import { describe, expect, it } from "vitest";
import type { ProviderErrorInfo } from "../../main/agent/provider/types";
import { keyErrorText } from "../features/setup/Setup";
import { refusedWords } from "./refusedWords";

const refusal = (httpStatus: number | undefined, message: string): ProviderErrorInfo => ({
  kind: "permission",
  retryable: false,
  message,
  ...(httpStatus === undefined ? {} : { httpStatus }),
});
const UNTIL = "You will regain access on 2027-01-01 at 00:00 UTC.";

describe("what is said when Anthropic turns a request down", () => {
  it("a limit the user set, and the account's monthly cap: which it is, when it ends, what to do", () => {
    expect(refusedWords(refusal(400, `You have reached your specified API usage limits. ${UNTIL}`))).toEqual({
      title: "You've reached the spending limit set in your Anthropic account.",
      body: "Requests work again on 2027-01-01 at 00:00 UTC. To go on sooner, raise or remove the limit in the Anthropic Console.",
    });
    expect(refusedWords(refusal(429, `You have reached your API usage limits: x. ${UNTIL}`))).toEqual({
      title: "Your Anthropic account has reached its monthly spending cap.",
      body: "Requests work again on 2027-01-01 at 00:00 UTC. To go on sooner, ask for a higher limit in the Anthropic Console.",
    });
    // no date in the message: none is made up
    expect(refusedWords(refusal(429, "You have reached your API usage limits."))?.body).toMatch(
      /^Requests work again when the limit starts anew\./,
    );
  });

  it("no amount of money is shown", () => {
    for (const status of [400, 429, 402]) {
      const w = refusedWords(refusal(status, `Your limit of $100 is reached. ${UNTIL}`));
      expect(`${w?.title} ${w?.body}`).not.toMatch(/\$|100/);
    }
  });

  it("a key without permission is not told its credit ran out", () => {
    const w = refusedWords(refusal(403, "This key may not use that model."));
    expect(w).toEqual({
      title: "Your API key doesn't have permission for this request.",
      body: 'Anthropic says: "This key may not use that model." Switch model, or check the key\'s access in the Anthropic Console.',
    });
    expect(`${w?.title} ${w?.body}`).not.toMatch(/credit|billing/i);
  });

  it("a case it doesn't know is said in Anthropic's own words, cut when they are long", () => {
    const own = { title: "Anthropic refused the request.", body: 'Anthropic says: "Something new."' };
    expect(refusedWords(refusal(451, "Something new."))).toEqual(own);
    expect(
      refusedWords({ kind: "invalid_request", retryable: false, httpStatus: 400, message: "Something new." }),
    ).toEqual(own);
    expect(refusedWords(refusal(451, "x".repeat(5000)))?.body.length).toBeLessThan(400);
  });

  it("words without a status may be ours: they are not called Anthropic's", () => {
    expect(refusedWords(refusal(undefined, "The answer gave no reason."))).toEqual({
      title: "The request was refused.",
      body: "The answer gave no reason.",
    });
  });

  it("other failures are not refusals", () => {
    expect(refusedWords({ kind: "overloaded", retryable: true, message: "x" })).toBeNull();
    expect(refusedWords({ kind: "rate_limit", retryable: true, httpStatus: 429, message: "x" })).toBeNull();
  });

  it("the key check in Setup and Settings says the same", () => {
    expect(keyErrorText(refusal(402, "Pay up."))).toBe(
      "There's a billing problem with your Anthropic account. Check your payment details and credit in the Anthropic Console.",
    );
  });
});
