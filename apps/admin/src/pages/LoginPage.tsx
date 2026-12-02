import { Banner, BlockStack, Box, Button, Card, Form, FormLayout, InlineStack, Page, Text, TextField } from "@shopify/polaris";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { canEnterAdmin, setSession } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";
import { login } from "../services/auth";

/**
 * 后台登录页。管理员，以及有入库或出库权限的成员可以进入。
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
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.loginFailed"));
    }
  }, [username, password, navigate, t, loginMutation]);

  return (
    <div style={{ minHeight: "100dvh", background: "#f1f1f1" }}>
      <div style={{ position: "absolute", right: 16, top: 16 }}>
        <LanguageSwitch />
      </div>
      <Page narrowWidth>
        <Box paddingBlockStart="1600">
          <BlockStack gap="400">
            <Text as="h1" variant="headingLg">
              {t("admin.login.title")}
            </Text>
            <Text as="p" tone="subdued">
              {t("admin.login.heroBody")}
            </Text>
            <Card>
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
            </Card>
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingSm">
                  {t("common.demoAccounts")}
                </Text>
                <Text as="p">{t("admin.login.demo.admin")}</Text>
                <Text as="p">{t("admin.login.demo.superAdmin")}</Text>
                <Text as="p">{t("admin.login.demo.member")}</Text>
                <Text as="p">{t("admin.login.demo.queryOnly")}</Text>
              </BlockStack>
            </Card>
            <InlineStack align="center">
              <Text as="span" tone="subdued">
                {t("admin.brand.subtitle")}
              </Text>
            </InlineStack>
          </BlockStack>
        </Box>
      </Page>
    </div>
  );
}
