import { isAdminRole } from "@yuzhi/shared";
import { Frame, Icon, Navigation, TopBar } from "@shopify/polaris";
import {
  CashDollarIcon,
  ChatIcon,
  CodeIcon,
  DatabaseIcon,
  HomeIcon,
  LanguageTranslateIcon,
  OrderIcon,
  PersonIcon,
  ProductIcon,
  StoreIcon,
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
import { CustomersPage } from "./pages/CustomersPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { EvalPage } from "./pages/EvalPage";
import { FinancePage } from "./pages/FinancePage";
import { ItemDetailPage } from "./pages/ItemDetailPage";
import { ItemsPage } from "./pages/ItemsPage";
import { LoginPage } from "./pages/LoginPage";
import { MetadataPage } from "./pages/MetadataPage";
import { PromptsPage } from "./pages/PromptsPage";
import { PurchaseOrdersPage } from "./pages/PurchaseOrdersPage";
import { SalesOrdersPage } from "./pages/SalesOrdersPage";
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

  const inSection = (url: string) => path === url || path.startsWith(`${url}/`);

  // 对齐 Shopify Admin：订单 / 产品（系列、库存、采购）/ 客户，财务为本系统扩展。
  const productSubs = [
    ...(admin
      ? [{ url: "/categories", label: t("admin.menu.categories"), onClick: () => go("/categories") }]
      : []),
    { url: "/documents", label: t("admin.menu.documents"), onClick: () => go("/documents") },
    ...(admin || user?.canPurchase
      ? [{ url: "/purchase-orders", label: t("admin.menu.purchaseOrders"), onClick: () => go("/purchase-orders") }]
      : []),
  ];

  const primaryItems = [
    { url: "/", label: t("admin.menu.dashboard"), icon: HomeIcon, onClick: () => go("/"), selected: path === "/" },
    ...(admin || user?.canSales
      ? [
          {
            url: "/sales-orders",
            label: t("admin.menu.orders"),
            icon: OrderIcon,
            onClick: () => go("/sales-orders"),
            selected: inSection("/sales-orders"),
          },
        ]
      : []),
    {
      url: "/items",
      label: t("admin.menu.items"),
      icon: ProductIcon,
      onClick: () => go("/items"),
      selected:
        inSection("/items") ||
        inSection("/categories") ||
        inSection("/documents") ||
        inSection("/purchase-orders"),
      subNavigationItems: productSubs,
    },
    ...(admin || user?.canSales
      ? [
          {
            url: "/customers",
            label: t("admin.menu.customers"),
            icon: PersonIcon,
            onClick: () => go("/customers"),
            selected: inSection("/customers"),
          },
        ]
      : []),
    ...(admin || user?.canFinance
      ? [
          {
            url: "/finance",
            label: t("admin.menu.finance"),
            icon: CashDollarIcon,
            onClick: () => go("/finance"),
            selected: inSection("/finance"),
          },
        ]
      : []),
  ];

  const channelItems = [
    {
      label: t("admin.menu.onlineStore"),
      icon: StoreIcon,
      onClick: () => {
        setMobileNav(false);
        void openPortal()
          .then((result) => window.open(result.portalUrl, "_blank", "noopener,noreferrer"))
          .catch((err: unknown) => {
            window.alert(err instanceof Error ? err.message : t("admin.header.enterPortalFailed"));
          });
      },
    },
    ...(admin
      ? [
          {
            url: "/ai",
            label: t("admin.menu.agents"),
            icon: ChatIcon,
            onClick: () => go("/ai"),
            selected: path.startsWith("/ai"),
          },
        ]
      : []),
  ];

  const systemItems = [
    ...(admin
      ? [
          {
            url: "/users",
            label: t("admin.menu.users"),
            icon: PersonIcon,
            onClick: () => go("/users"),
            selected: path.startsWith("/users"),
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
      <Navigation.Section items={primaryItems} />
      <Navigation.Section title={t("admin.menu.salesChannels")} items={channelItems} />
      {systemItems.length ? <Navigation.Section title={t("admin.menu.system")} items={systemItems} /> : null}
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
      { path: "customers", element: <CustomersPage /> },
      { path: "purchase-orders", element: <PurchaseOrdersPage /> },
      { path: "sales-orders", element: <SalesOrdersPage /> },
      { path: "finance", element: <FinancePage /> },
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
