import { isAdminRole } from "@yuzhi/shared";
import { Button, Layout, Menu } from "antd";
import type { ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { adminHome, canEnterAdmin, clearSession, currentUser, getToken } from "./api";
import { AiPage } from "./pages/AiPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { ItemDetailPage } from "./pages/ItemDetailPage";
import { ItemsPage } from "./pages/ItemsPage";
import { LoginPage } from "./pages/LoginPage";
import { MetadataPage } from "./pages/MetadataPage";
import { UsersPage } from "./pages/UsersPage";

const { Header, Sider, Content } = Layout;

/**
 * 后台已登录后的侧栏布局。
 */
function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = currentUser();
  const selected = location.pathname.startsWith("/items")
    ? "/items"
    : location.pathname.startsWith("/documents")
      ? "/documents"
      : location.pathname.startsWith("/ai")
        ? "/ai"
        : location.pathname.startsWith("/metadata")
          ? "/metadata"
          : location.pathname.startsWith("/users")
            ? "/users"
            : "/";
  const admin = isAdminRole(user?.role ?? "viewer");
  const menuItems = [
    ...(user?.canQuery ? [{ key: "/", label: "总览" }] : []),
    { key: "/items", label: "物料与计划" },
    { key: "/documents", label: "出入库" },
    ...(admin ? [{ key: "/users", label: "人员" }, { key: "/ai", label: "AI 助手" }] : []),
    ...(user?.role === "super_admin" ? [{ key: "/metadata", label: "元数据" }] : []),
  ];
  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider width={220} style={{ background: "#16352c" }}>
        <div className="brand">
          <strong>库存管理系统</strong>
          <span>计划、补货与出入库</span>
        </div>
        <Menu
          theme="dark"
          style={{ background: "transparent" }}
          selectedKeys={[selected]}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
        />
      </Sider>
      <Layout>
        <Header style={{ background: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{user?.displayName ?? "管理员"}</span>
          <Button
            onClick={() => {
              clearSession();
              navigate("/login");
            }}
          >
            退出
          </Button>
        </Header>
        <Content className="page">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}

/**
 * 管理员，以及有入库或出库权限的成员可以进入后台。
 */
function RequireAdmin() {
  if (!getToken() || !canEnterAdmin(currentUser())) return <Navigate to="/login" replace />;
  return <Shell />;
}

/**
 * 没有查询权限时打开出入库，避免总览接口被拒绝。
 */
function Home() {
  const user = currentUser();
  if (!user?.canQuery) return <Navigate to="/documents" replace />;
  return <DashboardPage />;
}

/**
 * 人员、AI 和计划操作只对管理员开放。
 */
function RequireFullAdmin(props: { children: ReactNode }) {
  if (!isAdminRole(currentUser()?.role ?? "viewer")) return <Navigate to={adminHome(currentUser())} replace />;
  return props.children;
}

/**
 * 元数据只对超级管理员开放。
 */
function RequireSuperAdmin() {
  if (currentUser()?.role !== "super_admin") return <Navigate to={adminHome(currentUser())} replace />;
  return <MetadataPage />;
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/",
    element: <RequireAdmin />,
    children: [
      { index: true, element: <Home /> },
      { path: "items", element: <ItemsPage /> },
      { path: "items/:id", element: <ItemDetailPage /> },
      { path: "documents", element: <DocumentsPage /> },
      { path: "users", element: <RequireFullAdmin><UsersPage /></RequireFullAdmin> },
      { path: "ai", element: <RequireFullAdmin><AiPage /></RequireFullAdmin> },
      { path: "metadata", element: <RequireSuperAdmin /> },
    ],
  },
]);

/**
 * 后台路由。
 */
export function App() {
  return <RouterProvider router={router} />;
}
