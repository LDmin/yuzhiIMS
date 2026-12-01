import { isAdminRole } from "@yuzhi/shared";
import { Button, Drawer, Layout, Menu } from "antd";
import { useState, type ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { adminHome, api, canEnterAdmin, clearSession, currentUser, getToken } from "./api";
import { LanguageSwitch, useI18n } from "./i18n";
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
  const { t } = useI18n();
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
    { key: "/", label: t("admin.menu.dashboard") },
    { key: "/items", label: t("admin.menu.items") },
    { key: "/documents", label: t("admin.menu.documents") },
    ...(admin ? [{ key: "/users", label: t("admin.menu.users") }, { key: "/ai", label: t("admin.menu.ai") }] : []),
    ...(user?.role === "super_admin"
      ? [
          { key: "/metadata", label: t("admin.menu.metadata") },
          { key: "/prompts", label: t("admin.menu.prompts") },
          { key: "/eval", label: t("admin.menu.eval") },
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
      <strong className="block text-lg">{t("admin.brand.title")}</strong>
      <span className="mt-1 block text-xs text-[#c5d2cb]">{t("admin.brand.subtitle")}</span>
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
              {t("admin.header.menu")}
            </Button>
            <span className="truncate">{user?.displayName ?? t("admin.header.fallbackName")}</span>
          </span>
          <span className="flex items-center gap-2">
            <LanguageSwitch />
            <Button
              onClick={() => {
                void api<{ portalUrl: string }>("/api/auth/sso/portal", { method: "POST" })
                  .then((result) => {
                    window.open(result.portalUrl, "_blank", "noopener,noreferrer");
                  })
                  .catch((err: unknown) => {
                    window.alert(err instanceof Error ? err.message : t("admin.header.enterPortalFailed"));
                  });
              }}
            >
              {t("admin.header.enterPortal")}
            </Button>
            <Button
              onClick={() => {
                clearSession();
                navigate("/login");
              }}
            >
              {t("common.logout")}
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
        title={t("admin.brand.title")}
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
