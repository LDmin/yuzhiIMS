import { Banner, BlockStack, Box, Button, Card, Form, FormLayout, Page, Text, TextField } from "@shopify/polaris";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { setSession } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";
import { login } from "../services/auth";
import { useInlineToast } from "../toast";

/**
 * 前台登录页。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const inline = useInlineToast();
  const [username, setUsername] = useState("viewer");
  const [password, setPassword] = useState("viewer123");
  const loginMutation = useMutation({
    mutationFn: (input: { username: string; password: string }) => login(input.username, input.password),
  });

  const onSubmit = useCallback(async () => {
    inline.clear();
    try {
      const result = await loginMutation.mutateAsync({ username, password });
      setSession(result.accessToken, result.user);
      navigate("/");
    } catch (error) {
      inline.error(error instanceof Error ? error.message : t("common.loginFailed"));
    }
  }, [username, password, navigate, t, inline, loginMutation]);

  return (
    <div
      className="relative grid min-h-dvh place-items-center bg-cover bg-center p-4"
      style={{
        backgroundImage: "linear-gradient(180deg, rgba(23, 53, 44, 0.58), rgba(23, 53, 44, 0.28)), url(/login-bg.jpg)",
      }}
    >
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <Page narrowWidth>
        <Card>
          <BlockStack gap="400">
            <Text as="h1" variant="headingLg">
              {t("web.login.title")}
            </Text>
            <Text as="p" tone="subdued">
              {t("web.login.intro")}
            </Text>
            <Form onSubmit={onSubmit}>
              <FormLayout>
                {inline.banner ? (
                  <Banner
                    tone={inline.banner.error ? "critical" : "success"}
                    onDismiss={inline.clear}
                  >
                    {inline.banner.content}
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
                  {t("web.login.submit")}
                </Button>
              </FormLayout>
            </Form>
            <Box paddingBlockStart="200">
              <Banner tone="info" title={t("common.demoAccounts")}>
                <BlockStack gap="100">
                  <Text as="p">{t("web.login.demo.viewer")}</Text>
                  <Text as="p">{t("web.login.demo.admin")}</Text>
                  <Text as="p">{t("web.login.demo.superAdmin")}</Text>
                  <Text as="p">{t("web.login.demo.member")}</Text>
                </BlockStack>
              </Banner>
            </Box>
          </BlockStack>
        </Card>
      </Page>
    </div>
  );
}
