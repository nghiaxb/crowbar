// Generated from lib/stdin.ts by scripts/build.js. Edit that file, then run the script.
// Runs `handle` on the event a hook gets on stdin, prints what it returns and exits. A failure prints nothing.
// On Windows a host may never close the pipe, so the event is read as soon as it is whole.
export function onInput(handle                                                                                 )       {
  let raw = "";
  let started = false;
  const exit = () => process.exit(0);
  const print = (text                           )          => (text ? process.stdout.write(text, exit) : exit());
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    raw += chunk;
    try {
      JSON.parse(raw);
    } catch {
      return;
    }
    if (started) return;
    started = true;
    Promise.resolve(raw).then(handle).then(print, exit);
  });
  process.stdin.on("end", () => started || exit());
  setTimeout(() => started || exit(), 2000);
}
