import { Button, Frame, InlineStack, Text } from "@shopify/polaris";
import { type ReactNode } from "react";
import { NavLink, Navigate, Outlet, RouterProvider, createBrowserRouter, useNavigate, useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { clearSession, currentUser, getToken, setSession, type SessionUser } from "./api";
import { queryClient } from "./query";
import { currentSession } from "./services/auth";
import { queryKeys } from "./services/keys";
import { LanguageSwitch, useI18n } from "./i18n";
import { AiPage } from "./pages/AiPage";
import { DetailPage } from "./pages/DetailPage";
import { LoginPage } from "./pages/LoginPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { SearchPage } from "./pages/SearchPage";
import { SsoPage } from "./pages/SsoPage";
import { StockPage } from "./pages/StockPage";
import { ToastProvider } from "./toast";

/**
 * 前台已登录后的顶栏布局（无侧栏，Frame 仅承载 Toast）。
 */
function Shell() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const me = useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => {
      const fresh = await currentSession();
      const token = getToken();
      if (token) setSession(token, fresh);
      return fresh;
    },
    enabled: Boolean(getToken()),
    retry: false,
  });
  const user = me.data ?? currentUser();

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `shrink-0 no-underline ${isActive ? "font-semibold text-white" : "text-[#d7e3dc]"}`;

  const logout = () => {
    clearSession();
    queryClient.clear();
    navigate("/login");
  };

  return (
    <ToastProvider>
      {(toastMarkup) => (
        <Frame>
          {toastMarkup}
          <div className="flex min-h-dvh flex-col">
            <header className="flex flex-col gap-2 bg-[#17352c] px-4 py-3 text-[#f6f3ec] md:h-16 md:flex-row md:items-center md:justify-between md:px-7 md:py-0">
              <div className="flex items-center justify-between gap-3">
                <Text as="span" variant="headingMd" fontWeight="semibold">
                  <span style={{ color: "#f6f3ec" }}>{t("web.brand.title")}</span>
                </Text>
                <span className="flex items-center gap-2 md:hidden">
                  <LanguageSwitch />
                  <Text as="span" variant="bodySm" truncate>
                    <span style={{ color: "#f6f3ec" }}>{user?.displayName}</span>
                  </Text>
                  <Button size="slim" onClick={logout}>
                    {t("common.logout")}
                  </Button>
                </span>
              </div>
              <nav className="flex gap-4 overflow-x-auto pb-1 md:pb-0">
                {user?.canQuery ? (
                  <NavLink to="/products" className={linkClass}>
                    {t("web.nav.products")}
                  </NavLink>
                ) : null}
                {user?.canQuery ? (
                  <NavLink to="/" end className={linkClass}>
                    {t("web.nav.search")}
                  </NavLink>
                ) : null}
                {user?.canInbound || user?.canOutbound ? (
                  <NavLink to="/stock" className={linkClass}>
                    {t("web.nav.stock")}
                  </NavLink>
                ) : null}
                {user?.canQuery ? (
                  <NavLink to="/ai" className={linkClass}>
                    {t("web.nav.ai")}
                  </NavLink>
                ) : null}
              </nav>
              <span className="hidden items-center gap-2 md:flex">
                <LanguageSwitch />
                <Text as="span" variant="bodyMd">
                  <span style={{ color: "#f6f3ec" }}>{user?.displayName}</span>
                </Text>
                <Button size="slim" onClick={logout}>
                  {t("common.logout")}
                </Button>
              </span>
            </header>
            <main className="mx-auto box-border flex w-full max-w-[1080px] flex-1 flex-col px-4 py-5 pb-12 md:px-5 md:py-7">
              <Outlet context={user} />
            </main>
          </div>
        </Frame>
      )}
    </ToastProvider>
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
  const { t } = useI18n();
  const user = useOutletContext<SessionUser | null>();
  if (!user || user.canQuery == null) return null;
  if (user.canQuery) return <SearchPage />;
  if (user.canInbound || user.canOutbound) return <Navigate to="/stock" replace />;
  return (
    <InlineStack align="center" blockAlign="center">
      <Text as="p" tone="subdued">
        {t("web.home.noPermission")}
      </Text>
    </InlineStack>
  );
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
  { path: "/sso", element: <SsoPage /> },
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
