import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useApp } from "../stores/app";
import { MapNameField } from "./MapNameField";

const OLD = "Hearthfather Fight";
const TAKEN = 'You already have a map called "Ash Crown". Try another name.';

/** The field open on the old name; `save` answers with what stands in the way, or null. */
function openField(...answers: Array<string | null>) {
  const save = vi.fn<(name: string) => Promise<string | null>>();
  for (const a of answers) save.mockResolvedValueOnce(a);
  save.mockResolvedValue(null);
  const onDone = vi.fn();
  render(<MapNameField name={OLD} save={save} onDone={onDone} />);
  return { save, onDone, input: screen.getByRole("textbox", { name: "Map name" }) };
}

async function retype(input: HTMLElement, text: string): Promise<void> {
  await userEvent.clear(input);
  await userEvent.type(input, text);
}

describe("MapNameField", () => {
  it("leaving the field saves a changed name, tidied", async () => {
    const { save, onDone, input } = openField();
    await retype(input, "  Ash   Crown ");
    await userEvent.click(document.body);
    expect(save.mock.calls).toEqual([["Ash Crown"]]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Enter saves once, also when the field is left before the answer is there", async () => {
    let answer: (v: string | null) => void = () => undefined;
    const { save, onDone, input } = openField();
    save.mockReset().mockReturnValue(new Promise((r) => (answer = r)));
    await retype(input, "Ash Crown{Enter}");
    // what is typed or pressed meanwhile can't be lost or save again
    await userEvent.type(input, "!{Enter}{Escape}");
    await userEvent.click(document.body);
    expect(input).toHaveValue("Ash Crown");
    expect(save).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    answer(null);
    await vi.waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
    });
  });

  it("Escape, an unchanged name and an empty one keep the old name", async () => {
    for (const typed of ["Ash Crown{Escape}", OLD, "   ", `${OLD}{Enter}`, "   {Enter}"]) {
      const { save, onDone, input } = openField();
      await retype(input, typed);
      await userEvent.click(document.body);
      expect(save, typed).not.toHaveBeenCalled();
      expect(onDone, typed).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it("a name longer than the field takes, or untidy, is only changed by typing", async () => {
    for (const old of [`${"The endless stair ".repeat(4)}(copy)`, "Old  Mill"]) {
      const save = vi.fn(() => Promise.resolve(null));
      const onDone = vi.fn();
      render(<MapNameField name={old} save={save} onDone={onDone} />);
      const input = screen.getByRole("textbox", { name: "Map name" });
      await userEvent.click(input);
      await userEvent.click(document.body);
      expect(save, old).not.toHaveBeenCalled();
      expect(onDone, old).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it("a refusal is still told when the field is gone, or goes; one the GM has dealt with is not", async () => {
    const toasts = () => useApp.getState().toasts.map((t) => [t.lead, t.body]);
    const told = [`"${OLD}" keeps its name.`, TAKEN];
    // the field goes while the name is asked for
    let answer: (v: string | null) => void = () => undefined;
    const asked = openField();
    asked.save.mockReset().mockReturnValue(new Promise((r) => (answer = r)));
    await retype(asked.input, "Ash Crown{Enter}");
    cleanup();
    expect(toasts()).toEqual([]);
    answer(TAKEN);
    await vi.waitFor(() => {
      expect(toasts()).toEqual([told]);
    });
    // the field goes with the reason under it
    useApp.setState({ toasts: [] });
    const refused = openField(TAKEN);
    await retype(refused.input, "Ash Crown{Enter}");
    await screen.findByRole("alert");
    cleanup();
    expect(toasts()).toEqual([told]);
    // Escape after the reason: nothing left to tell
    useApp.setState({ toasts: [] });
    const dropped = openField(TAKEN);
    await retype(dropped.input, "Ash Crown{Enter}");
    await screen.findByRole("alert");
    await userEvent.keyboard("{Escape}");
    cleanup();
    expect(toasts()).toEqual([]);
  });

  it("a taken name leaves the field open with what was typed and says why, until the GM types on", async () => {
    const { save, onDone, input } = openField(TAKEN);
    expect(input).toBeValid();
    await retype(input, "ash crown{Enter}");
    // read out as it appears, and again whenever the field is entered
    expect(await screen.findByRole("alert")).toHaveTextContent(TAKEN);
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(TAKEN);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("ash crown");
    // leaving it changes nothing and asks nothing: the answer is already there
    await userEvent.click(document.body);
    expect(input).not.toHaveFocus();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();

    await userEvent.type(input, " 2");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(input).toBeValid();
    await userEvent.keyboard("{Enter}");
    expect(save).toHaveBeenLastCalledWith("ash crown 2");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("a taken name also keeps the field open when it is left, and Escape goes back to the old name", async () => {
    const { save, onDone, input } = openField(TAKEN);
    await retype(input, "Ash Crown");
    await userEvent.click(document.body);
    expect(await screen.findByRole("alert")).toHaveTextContent(TAKEN);
    expect(onDone).not.toHaveBeenCalled();
    await userEvent.click(input);
    await userEvent.keyboard("{Escape}");
    expect(save).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
