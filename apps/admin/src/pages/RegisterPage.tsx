import { Banner, BlockStack, Button, Card, Form, FormLayout, Text, TextField } from "@shopify/polaris";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { setSession } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";
import { register } from "../services/auth";

/**
 * 公开注册页。注册成功后进入创建公司流程。
 */
export function RegisterPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: () => register({ username, password, displayName }),
  });

  const onSubmit = useCallback(async () => {
    setError("");
    try {
      const result = await mutation.mutateAsync();
      setSession(result.accessToken, result.user);
      navigate("/company/new");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.saveFailed"));
    }
  }, [mutation, navigate, t]);

  return (
    <div className="relative grid min-h-dvh place-items-center bg-cover bg-center" style={{ backgroundImage: "url(/login-bg.jpg)" }}>
      <div className="absolute right-4 top-4 z-10">
        <LanguageSwitch />
      </div>
      <Card>
        <div style={{ width: "min(420px, 92vw)", padding: 8 }}>
          <BlockStack gap="400">
            <Text as="h1" variant="headingLg">
              {t("admin.register.title")}
            </Text>
            <Text as="p" tone="subdued">
              {t("admin.register.hint")}
            </Text>
            {error ? <Banner tone="critical">{error}</Banner> : null}
            <Form onSubmit={onSubmit}>
              <FormLayout>
                <TextField label={t("admin.register.displayName")} value={displayName} onChange={setDisplayName} autoComplete="name" />
                <TextField label={t("common.username")} value={username} onChange={setUsername} autoComplete="username" />
                <TextField
                  label={t("common.password")}
                  type="password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                />
                <Button submit variant="primary" loading={mutation.isPending}>
                  {t("admin.register.submit")}
                </Button>
              </FormLayout>
            </Form>
            <Text as="p">
              <Link to="/login">{t("admin.register.haveAccount")}</Link>
            </Text>
          </BlockStack>
        </div>
      </Card>
    </div>
  );
}
