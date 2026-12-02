import { isAdminRole } from "@yuzhi/shared";
import { Frame, Icon, Navigation, TopBar } from "@shopify/polaris";
import {
  ChatIcon,
  CodeIcon,
  CollectionIcon,
  DatabaseIcon,
  ExternalIcon,
  HomeIcon,
  InventoryIcon,
  LanguageTranslateIcon,
  PersonIcon,
  ProductIcon,
  TextIcon,
} from "@shopify/polaris-icons";
import { useCallback, useState, type ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { adminHome, canEnterAdmin, clearSession, currentUser, getToken } from "./api";
import { queryClient } from "./query";
import { openPortal } from "./services/auth";
import { useI18n } from "./i18n";
import { AiPage } from "./pages/AiPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { EvalPage } from "./pages/EvalPage";
import { ItemDetailPage } from "./pages/ItemDetailPage";
import { ItemsPage } from "./pages/ItemsPage";
import { LoginPage } from "./pages/LoginPage";
import { MetadataPage } from "./pages/MetadataPage";
import { PromptsPage } from "./pages/PromptsPage";
import { UsersPage } from "./pages/UsersPage";
import { ToastProvider } from "./toast";

/**
 * 后台已登录后的 Shopify Admin 式布局。
 */
function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { locale, setLocale, t } = useI18n();
  const user = currentUser();
  const [mobileNav, setMobileNav] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const admin = isAdminRole(user?.role ?? "viewer");
  const path = location.pathname;

  const go = useCallback(
    (url: string) => {
      setMobileNav(false);
      navigate(url);
    },
    [navigate],
  );

  const items = [
    { url: "/", label: t("admin.menu.dashboard"), icon: HomeIcon, onClick: () => go("/"), selected: path === "/" },
    {
      url: "/items",
      label: t("admin.menu.items"),
      icon: ProductIcon,
      onClick: () => go("/items"),
      selected: path.startsWith("/items"),
    },
    {
      url: "/documents",
      label: t("admin.menu.documents"),
      icon: InventoryIcon,
      onClick: () => go("/documents"),
      selected: path.startsWith("/documents"),
    },
    ...(admin
      ? [
          {
            url: "/categories",
            label: t("admin.menu.categories"),
            icon: CollectionIcon,
            onClick: () => go("/categories"),
            selected: path.startsWith("/categories"),
          },
          {
            url: "/users",
            label: t("admin.menu.users"),
            icon: PersonIcon,
            onClick: () => go("/users"),
            selected: path.startsWith("/users"),
          },
          {
            url: "/ai",
            label: t("admin.menu.ai"),
            icon: ChatIcon,
            onClick: () => go("/ai"),
            selected: path.startsWith("/ai"),
          },
        ]
      : []),
    ...(user?.role === "super_admin"
      ? [
          {
            url: "/metadata",
            label: t("admin.menu.metadata"),
            icon: DatabaseIcon,
            onClick: () => go("/metadata"),
            selected: path.startsWith("/metadata"),
          },
          {
            url: "/prompts",
            label: t("admin.menu.prompts"),
            icon: TextIcon,
            onClick: () => go("/prompts"),
            selected: path.startsWith("/prompts"),
          },
          {
            url: "/eval",
            label: t("admin.menu.eval"),
            icon: CodeIcon,
            onClick: () => go("/eval"),
            selected: path.startsWith("/eval"),
          },
        ]
      : []),
  ];

  const navigation = (
    <Navigation location={path}>
      <Navigation.Section
        title={t("admin.brand.title")}
        items={items.map(({ url, label, icon, onClick, selected }) => ({
          url,
          label,
          icon,
          onClick,
          selected,
        }))}
      />
      <Navigation.Section
        title={t("admin.brand.subtitle")}
        items={[
          {
            label: t("admin.header.enterPortal"),
            icon: ExternalIcon,
            onClick: () => {
              setMobileNav(false);
              void openPortal()
                .then((result) => window.open(result.portalUrl, "_blank", "noopener,noreferrer"))
                .catch((err: unknown) => {
                  window.alert(err instanceof Error ? err.message : t("admin.header.enterPortalFailed"));
                });
            },
          },
        ]}
      />
    </Navigation>
  );

  const userMenu = (
    <TopBar.UserMenu
      name={user?.displayName ?? t("admin.header.fallbackName")}
      detail={user?.username ?? ""}
      initials={(user?.displayName ?? "A").slice(0, 1).toUpperCase()}
      open={userMenuOpen}
      onToggle={() => setUserMenuOpen((v) => !v)}
      actions={[
        {
          items: [
            {
              content: t("common.logout"),
              onAction: () => {
                clearSession();
                queryClient.clear();
                navigate("/login");
              },
            },
          ],
        },
      ]}
    />
  );

  const secondaryMenu = (
    <TopBar.Menu
      open={langMenuOpen}
      onOpen={() => setLangMenuOpen(true)}
      onClose={() => setLangMenuOpen(false)}
      accessibilityLabel={`${t("common.lang.zh")} / ${t("common.lang.en")}`}
      activatorContent={<Icon source={LanguageTranslateIcon} />}
      actions={[
        {
          items: [
            {
              content: t("common.lang.zh"),
              active: locale === "zh",
              onAction: () => {
                if (locale !== "zh") setLocale("zh");
              },
            },
            {
              content: t("common.lang.en"),
              active: locale === "en",
              onAction: () => {
                if (locale !== "en") setLocale("en");
              },
            },
          ],
        },
      ]}
    />
  );

  const topBar = (
    <TopBar
      showNavigationToggle
      onNavigationToggle={() => setMobileNav((v) => !v)}
      userMenu={userMenu}
      secondaryMenu={secondaryMenu}
    />
  );

  return (
    <ToastProvider>
      {(toastMarkup) => (
        <Frame
          topBar={topBar}
          navigation={navigation}
          showMobileNavigation={mobileNav}
          onNavigationDismiss={() => setMobileNav(false)}
        >
          {toastMarkup}
          <div style={{ padding: "16px 20px 40px" }}>
            <Outlet />
          </div>
        </Frame>
      )}
    </ToastProvider>
  );
}

function RequireAdmin() {
  if (!getToken() || !canEnterAdmin(currentUser())) return <Navigate to="/login" replace />;
  return <Shell />;
}

function Home() {
  return <DashboardPage />;
}

function RequireFullAdmin(props: { children: ReactNode }) {
  if (!isAdminRole(currentUser()?.role ?? "viewer")) return <Navigate to={adminHome(currentUser())} replace />;
  return props.children;
}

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
      {
        path: "categories",
        element: (
          <RequireFullAdmin>
            <CategoriesPage />
          </RequireFullAdmin>
        ),
      },
      {
        path: "users",
        element: (
          <RequireFullAdmin>
            <UsersPage />
          </RequireFullAdmin>
        ),
      },
      {
        path: "ai",
        element: (
          <RequireFullAdmin>
            <AiPage />
          </RequireFullAdmin>
        ),
      },
      {
        path: "metadata",
        element: (
          <RequireSuperAdmin>
            <MetadataPage />
          </RequireSuperAdmin>
        ),
      },
      {
        path: "prompts",
        element: (
          <RequireSuperAdmin>
            <PromptsPage />
          </RequireSuperAdmin>
        ),
      },
      {
        path: "eval",
        element: (
          <RequireSuperAdmin>
            <EvalPage />
          </RequireSuperAdmin>
        ),
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
