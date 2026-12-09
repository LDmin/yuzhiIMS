import { AppProvider } from "@shopify/polaris";
import "@shopify/polaris/build/esm/styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LocaleProvider } from "./i18n";
import { PolarisLink } from "./PolarisLink";
import { queryClient } from "./query";
import "./styles.css";

function readLocale(): "zh" | "en" {
  return localStorage.getItem("yuzhi_super_admin_locale") === "en" ? "en" : "zh";
}

type PolarisI18n = ConstructorParameters<typeof AppProvider>[0]["i18n"];

function PolarisRoot(props: { children: ReactNode }) {
  const [i18n, setI18n] = useState<PolarisI18n | null>(null);
  useEffect(() => {
    const locale = readLocale();
    void (locale === "en"
      ? import("@shopify/polaris/locales/en.json")
      : import("@shopify/polaris/locales/zh-CN.json")
    ).then((mod) => setI18n(mod.default as PolarisI18n));
  }, []);
  if (!i18n) return null;
  return (
    <AppProvider i18n={i18n} linkComponent={PolarisLink}>
      {props.children}
    </AppProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <PolarisRoot>
          <App />
        </PolarisRoot>
      </LocaleProvider>
    </QueryClientProvider>
  </StrictMode>,
);
