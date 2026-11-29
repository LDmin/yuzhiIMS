import { Alert, App, Button, Card, Form, Input } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, canEnterAdmin, setSession, type SessionUser } from "../api";

/**
 * 后台登录页。管理员，以及有入库或出库权限的成员可以进入。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  return (
    <div
      className="grid min-h-dvh grid-cols-1 bg-cover bg-center lg:grid-cols-[1.1fr_0.9fr]"
      style={{ backgroundImage: "url(/login-bg.jpg)" }}
    >
      <section className="bg-[linear-gradient(160deg,rgba(22,53,44,0.82),rgba(22,53,44,0.46))] px-6 py-8 text-[#f6f3ec] md:px-12 md:py-14 lg:px-[72px] lg:py-[72px]">
        <div>后台</div>
        <h1 className="my-3 text-3xl font-semibold md:text-[42px]">把预测变成可执行的补货。</h1>
        <p className="max-w-[460px] leading-7 text-[#e4ece8]">安全库存回答要准备多少，再订货点回答何时下单，EOQ 回答每次订多少。出入库走同一套流水，AI 助手也只能通过这套流水改库存。</p>
      </section>
      <section className="grid place-items-center bg-[linear-gradient(180deg,rgba(243,241,234,0.72),rgba(243,241,234,0.9))] p-4 md:p-8">
        <Card title="后台登录" className="w-full max-w-[380px]">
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
                if (!canEnterAdmin(result.user)) throw new Error("需要入库或出库权限才能进入后台");
                setSession(result.accessToken, result.user);
                navigate("/");
              } catch (error) {
                message.error(error instanceof Error ? error.message : "登录失败");
              } finally {
                setLoading(false);
              }
            }}
          >
            <Form.Item label="账号" name="username" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item label="密码" name="password" rules={[{ required: true }]}>
              <Input.Password />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={loading}>
              进入后台
            </Button>
          </Form>
          <Alert
            style={{ marginTop: 16 }}
            type="info"
            showIcon
            message="演示账号"
            description={
              <>
                <div>管理员 admin / admin123</div>
                <div>超级管理员 superadmin / super123，可配置元数据和评测</div>
                <div>有入库或出库权限的成员可以进入后台</div>
                <div>只有查询权限的账号不能进入后台</div>
              </>
            }
          />
        </Card>
      </section>
    </div>
  );
}
