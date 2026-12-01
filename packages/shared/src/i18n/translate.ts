import type { Locale, MessageCatalog, MessageVars } from "./types";
import { en } from "./en";
import { zh } from "./zh";

const catalogs: Record<Locale, MessageCatalog> = { zh, en };

/**
 * 按语言取文案；缺 key 时回退中文，再回退 key 本身。
 * 支持 `{name}` 占位符。
 */
export function translate(locale: Locale, key: string, vars?: MessageVars): string {
  const raw = catalogs[locale][key] ?? catalogs.zh[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = vars[name];
    return value == null ? `{${name}}` : String(value);
  });
}

export function catalogFor(locale: Locale): MessageCatalog {
  return catalogs[locale];
}
