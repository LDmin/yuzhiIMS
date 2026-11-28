import { Alert, App, Button, Card, Form, Input } from "antd";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setSession, type SessionUser } from "../api";

/**
 * 前台登录页。
 */
export function LoginPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  return (
    <div
      className="grid min-h-dvh place-items-center bg-cover bg-center p-4"
      style={{
        backgroundImage: "linear-gradient(180deg, rgba(23, 53, 44, 0.58), rgba(23, 53, 44, 0.28)), url(/login-bg.jpg)",
      }}
    >
      <Card title="库存查询" className="w-full max-w-[380px]">
        <p>能使用的功能由账号权限决定。没有入库或出库权限时，只能查询商品和库存。</p>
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
              message.error(error instanceof Error ? error.message : "登录失败");
            } finally {
              setLoading(false);
            }
          }}
        >
          <Form.Item name="username" label="账号" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={loading}>
            登录
          </Button>
        </Form>
        <Alert
          style={{ marginTop: 16 }}
          type="info"
          showIcon
          message="演示账号"
          description={
            <>
              <div>查询员 viewer / viewer123，默认只能查询</div>
              <div>管理员 admin / admin123</div>
              <div>超级管理员 superadmin / super123</div>
              <div>有入库或出库权限的账号可以进入后台办理</div>
            </>
          }
        />
      </Card>
    </div>
  );
}
