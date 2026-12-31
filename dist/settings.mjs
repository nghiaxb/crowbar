// Generated from lib/settings.ts by scripts/build.js. Edit that file, then run the script.
/** The switches in the plugin's form in Claude Code: `userConfig` in .claude-plugin/plugin.json. */

/** Claude Code hands a hook each setting as text. One that is missing, as in an older version, is on: the default of all three. */
export function isOn(setting         , env                    = process.env)          {
  return !/^(false|0)$/i.test(env[`CLAUDE_PLUGIN_OPTION_${setting.toUpperCase()}`] ?? "");
}
