import { Frame, Icon, Navigation, TopBar } from "@shopify/polaris";
import {
  CodeIcon,
  DatabaseIcon,
  HomeIcon,
  LanguageTranslateIcon,
  OrganizationIcon,
  TextIcon,
} from "@shopify/polaris-icons";
import { useCallback, useState, type ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { canEnterPlatform, clearSession, currentUser, getToken } from "./api";
import { useI18n } from "./i18n";
import { queryClient } from "./query";
import { CompaniesPage } from "./pages/CompaniesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EvalPage } from "./pages/EvalPage";
import { LoginPage } from "./pages/LoginPage";
import { MetadataPage } from "./pages/MetadataPage";
import { PromptsPage } from "./pages/PromptsPage";
import { UsersPage } from "./pages/UsersPage";
import { ToastProvider } from "./toast";

/**
 * 平台管理壳：租户、费用到期、平台账号与超管配置。
 */
function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { locale, setLocale, t } = useI18n();
  const user = currentUser();
  const [mobileNav, setMobileNav] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const path = location.pathname;
  const superAdmin = true;

  const go = useCallback(
    (url: string) => {
      setMobileNav(false);
      navigate(url);
    },
    [navigate],
  );

  const items = [
    { url: "/", label: t("super.menu.dashboard"), icon: HomeIcon, onClick: () => go("/"), selected: path === "/" },
    {
      url: "/companies",
      label: t("super.menu.companies"),
      icon: OrganizationIcon,
      onClick: () => go("/companies"),
      selected: path.startsWith("/companies"),
      subNavigationItems: [
        {
          url: "/companies",
          label: t("super.menu.companiesList"),
          onClick: () => go("/companies"),
          selected: path === "/companies",
        },
        {
          url: "/companies/users",
          label: t("super.menu.users"),
          onClick: () => go("/companies/users"),
          matches: path.startsWith("/companies/users"),
          selected: path.startsWith("/companies/users"),
        },
      ],
    },
    ...(superAdmin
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
      <Navigation.Section items={items} />
    </Navigation>
  );

  const userMenu = (
    <TopBar.UserMenu
      name={user?.displayName ?? t("admin.header.fallbackName")}
      detail={user?.phone ?? ""}
      initials={(user?.displayName ?? "S").slice(0, 1).toUpperCase()}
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

  return (
    <ToastProvider>
      {(toastMarkup) => (
        <Frame
          topBar={
            <TopBar
              showNavigationToggle
              onNavigationToggle={() => setMobileNav((v) => !v)}
              userMenu={userMenu}
              secondaryMenu={secondaryMenu}
            />
          }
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

function RequirePlatform() {
  if (!getToken() || !canEnterPlatform(currentUser())) return <Navigate to="/login" replace />;
  return <Shell />;
}

function RequireSuperAdmin(props: { children: ReactNode }) {
  if (!canEnterPlatform(currentUser())) return <Navigate to="/" replace />;
  return props.children;
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/",
    element: <RequirePlatform />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "companies", element: <CompaniesPage /> },
      { path: "companies/users", element: <UsersPage /> },
      { path: "users", element: <Navigate to="/companies/users" replace /> },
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
