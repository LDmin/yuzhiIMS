import { Banner, BlockStack, Button, Card, Form, FormLayout, Page, Text, TextField } from "@shopify/polaris";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { currentUser, getToken, setSession } from "../api";
import { useI18n } from "../i18n";
import { fetchMe } from "../services/auth";
import { createCompany } from "../services/company";

/**
 * 已注册用户创建自己的公司，开启 15 天试用。
 */
export function CompanySetupPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const user = currentUser();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: async () => {
      await createCompany({ code, name });
      return fetchMe();
    },
  });

  const onSubmit = useCallback(async () => {
    setError("");
    const token = getToken();
    if (!token) {
      navigate("/login");
      return;
    }
    try {
      const me = await mutation.mutateAsync();
      setSession(token, me);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.saveFailed"));
    }
  }, [mutation, navigate, t]);

  if (!getToken() || !user) return <Navigate to="/login" replace />;
  if (!user.needsCompany && user.companyId) return <Navigate to="/" replace />;

  return (
    <Page title={t("admin.companySetup.title")}>
      <Card>
        <BlockStack gap="400">
          <Text as="p">{t("admin.companySetup.hint")}</Text>
          {error ? <Banner tone="critical">{error}</Banner> : null}
          <Form onSubmit={onSubmit}>
            <FormLayout>
              <TextField label={t("admin.companySetup.code")} value={code} onChange={setCode} autoComplete="off" />
              <TextField label={t("admin.companySetup.name")} value={name} onChange={setName} autoComplete="organization" />
              <Button submit variant="primary" loading={mutation.isPending}>
                {t("admin.companySetup.submit")}
              </Button>
            </FormLayout>
          </Form>
        </BlockStack>
      </Card>
    </Page>
  );
}
