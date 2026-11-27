import { Button, Empty } from "antd";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Navigate, Outlet, RouterProvider, createBrowserRouter, useNavigate, useOutletContext } from "react-router-dom";
import { api, clearSession, currentUser, getToken, setSession, type SessionUser } from "./api";
import { AiPage } from "./pages/AiPage";
import { DetailPage } from "./pages/DetailPage";
import { LoginPage } from "./pages/LoginPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { SearchPage } from "./pages/SearchPage";
import { StockPage } from "./pages/StockPage";

/**
 * 前台已登录后的顶栏布局。
 */
function Shell() {
  const navigate = useNavigate();
  const [user, setUser] = useState(currentUser());

  useEffect(() => {
    void api<SessionUser>("/api/auth/me")
      .then((fresh) => {
        const token = getToken();
        if (token) setSession(token, fresh);
        setUser(fresh);
      })
      .catch(() => undefined);
  }, []);

  return (
    <>
      <header className="topbar">
        <strong>库存查询</strong>
        <nav>
          {user?.canQuery ? <NavLink to="/products">商品</NavLink> : null}
          {user?.canQuery ? (
            <NavLink to="/" end>
              查询
            </NavLink>
          ) : null}
          {user?.canInbound || user?.canOutbound ? <NavLink to="/stock">办理</NavLink> : null}
          {user?.canQuery ? <NavLink to="/ai">问库存</NavLink> : null}
        </nav>
        <span>
          {user?.displayName}{" "}
          <Button
            size="small"
            onClick={() => {
              clearSession();
              navigate("/login");
            }}
          >
            退出
          </Button>
        </span>
      </header>
      <main className="page">
        <Outlet context={user} />
      </main>
    </>
  );
}

/**
 * 要求已登录，否则转到登录页。
 */
function RequireUser() {
  if (!getToken()) return <Navigate to="/login" replace />;
  return <Shell />;
}

/**
 * 没有查询权限时，改去办理页或停在空状态。
 */
function HomePage() {
  const user = useOutletContext<SessionUser | null>();
  if (!user || user.canQuery == null) return null;
  if (user.canQuery) return <SearchPage />;
  if (user.canInbound || user.canOutbound) return <Navigate to="/stock" replace />;
  return <Empty description="当前账号没有可用权限" />;
}

/**
 * 没有对应权限时回到首页。
 * @param props 需要的权限和页面
 */
function Allow(props: { query?: boolean; stock?: boolean; children: ReactNode }) {
  const user = useOutletContext<SessionUser | null>();
  if (!user || user.canQuery == null) return null;
  const allowed = props.stock ? user.canInbound || user.canOutbound : user.canQuery;
  if (!allowed) return <Navigate to="/" replace />;
  return props.children;
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/",
    element: <RequireUser />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "products", element: <Allow query><ProductsPage /></Allow> },
      { path: "products/:id", element: <Allow query><ProductPage /></Allow> },
      { path: "items/:id", element: <Allow query><DetailPage /></Allow> },
      { path: "ai", element: <Allow query><AiPage /></Allow> },
      { path: "stock", element: <Allow stock><StockPage /></Allow> },
    ],
  },
]);

/**
 * 前台查询路由。
 */
export function App() {
  return <RouterProvider router={router} />;
}
