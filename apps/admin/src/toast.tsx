import { Toast } from "@shopify/polaris";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type ToastState = { content: string; error?: boolean } | null;

type ToastApi = {
  success: (content: string) => void;
  error: (content: string) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

/**
 * 全局 Toast，配合 Frame 的 toastMarkup 使用。
 */
export function ToastProvider(props: { children: (toastMarkup: ReactNode) => ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);
  const api = useMemo<ToastApi>(
    () => ({
      success: (content) => setToast({ content }),
      error: (content) => setToast({ content, error: true }),
    }),
    [],
  );
  const toastMarkup = toast ? (
    <Toast content={toast.content} error={toast.error} onDismiss={() => setToast(null)} />
  ) : null;

  return <ToastContext.Provider value={api}>{props.children(toastMarkup)}</ToastContext.Provider>;
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

/** 登录页等无 Frame 时的轻量提示。 */
export function useInlineToast() {
  const [banner, setBanner] = useState<ToastState>(null);
  const clear = useCallback(() => setBanner(null), []);
  return {
    banner,
    clear,
    success: (content: string) => setBanner({ content }),
    error: (content: string) => setBanner({ content, error: true }),
  };
}
