/**
 * The playful lines shown one after another while Claude is thinking. Add, change or remove any of them; the order here
 * does not matter, every run shuffles them.
 *
 * thinkingLines.test.ts holds the few rules: 26 characters at most (or a line is cut in the chat), "…" at the end, no
 * line twice, and none that sounds like work on the map ("Placing the doors…"): the app says that when it is true.
 */
export const THINKING_LINES: readonly string[] = [
  // the mapmaker's desk
  "Mapping…",
  "Planning the adventure…",
  "Unrolling the parchment…",
  "Sharpening the quill…",
  "Stirring the ink…",
  "Smoothing the creases…",
  "Dusting off the atlas…",
  "Squinting at the compass…",
  "Finding north…",
  "Following the dotted line…",
  "Here be dragons…",
  "X marks the spot…",

  // on the road
  "Gathering the party…",
  "Packing extra rope…",
  "Lacing up the boots…",
  "Asking the innkeeper…",
  "Haggling with a merchant…",
  "Tiptoeing past the ogre…",
  "Puzzling over the runes…",
  "Listening at the keyhole…",

  // in the labyrinth
  "Keeping left in the maze…",
  "Dropping breadcrumbs…",
  "Unwinding the thread…",
  "Waving at the minotaur…",

  // game night
  "Rolling for inspiration…",
  "Blowing on the dice…",
  "Doing the villain's voice…",
  "Adjusting the wizard hat…",
  "Shaking the crystal ball…",
  "Consulting the oracle…",
  "Once upon a time…",
  "Boiling the kettle…",
  "Passing the snacks…",
  "Saving you a seat…",
];
