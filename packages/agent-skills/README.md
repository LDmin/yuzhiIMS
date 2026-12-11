# @yzhi/agent-skills

加载 [Agent Skills](https://agentskills.io/specification) 风格的 `SKILL.md`，并按需拼进 LLM 的 system prompt。

## 安装

```bash
npm install @yzhi/agent-skills
# 或
pnpm add @yzhi/agent-skills
```

要求 Node.js >= 18。

## 用法

包**不解释**业务字段（例如 `metadata.channel`）。谁该留下，由你传入的 `filter` 决定：

```ts
import { createSkills, type AgentSkill } from "@yzhi/agent-skills";

const skills = createSkills({
  roots: "/absolute/path/to/skills",
  catalogIntro: "可用技能（需要时按名称遵循对应步骤）：",
  skillHeading: (name) => `## 技能：${name}`,
});

const system = skills.compose(basePrompt, userMessage, (skill: AgentSkill) => {
  const ch = skill.metadata.channel?.trim();
  if (!ch) return true; // 未标注则全入口可用
  return ch === "admin";
});
```

也可在 `createSkills({ filter })` 里设默认过滤；`compose` 第三参会与之 **AND**。

| 方法 | 说明 |
|------|------|
| `compose(base, message, filter?)` | 拼 system：基础提示 + 目录 +（命中时）全文 |
| `list()` | 已加载的全部技能（不做 filter） |
| `reload()` | 清空缓存，下次重新读盘 |

### 行为

1. **目录 / 全文**都会先经 `filter`；未传则不过滤。
2. **全文**还要求用户消息命中该 skill 的 `metadata.triggers`。

## 目录约定

```text
skills/
  stock-outbound/
    SKILL.md
```

```markdown
---
name: stock-outbound
description: 办理出库。用户说出库时使用。
metadata:
  channel: admin
  triggers: 出库,发货,outbound
allowed-tools: search_items create_outbound
---

# 出库
...
```

`metadata.*` 均为可选扩展；本库只放进 `skill.metadata`（`triggers` / `allowedTools` 另有便捷字段），不做业务语义硬编码。

## 开发与发布

```bash
pnpm --filter @yzhi/agent-skills build
pnpm --filter @yzhi/agent-skills test

cd packages/agent-skills
npm publish --access public
```

## License

MIT
