// What Claude Code should know when Zira's server connects: a first-use welcome and the defaults saved
// in the plugin settings. The server sends it with its instructions. It used to be a SessionStart
// command hook, but a hook needs a shell that exists on every computer, and Windows without Git has no
// sh: every new session there showed an error (docs/plugin-install-without-git-node.md).
// Claude Code only: other hosts do not set CLAUDE_PLUGIN_DATA.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const clean = value => (typeof value === "string" ? value : "").replace(/[\u0000-\u001f\u007f"]/g, " ").trim().slice(0, 100);
const marker = env => join(env.CLAUDE_PLUGIN_DATA, "onboarding.json");

// Claude Code keeps plugin options in the user's settings, under the plugin's ID.
function savedOptions(env) {
  try {
    const settings = JSON.parse(readFileSync(join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json"), "utf8"));
    return Object.entries(settings.pluginConfigs ?? {}).find(([id]) => id.split("@")[0] === "zira")?.[1]?.options ?? {};
  } catch { return {}; }
}

export function sessionContext({ env = process.env } = {}) {
  if (!env.CLAUDE_PLUGIN_DATA) return "";
  const context = [];
  if (!existsSync(marker(env)))
    context.push(
      "Zira was just installed and the user has not used it yet. Once in this conversation, offer the zira:getting-started skill in one sentence " +
        "(choose what matters, sign in and try one useful action); if they asked for something, do that first. " +
        "Also tell them once where to find Zira next time: in the Claude app, the Code tab with a new Local session, not Chat or Cowork; in a terminal, Claude Code as usual.",
    );
  const options = savedOptions(env), company = clean(options.default_company), site = clean(options.default_site);
  if (company || site)
    context.push(
      `Saved Zira defaults from the plugin settings: company "${company || "not set"}", site "${site || "not set"}". ` +
        "When a Zira skill needs a company or site the user has not named, resolve these names through authorized discovery, " +
        "use them when exactly one record matches and say which one you are using; otherwise ask. They are preferences, not authorization. " +
        "Account-scoped shared defaults (references/preferences.md) take precedence over them; empty shared defaults stay cleared.",
    );
  return context.join(" ");
}

// Zira was used, or a real session is open: the welcome is done. A quick check such as
// `claude mcp list` right after the installation must not use it up.
export function welcomed({ env = process.env, now = new Date() } = {}) {
  try {
    if (!env.CLAUDE_PLUGIN_DATA || existsSync(marker(env))) return;
    mkdirSync(env.CLAUDE_PLUGIN_DATA, { recursive: true });
    writeFileSync(marker(env), JSON.stringify({ welcomedAt: now.toISOString() }) + "\n");
  } catch { /* a welcome is never worth an error */ }
}
