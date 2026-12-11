import { AgentSkill, CatalogTextOptions, ComposeSkillsOptions, SkillFilter } from "./types";

const DEFAULT_CATALOG_INTRO = "Available skills (follow the matching skill steps when relevant):";

/**
 * 按业务 filter 筛技能；未传 filter 时原样返回。
 */
export function filterSkills(skills: AgentSkill[], filter?: SkillFilter): AgentSkill[] {
  if (!filter) return skills;
  return skills.filter(filter);
}

/**
 * 拼进 system 的技能目录（仅 name + description）。
 */
export function skillCatalogText(options: CatalogTextOptions): string {
  const intro = options.catalogIntro ?? DEFAULT_CATALOG_INTRO;
  const rows = filterSkills(options.skills, options.filter);
  if (!rows.length) return "";
  const lines = rows.map((skill) => `- ${skill.name}: ${skill.description}`);
  return [intro, ...lines].join("\n");
}

/**
 * 按用户本轮消息选出应注入全文的技能（先 filter，再匹配 triggers）。
 */
export function matchSkills(skills: AgentSkill[], message: string, filter?: SkillFilter): AgentSkill[] {
  const text = message.trim().toLowerCase();
  if (!text) return [];
  return filterSkills(skills, filter).filter((skill) => {
    if (!skill.triggers.length) return false;
    return skill.triggers.some((trigger) => text.includes(trigger.toLowerCase()));
  });
}

/**
 * 把命中技能的正文拼成一段 system 补充说明。
 */
export function skillBodiesText(
  skills: AgentSkill[],
  skillHeading: (name: string) => string = (name) => `## Skill: ${name}`,
): string {
  if (!skills.length) return "";
  return skills.map((skill) => [skillHeading(skill.name), skill.body.trim()].join("\n\n")).join("\n\n");
}

/**
 * 组装 system 正文：基础提示 + 可选目录 + 命中技能全文。
 */
export function composeSystemWithSkills(options: ComposeSkillsOptions): string {
  const includeCatalog = options.includeCatalog !== false;
  const parts = [options.base.trim()];
  if (includeCatalog) {
    const catalog = skillCatalogText({
      skills: options.skills,
      filter: options.filter,
      catalogIntro: options.catalogIntro,
    });
    if (catalog) parts.push(catalog);
  }
  const bodies = skillBodiesText(matchSkills(options.skills, options.message, options.filter), options.skillHeading);
  if (bodies) parts.push(bodies);
  return parts.join("\n\n");
}
