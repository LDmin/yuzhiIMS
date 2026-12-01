import { Alert, App, Button, Card, Form, Input } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, canEnterAdmin, setSession, type SessionUser } from "../api";
import { LanguageSwitch, useI18n } from "../i18n";

/**
 * 后台登录页。管理员，以及有入库或出库权限的成员可以进入。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);

  return (
    <div
      className="relative grid min-h-dvh grid-cols-1 bg-cover bg-center lg:grid-cols-[1.1fr_0.9fr]"
      style={{ backgroundImage: "url(/login-bg.jpg)" }}
    >
      <div className="absolute right-4 top-4 z-10">
        <LanguageSwitch />
      </div>
      <section className="bg-[linear-gradient(160deg,rgba(22,53,44,0.82),rgba(22,53,44,0.46))] px-6 py-8 text-[#f6f3ec] md:px-12 md:py-14 lg:px-[72px] lg:py-[72px]">
        <div>{t("admin.login.badge")}</div>
        <h1 className="my-3 text-3xl font-semibold md:text-[42px]">{t("admin.login.heroTitle")}</h1>
        <p className="max-w-[460px] leading-7 text-[#e4ece8]">{t("admin.login.heroBody")}</p>
      </section>
      <section className="grid place-items-center bg-[linear-gradient(180deg,rgba(243,241,234,0.72),rgba(243,241,234,0.9))] p-4 md:p-8">
        <Card title={t("admin.login.title")} className="w-full max-w-[380px]">
          <Form
            layout="vertical"
            initialValues={{ username: "admin", password: "admin123" }}
            onFinish={async (values: { username: string; password: string }) => {
              setLoading(true);
              try {
                const result = await api<{ accessToken: string; user: SessionUser }>("/api/auth/login", {
                  method: "POST",
                  body: JSON.stringify(values),
                });
                if (!canEnterAdmin(result.user)) throw new Error(t("admin.login.needStockPermission"));
                setSession(result.accessToken, result.user);
                navigate("/");
              } catch (error) {
                message.error(error instanceof Error ? error.message : t("common.loginFailed"));
              } finally {
                setLoading(false);
              }
            }}
          >
            <Form.Item label={t("common.username")} name="username" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item label={t("common.password")} name="password" rules={[{ required: true }]}>
              <Input.Password />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={loading}>
              {t("admin.login.submit")}
            </Button>
          </Form>
          <Alert
            style={{ marginTop: 16 }}
            type="info"
            showIcon
            message={t("common.demoAccounts")}
            description={
              <>
                <div>{t("admin.login.demo.admin")}</div>
                <div>{t("admin.login.demo.superAdmin")}</div>
                <div>{t("admin.login.demo.member")}</div>
                <div>{t("admin.login.demo.queryOnly")}</div>
              </>
            }
          />
        </Card>
      </section>
    </div>
  );
}
