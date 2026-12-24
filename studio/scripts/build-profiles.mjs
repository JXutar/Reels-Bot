// Copies the content profiles (config/profiles/*.yaml) into the Worker as JSON,
// so the website writes scripts with the same rules, voice settings and banned phrases as the bot.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const settings = parse(readFileSync(join(repo, "config", "settings.yaml"), "utf8"));
const profiles = {};
for (const file of readdirSync(join(repo, "config", "profiles"))) {
  if (!file.endsWith(".yaml")) continue;
  const p = parse(readFileSync(join(repo, "config", "profiles", file), "utf8"));
  if (!(settings.active_profiles || []).includes(p.name)) continue;
  profiles[p.name] = {
    name: p.name,
    aliases: p.aliases || [],
    description: p.description || p.name,
    rules: p.rules || [],
    banned_phrases: p.banned_phrases ?? null,
    caption: p.caption || {},
    instagram: p.instagram || {},
    handle: (p.style && p.style.handle) || "",
  };
}
const out = { default_profile: settings.idea_default_profile || Object.keys(profiles)[0],
              timezone: settings.timezone || "Asia/Kuala_Lumpur", profiles };
writeFileSync(join(here, "..", "worker", "profiles.json"), JSON.stringify(out, null, 2));
console.log(`profiles.json: ${Object.keys(profiles).join(", ")}`);
