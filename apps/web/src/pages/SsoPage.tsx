import { Banner, BlockStack, Button, Spinner, Text } from "@shopify/polaris";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api, getToken, setSession, type SessionUser } from "../api";
import { useI18n } from "../i18n";

/**
 * 兑换后台签发的一次性票据，写入前台会话后进入首页。
 */
export function SsoPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const ticket = params.get("ticket")?.trim() ?? "";
  const [error, setError] = useState("");

  useEffect(() => {
    if (!ticket) {
      setError(t("web.sso.missingTicket"));
      return;
    }
    let cancelled = false;
    void api<{ accessToken: string; user: SessionUser }>("/api/auth/sso/exchange", {
      method: "POST",
      body: JSON.stringify({ ticket }),
    })
      .then((result) => {
        if (cancelled) return;
        setSession(result.accessToken, result.user);
        navigate("/", { replace: true });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t("web.sso.failed"));
      });
    return () => {
      cancelled = true;
    };
  }, [ticket, navigate, t]);

  if (!ticket && getToken()) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f4f1ea] px-4">
      {error ? (
        <div className="w-full max-w-md">
          <BlockStack gap="400">
            <Banner tone="critical">{error}</Banner>
            <Button url="/login" fullWidth>
              {t("web.sso.goLogin")}
            </Button>
          </BlockStack>
        </div>
      ) : (
        <BlockStack gap="300" inlineAlign="center">
          <Spinner size="large" />
          <Text as="p" tone="subdued">
            {t("web.sso.loading")}
          </Text>
        </BlockStack>
      )}
    </div>
  );
}
