// Generated from hooks/remember-answers.ts by scripts/build.js. Edit that file, then run the script.
// Claude Code's hook for a prompt the user sends and for a skill that was loaded: see lib/answers.ts.
import { onEvent } from "./answers.mjs";
import { isOn } from "./settings.mjs";
import { onInput } from "./stdin.mjs";

// A failure ends in silence: the prompt goes through as if nothing was remembered.
onInput((raw) => {
  const reply = isOn("remember_answers") ? onEvent(JSON.parse(raw)) : null;
  return reply && JSON.stringify(reply);
});
