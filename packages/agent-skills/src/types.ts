/** 一条已解析的 Agent Skill（对齐 agentskills.io 的 SKILL.md）。 */
export interface AgentSkill {
  name: string;
  description: string;
  /** Markdown 正文（不含 frontmatter） */
  body: string;
  /** 用户消息命中任一触发词时注入全文；来自 `metadata.triggers` */
  triggers: string[];
  /** 预声明工具；来自 frontmatter `allowed-tools` */
  allowedTools: string[];
  /** frontmatter `metadata` 原始键值（字符串化） */
  metadata: Record<string, string>;
  /** skill 目录绝对路径 */
  dirPath: string;
}

/** 是否保留该 skill；返回 false 则不进目录、也不注入全文。 */
export type SkillFilter = (skill: AgentSkill) => boolean;

/** `createSkills` 的配置。文案在创建时定好，之后只需调用 `compose`。 */
export interface CreateSkillsOptions {
  /** 一个或多个 skills 根目录；每个子目录若含 SKILL.md 即为一则 skill */
  roots: string | string[];
  /** 是否缓存读盘结果，默认 true */
  cache?: boolean;
  /** 是否附加技能目录，默认 true */
  includeCatalog?: boolean;
  /** 目录段标题 */
  catalogIntro?: string;
  /** 命中技能全文的标题 */
  skillHeading?: (name: string) => string;
  /** 默认过滤器；可被 `compose` 第三参覆盖或叠加 */
  filter?: SkillFilter;
}

/** `createSkills` 返回的精简实例。 */
export interface Skills {
  /**
   * 拼 system：基础提示 + 目录 +（命中触发词时）技能全文。
   * @param base 基础系统提示
   * @param message 用户本轮消息
   * @param filter 本轮过滤器；不传则用创建时的 `filter`；都不传则保留全部
   */
  compose(base: string, message: string, filter?: SkillFilter): string;
  /** 当前已加载的全部技能（未做 filter） */
  list(): AgentSkill[];
  /** 清空缓存，下次 list/compose 重新读盘 */
  reload(): void;
}

/** @internal */
export interface ComposeSkillsOptions {
  base: string;
  message: string;
  skills: AgentSkill[];
  filter?: SkillFilter;
  includeCatalog?: boolean;
  catalogIntro?: string;
  skillHeading?: (name: string) => string;
}

/** @internal */
export interface CatalogTextOptions {
  skills: AgentSkill[];
  filter?: SkillFilter;
  catalogIntro?: string;
}
