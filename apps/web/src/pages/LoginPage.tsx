import { Alert, App, Button, Card, Form, Input } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setSession, type SessionUser } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";

/**
 * 前台登录页。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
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
      <Card title={t("web.login.title")} className="w-full max-w-[380px]">
        <p>{t("web.login.intro")}</p>
        <Form
          layout="vertical"
          initialValues={{ username: "viewer", password: "viewer123" }}
          onFinish={async (values: { username: string; password: string }) => {
            setLoading(true);
            try {
              const result = await api<{ accessToken: string; user: SessionUser }>("/api/auth/login", {
                method: "POST",
                body: JSON.stringify(values),
              });
              setSession(result.accessToken, result.user);
              navigate("/");
            } catch (error) {
              message.error(error instanceof Error ? error.message : t("common.loginFailed"));
            } finally {
              setLoading(false);
            }
          }}
        >
          <Form.Item name="username" label={t("common.username")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="password" label={t("common.password")} rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={loading}>
            {t("web.login.submit")}
          </Button>
        </Form>
        <Alert
          style={{ marginTop: 16 }}
          type="info"
          showIcon
          message={t("common.demoAccounts")}
          description={
            <>
              <div>{t("web.login.demo.viewer")}</div>
              <div>{t("web.login.demo.admin")}</div>
              <div>{t("web.login.demo.superAdmin")}</div>
              <div>{t("web.login.demo.member")}</div>
            </>
          }
        />
      </Card>
    </div>
  );
}
