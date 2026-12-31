// Claude Code's hook for a prompt the user sends and for a skill that was loaded: see lib/answers.ts.
import { onEvent } from "../lib/answers.ts";
import { onInput } from "../lib/stdin.ts";

// A failure ends in silence: the prompt goes through as if nothing was remembered.
onInput((raw) => {
  const reply = onEvent(JSON.parse(raw));
  return reply && JSON.stringify(reply);
});
