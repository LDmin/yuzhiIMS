import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSkillMarkdown } from "./parse";
import { AgentSkill } from "./types";

/**
 * 从若干根目录加载技能。同名 skill 以靠前的 root 为准。
 */
export function loadSkillsFromRoots(roots: string[]): AgentSkill[] {
  const byName = new Map<string, AgentSkill>();
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (byName.has(entry.name)) continue;
      const dirPath = join(root, entry.name);
      const file = join(dirPath, "SKILL.md");
      if (!existsSync(file)) continue;
      const parsed = parseSkillMarkdown(readFileSync(file, "utf8"), entry.name, dirPath);
      if (parsed) byName.set(parsed.name, parsed);
    }
  }
  return [...byName.values()];
}
