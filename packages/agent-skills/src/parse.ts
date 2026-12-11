import { AgentSkill } from "./types";

/**
 * 解析 Agent Skills 风格的 SKILL.md（YAML frontmatter + Markdown 正文）。
 * @param raw 文件全文
 * @param dirName 目录名，须与 frontmatter `name` 一致
 * @param dirPath 目录绝对路径
 */
export function parseSkillMarkdown(raw: string, dirName: string, dirPath = ""): AgentSkill | null {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return null;
  const front = parseFrontmatter(match[1]);
  const name = String(front.name ?? "").trim();
  const description = String(front.description ?? "").trim().replace(/\s+/g, " ");
  if (!name || !description) return null;
  if (name !== dirName) return null;

  const metaRaw =
    front.metadata && typeof front.metadata === "object" && !Array.isArray(front.metadata)
      ? (front.metadata as Record<string, unknown>)
      : {};
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(metaRaw)) {
    metadata[key] = String(value ?? "").trim();
  }

  const triggers = splitList(metadata.triggers);
  const allowedTools = splitList(front["allowed-tools"]);

  return {
    name,
    description,
    body: match[2].trim(),
    triggers,
    allowedTools,
    metadata,
    dirPath,
  };
}

/**
 * 极简 YAML：支持标量、`>` / `|` 折行，以及一层 `metadata:` 缩进映射。
 * 覆盖 Agent Skills 常用 frontmatter，无第三方依赖。
 */
export function parseFrontmatter(text: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = text.split(/\r?\n/);
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim() || line.trim().startsWith("#")) {
      index += 1;
      continue;
    }
    const keyed = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!keyed) {
      index += 1;
      continue;
    }
    const key = keyed[1];
    const rest = keyed[2];
    if (key === "metadata" && rest === "") {
      const meta: Record<string, unknown> = {};
      index += 1;
      while (index < lines.length) {
        const nested = lines[index].match(/^  ([A-Za-z0-9_-]+):\s*(.*)$/);
        if (!nested) break;
        meta[nested[1]] = unwrapScalar(nested[2]);
        index += 1;
      }
      result.metadata = meta;
      continue;
    }
    if (rest === ">" || rest === "|") {
      const folded: string[] = [];
      index += 1;
      while (index < lines.length) {
        const next = lines[index];
        if (/^[A-Za-z0-9_-]+:/.test(next)) break;
        if (next.startsWith("  ") || next.startsWith("\t") || next.trim() === "") {
          folded.push(next.replace(/^\s+/, ""));
          index += 1;
          continue;
        }
        break;
      }
      result[key] = folded.join(" ").trim();
      continue;
    }
    result[key] = unwrapScalar(rest);
    index += 1;
  }
  return result;
}

export function splitList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value !== "string" || !value.trim()) return [];
  return value
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function unwrapScalar(value: string) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
