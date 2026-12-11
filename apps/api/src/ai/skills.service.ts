import { join } from "node:path";
import { createSkills, type AgentSkill, type SkillFilter } from "@yzhi/agent-skills";
import type { AiChannel } from "@yuzhi/shared";
import { repoRoot } from "../common/load-env";

/** 业务 skill 根目录（仅放各 skill 的 SKILL.md）；开发态回退到源码路径。 */
export const skills = createSkills({
  roots: [join(__dirname, "skills"), join(repoRoot(), "apps/api/src/ai/skills")],
  catalogIntro: "可用技能（需要时按名称遵循对应步骤）：",
  skillHeading: (name) => `## 技能：${name}`,
});

/**
 * 按对话入口过滤：未写 metadata.channel 的 skill 全入口可用；
 * 写了则必须与当前入口一致（如 admin / portal）。
 */
export function skillFilterFor(channel: AiChannel): SkillFilter {
  return (skill: AgentSkill) => {
    const ch = skill.metadata.channel?.trim();
    if (!ch) return true;
    return ch === channel;
  };
}
