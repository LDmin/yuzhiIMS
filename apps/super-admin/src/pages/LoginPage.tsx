import { Banner, BlockStack, Button, Card, Form, FormLayout, Text, TextField } from "@shopify/polaris";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { canEnterPlatform, setSession } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";
import { login } from "../services/auth";

/**
 * 平台管理登录：仅超级管理员。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const loginMutation = useMutation({
    mutationFn: (input: { phone: string; password: string }) => login(input.phone, input.password),
  });

  const onSubmit = useCallback(async () => {
    setError("");
    try {
      const result = await loginMutation.mutateAsync({ phone, password });
      if (!canEnterPlatform(result.user)) throw new Error(t("super.login.needPlatform"));
      setSession(result.accessToken, result.user);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.loginFailed"));
    }
  }, [phone, password, navigate, t, loginMutation]);

  return (
    <div
      className="relative grid min-h-dvh place-items-center bg-cover bg-center"
      style={{ backgroundImage: "url(/login-bg.jpg)" }}
    >
      <div className="absolute right-4 top-4 z-10">
        <LanguageSwitch />
      </div>
      <Card>
        <div style={{ width: "min(420px, 92vw)", padding: 8 }}>
          <BlockStack gap="400">
            <Text as="h1" variant="headingLg">
              {t("super.login.title")}
            </Text>
            <Text as="p" tone="subdued">
              {t("super.login.hint")}
            </Text>
            {error ? (
              <Banner tone="critical" onDismiss={() => setError("")}>
                {error}
              </Banner>
            ) : null}
            <Form onSubmit={onSubmit}>
              <FormLayout>
                <TextField label={t("common.phone")} value={phone} onChange={setPhone} autoComplete="tel" />
                <TextField
                  label={t("common.password")}
                  type="password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="current-password"
                />
                <Button submit variant="primary" loading={loginMutation.isPending} fullWidth>
                  {t("super.login.submit")}
                </Button>
              </FormLayout>
            </Form>
          </BlockStack>
        </div>
      </Card>
    </div>
  );
}
