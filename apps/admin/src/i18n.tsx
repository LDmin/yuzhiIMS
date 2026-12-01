import { GlobalOutlined } from "@ant-design/icons";
import { translate, type Locale, type MessageVars } from "@yuzhi/shared";
import { Button, ConfigProvider, Tooltip } from "antd";
import enUS from "antd/locale/en_US";
import zhCN from "antd/locale/zh_CN";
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
 * 后台语言上下文，并切换 Ant Design 组件语言包。
 */
export function LocaleProvider(props: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readLocale);
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale: (next) => {
        localStorage.setItem(STORAGE_KEY, next);
        setLocaleState(next);
      },
      t: (key, vars) => translate(locale, key, vars),
    }),
    [locale],
  );

  return (
    <LocaleContext.Provider value={value}>
      <ConfigProvider
        locale={locale === "en" ? enUS : zhCN}
        theme={{
          token: {
            colorPrimary: "#1f6b4a",
            borderRadius: 8,
            colorBgLayout: "#f3f1ea",
            fontFamily: '"PingFang SC", "Noto Sans SC", "Source Han Sans SC", sans-serif',
          },
        }}
      >
        {props.children}
      </ConfigProvider>
    </LocaleContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error("useI18n must be used within LocaleProvider");
  return ctx;
}

/** 点击地球图标在中英文之间切换。tone=light 用于深色背景。 */
export function LanguageSwitch(props: { tone?: "default" | "light" } = {}) {
  const { locale, setLocale, t } = useI18n();
  const next = locale === "zh" ? "en" : "zh";
  const label = next === "en" ? t("common.lang.en") : t("common.lang.zh");
  return (
    <Tooltip title={label}>
      <Button
        type="text"
        size="small"
        className={props.tone === "light" ? "!text-[#f6f3ec] hover:!text-white" : undefined}
        icon={<GlobalOutlined />}
        aria-label={label}
        onClick={() => setLocale(next)}
      />
    </Tooltip>
  );
}
