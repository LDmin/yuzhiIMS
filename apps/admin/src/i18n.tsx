import { translate, type Locale, type MessageVars } from "@yuzhi/shared";
import { Button, Tooltip } from "@shopify/polaris";
import { LanguageTranslateIcon } from "@shopify/polaris-icons";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

const STORAGE_KEY = "yuzhi_admin_locale";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: MessageVars) => string;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

function readLocale(): Locale {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === "en" ? "en" : "zh";
}

/**
 * 业务文案语言上下文（Polaris 组件 i18n 在 main 里按 locale 切换）。
 */
export function LocaleProvider(props: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readLocale);
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale: (next) => {
        localStorage.setItem(STORAGE_KEY, next);
        setLocaleState(next);
        window.location.reload();
      },
      t: (key, vars) => translate(locale, key, vars),
    }),
    [locale],
  );

  return <LocaleContext.Provider value={value}>{props.children}</LocaleContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useI18n must be used within LocaleProvider");
  return ctx;
}

/** 点击图标在中英文之间切换（会刷新以切换 Polaris 语言包）。 */
export function LanguageSwitch() {
  const { locale, setLocale, t } = useI18n();
  const next = locale === "zh" ? "en" : "zh";
  const label = next === "en" ? t("common.lang.en") : t("common.lang.zh");
  return (
    <Tooltip content={label}>
      <Button icon={LanguageTranslateIcon} accessibilityLabel={label} onClick={() => setLocale(next)} />
    </Tooltip>
  );
}

export function polarisLocaleFile(locale: Locale) {
  return locale === "en"
    ? import("@shopify/polaris/locales/en.json")
    : import("@shopify/polaris/locales/zh-CN.json");
}
