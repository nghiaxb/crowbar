// Claude Code's hook for a prompt the user sends and for a skill that was loaded: see lib/answers.ts.
import { onEvent } from "../lib/answers.ts";
import { isOn } from "../lib/settings.ts";
import { onInput } from "../lib/stdin.ts";

// A failure ends in silence: the prompt goes through as if nothing was remembered.
onInput((raw) => {
  const reply = isOn("remember_answers") ? onEvent(JSON.parse(raw)) : null;
  return reply && JSON.stringify(reply);
});
