import { isAdminRole } from "@yuzhi/shared";
import { Button, Drawer, Layout, Menu } from "antd";
import { useState, type ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { adminHome, api, canEnterAdmin, clearSession, currentUser, getToken } from "./api";
import { AiPage } from "./pages/AiPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { ItemDetailPage } from "./pages/ItemDetailPage";
import { ItemsPage } from "./pages/ItemsPage";
import { LoginPage } from "./pages/LoginPage";
import { EvalPage } from "./pages/EvalPage";
import { MetadataPage } from "./pages/MetadataPage";
import { PromptsPage } from "./pages/PromptsPage";
import { UsersPage } from "./pages/UsersPage";

const { Header, Sider, Content } = Layout;

/**
 * 后台已登录后的侧栏布局。
 */
function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = currentUser();
  const [navOpen, setNavOpen] = useState(false);
  const selected = location.pathname.startsWith("/items")
    ? "/items"
    : location.pathname.startsWith("/documents")
      ? "/documents"
      : location.pathname.startsWith("/ai")
        ? "/ai"
        : location.pathname.startsWith("/metadata")
          ? "/metadata"
          : location.pathname.startsWith("/prompts")
            ? "/prompts"
            : location.pathname.startsWith("/eval")
            ? "/eval"
            : location.pathname.startsWith("/users")
              ? "/users"
              : "/";
  const admin = isAdminRole(user?.role ?? "viewer");
  const menuItems = [
    { key: "/", label: "总览" },
    { key: "/items", label: "物料与计划" },
    { key: "/documents", label: "出入库" },
    ...(admin ? [{ key: "/users", label: "人员" }, { key: "/ai", label: "AI 助手" }] : []),
    ...(user?.role === "super_admin"
      ? [
          { key: "/metadata", label: "元数据" },
          { key: "/prompts", label: "AI 提示词" },
          { key: "/eval", label: "模型评测" },
        ]
      : []),
  ];
  const menu = (
    <Menu
      theme="dark"
      className="!bg-transparent"
      selectedKeys={[selected]}
      items={menuItems}
      onClick={({ key }) => {
        setNavOpen(false);
        navigate(key);
      }}
    />
  );
  const brand = (
    <div className="px-[18px] pb-3 pt-[22px] text-[#f6f3ec]">
      <strong className="block text-lg">库存管理系统</strong>
      <span className="mt-1 block text-xs text-[#c5d2cb]">计划、补货与出入库</span>
    </div>
  );
  return (
    <Layout className="min-h-dvh">
      <Sider width={220} className="!sticky !top-0 !h-dvh !overflow-auto !bg-pine max-lg:!hidden lg:!flex lg:!flex-col">
        {brand}
        {menu}
      </Sider>
      <Layout>
        <Header className="!flex !h-14 !items-center !justify-between !bg-white !px-4 !leading-none md:!px-6">
          <span className="flex min-w-0 items-center gap-3">
            <Button className="lg:!hidden" onClick={() => setNavOpen(true)}>
              菜单
            </Button>
            <span className="truncate">{user?.displayName ?? "管理员"}</span>
          </span>
          <span className="flex items-center gap-2">
            <Button
              onClick={() => {
                void api<{ portalUrl: string }>("/api/auth/sso/portal", { method: "POST" })
                  .then((result) => {
                    window.open(result.portalUrl, "_blank", "noopener,noreferrer");
                  })
                  .catch((err: unknown) => {
                    window.alert(err instanceof Error ? err.message : "进入前台失败");
                  });
              }}
            >
              进入前台
            </Button>
            <Button
              onClick={() => {
                clearSession();
                navigate("/login");
              }}
            >
              退出
            </Button>
          </span>
        </Header>
        <Content className="!p-3 sm:!p-4 md:!px-6 md:!pb-12 md:!pt-5">
          <Outlet />
        </Content>
      </Layout>
      <Drawer
        placement="left"
        open={navOpen}
        onClose={() => setNavOpen(false)}
        size={240}
        className="lg:!hidden"
        styles={{ body: { padding: 0, background: "#16352c" }, header: { background: "#16352c", color: "#f6f3ec" } }}
        title="库存管理系统"
      >
        {menu}
      </Drawer>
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
 * 总览按当前账号的查询、入库、出库权限展示不同内容。
 */
function Home() {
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
 * 元数据和评测只对超级管理员开放。
 */
function RequireSuperAdmin(props: { children: ReactNode }) {
  if (currentUser()?.role !== "super_admin") return <Navigate to={adminHome(currentUser())} replace />;
  return props.children;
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
      { path: "metadata", element: <RequireSuperAdmin><MetadataPage /></RequireSuperAdmin> },
      { path: "prompts", element: <RequireSuperAdmin><PromptsPage /></RequireSuperAdmin> },
      { path: "eval", element: <RequireSuperAdmin><EvalPage /></RequireSuperAdmin> },
    ],
  },
]);

/**
 * 后台路由。
 */
export function App() {
  return <RouterProvider router={router} />;
}
