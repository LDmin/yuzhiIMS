import { Banner, BlockStack, Button, Spinner, Text } from "@shopify/polaris";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { adminHome, canEnterAdmin, getToken, setSession } from "../api";
import { useI18n } from "../i18n";
import { exchangeTicket } from "../services/auth";

/**
 * 兑换平台控制台签发的一次性票据，写入业务后台会话后进入首页。
 */
export function SsoPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const ticket = params.get("ticket")?.trim() ?? "";
  const [error, setError] = useState("");

  useEffect(() => {
    if (!ticket) {
      setError(t("admin.sso.missingTicket"));
      return;
    }
    let cancelled = false;
    void exchangeTicket(ticket)
      .then((result) => {
        if (cancelled) return;
        if (!canEnterAdmin(result.user)) throw new Error(t("admin.login.needStockPermission"));
        setSession(result.accessToken, result.user);
        navigate(adminHome(result.user), { replace: true });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t("admin.sso.failed"));
      });
    return () => {
      cancelled = true;
    };
  }, [ticket, navigate, t]);

  if (!ticket && getToken()) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f6f3ec] px-4">
      {error ? (
        <div className="w-full max-w-md">
          <BlockStack gap="400">
            <Banner tone="critical">{error}</Banner>
            <Button url="/login" fullWidth>
              {t("admin.sso.goLogin")}
            </Button>
          </BlockStack>
        </div>
      ) : (
        <BlockStack gap="300" inlineAlign="center">
          <Spinner size="large" />
          <Text as="p" tone="subdued">
            {t("admin.sso.loading")}
          </Text>
        </BlockStack>
      )}
    </div>
  );
}
