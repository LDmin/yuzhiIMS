import { composeSystemWithSkills, matchSkills, skillCatalogText } from "./compose";
import { loadSkillsFromRoots } from "./load-roots";
import { AgentSkill, CreateSkillsOptions, SkillFilter, Skills } from "./types";

/**
 * 创建技能加载器。日常只需 `compose`。
 *
 * @example
 * ```ts
 * const skills = createSkills({ roots: "/path/to/skills" });
 * const system = skills.compose(basePrompt, userMessage, (skill) => {
 *   const ch = skill.metadata.channel;
 *   return !ch || ch === "admin";
 * });
 * ```
 */
export function createSkills(options: CreateSkillsOptions): Skills {
  const roots = normalizeRoots(options.roots);
  const useCache = options.cache !== false;
  let cached: AgentSkill[] | null = null;

  const load = (): AgentSkill[] => {
    if (useCache && cached) return cached;
    const skills = loadSkillsFromRoots(roots);
    if (useCache) cached = skills;
    return skills;
  };

  return {
    compose(base, message, filter) {
      return composeSystemWithSkills({
        base,
        message,
        filter: mergeFilters(options.filter, filter),
        skills: load(),
        includeCatalog: options.includeCatalog,
        catalogIntro: options.catalogIntro,
        skillHeading: options.skillHeading,
      });
    },
    list: load,
    reload() {
      cached = null;
    },
  };
}

function normalizeRoots(roots: string | string[]): string[] {
  const list = Array.isArray(roots) ? roots : [roots];
  const normalized = list.map((root) => root.trim()).filter(Boolean);
  if (!normalized.length) throw new Error("@yzhi/agent-skills: roots must not be empty");
  return normalized;
}

/** 创建时与本轮 filter 都提供时取 AND。 */
function mergeFilters(base?: SkillFilter, override?: SkillFilter): SkillFilter | undefined {
  if (!base) return override;
  if (!override) return base;
  return (skill) => base(skill) && override(skill);
}

/** 测试或调试：按触发词查看会注入哪些技能。 */
export function peekMatchedSkills(skills: Skills, message: string, filter?: SkillFilter): AgentSkill[] {
  return matchSkills(skills.list(), message, filter);
}

/** 测试或调试：只看目录文案。 */
export function peekCatalog(skills: Skills, filter?: SkillFilter, catalogIntro?: string): string {
  return skillCatalogText({ skills: skills.list(), filter, catalogIntro });
}
