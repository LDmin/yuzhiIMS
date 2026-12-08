import { Banner, BlockStack, Button, Card, Form, FormLayout, Text, TextField } from "@shopify/polaris";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { adminHome, canEnterAdmin, setSession } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";
import { login } from "../services/auth";

/**
 * 后台登录页：左侧品牌说明，右侧登录；全屏背景图。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin123");
  const [error, setError] = useState("");
  const loginMutation = useMutation({
    mutationFn: (input: { username: string; password: string }) => login(input.username, input.password),
  });

  const onSubmit = useCallback(async () => {
    setError("");
    try {
      const result = await loginMutation.mutateAsync({ username, password });
      if (!canEnterAdmin(result.user)) throw new Error(t("admin.login.needStockPermission"));
      setSession(result.accessToken, result.user);
      navigate(adminHome(result.user));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.loginFailed"));
    }
  }, [username, password, navigate, t, loginMutation]);

  return (
    <div
      className="relative grid min-h-dvh grid-cols-1 bg-cover bg-center lg:grid-cols-[1.1fr_0.9fr]"
      style={{ backgroundImage: "url(/login-bg.jpg)" }}
    >
      <div className="absolute right-4 top-4 z-10">
        <LanguageSwitch />
      </div>
      <section className="flex bg-[linear-gradient(160deg,rgba(22,53,44,0.84),rgba(22,53,44,0.48))] px-6 py-10 text-[#f6f3ec] md:px-12 md:py-16 lg:items-center lg:px-[72px] lg:py-[80px]">
        <div style={{ maxWidth: 560 }}>
          <p
            style={{
              margin: 0,
              color: "#b7cfc4",
              fontSize: 13,
              fontWeight: 600,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}
          >
            {t("admin.login.badge")}
          </p>
          <h1
            style={{
              margin: "20px 0 0",
              color: "#f6f3ec",
              fontSize: "clamp(40px, 5.2vw, 64px)",
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: "-0.02em",
            }}
          >
            {t("admin.login.heroBrand")}
          </h1>
          <p
            style={{
              margin: "20px 0 0",
              color: "#f6f3ec",
              fontSize: "clamp(18px, 2vw, 24px)",
              fontWeight: 600,
              lineHeight: 1.35,
            }}
          >
            {t("admin.login.heroTitle")}
          </p>
          <p
            style={{
              margin: "16px 0 0",
              maxWidth: 460,
              color: "#c9d8d1",
              fontSize: 16,
              fontWeight: 400,
              lineHeight: 1.7,
            }}
          >
            {t("admin.login.heroBody")}
          </p>
        </div>
      </section>
      <section className="grid place-items-center bg-[linear-gradient(180deg,rgba(243,241,234,0.72),rgba(243,241,234,0.9))] p-4 md:p-8">
        <div className="w-full max-w-[380px]">
          <Card>
            <BlockStack gap="400">
              <Text as="h1" variant="headingLg">
                {t("admin.login.title")}
              </Text>
              <Form onSubmit={onSubmit}>
                <FormLayout>
                  {error ? (
                    <Banner tone="critical" onDismiss={() => setError("")}>
                      {error}
                    </Banner>
                  ) : null}
                  <TextField
                    label={t("common.username")}
                    value={username}
                    onChange={setUsername}
                    autoComplete="username"
                  />
                  <TextField
                    label={t("common.password")}
                    type="password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                  />
                  <Button submit variant="primary" loading={loginMutation.isPending} fullWidth>
                    {t("admin.login.submit")}
                  </Button>
                </FormLayout>
              </Form>
              <Text as="p">
                <Link to="/register">{t("admin.login.goRegister")}</Link>
              </Text>
              <BlockStack gap="150">
                <Text as="h2" variant="headingSm">
                  {t("common.demoAccounts")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.admin")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.superAdmin")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.purchaser")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.sales")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.warehouse")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.finance")}
                </Text>
                <Text as="p" tone="subdued">
                  {t("admin.login.demo.queryOnly")}
                </Text>
              </BlockStack>
            </BlockStack>
          </Card>
        </div>
      </section>
    </div>
  );
}
