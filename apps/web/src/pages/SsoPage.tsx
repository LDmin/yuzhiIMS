import { Alert, Spin } from "antd";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api, getToken, setSession, type SessionUser } from "../api";

/**
 * 兑换后台签发的一次性票据，写入前台会话后进入首页。
 */
export function SsoPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ticket = params.get("ticket")?.trim() ?? "";
  const [error, setError] = useState("");

  useEffect(() => {
    if (!ticket) {
      setError("缺少单点登录票据");
      return;
    }
    let cancelled = false;
    void api<{ accessToken: string; user: SessionUser }>("/api/auth/sso/exchange", {
      method: "POST",
      body: JSON.stringify({ ticket }),
    })
      .then((result) => {
        if (cancelled) return;
        setSession(result.accessToken, result.user);
        navigate("/", { replace: true });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "单点登录失败");
      });
    return () => {
      cancelled = true;
    };
  }, [ticket, navigate]);

  if (!ticket && getToken()) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f4f1ea] px-4">
      {error ? (
        <div className="w-full max-w-md space-y-4">
          <Alert type="error" showIcon message={error} />
          <a className="block text-center text-pine" href="/login">
            前往登录页
          </a>
        </div>
      ) : (
        <Spin size="large" tip="正在从后台进入前台…" />
      )}
    </div>
  );
}
