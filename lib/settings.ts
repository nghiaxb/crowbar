/** The switches in the plugin's form in Claude Code: `userConfig` in .claude-plugin/plugin.json. */
export type Setting = "report_page" | "open_page" | "remember_answers";

/** Claude Code hands a hook each setting as text. One that is missing, as in an older version, is on: the default of all three. */
export function isOn(setting: Setting, env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(false|0)$/i.test(env[`CLAUDE_PLUGIN_OPTION_${setting.toUpperCase()}`] ?? "");
}
