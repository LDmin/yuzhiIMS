import { isAdminRole } from "@yuzhi/shared";
import { Banner, Frame, Icon, Navigation, TopBar } from "@shopify/polaris";
import {
  CashDollarIcon,
  ChatIcon,
  CodeIcon,
  DatabaseIcon,
  DeliveryIcon,
  HomeIcon,
  InventoryIcon,
  LanguageTranslateIcon,
  LocationIcon,
  OrderIcon,
  OrganizationIcon,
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
import { CompaniesPage } from "./pages/CompaniesPage";
import { CompanySetupPage } from "./pages/CompanySetupPage";
import { CustomersPage } from "./pages/CustomersPage";
import { DashboardPage } from "./pages/DashboardPage";
import { AuditLogPage } from "./pages/AuditLogPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { EvalPage } from "./pages/EvalPage";
import { FinancePage } from "./pages/FinancePage";
import { ItemDetailPage } from "./pages/ItemDetailPage";
import { ItemsPage } from "./pages/ItemsPage";
import { LoginPage } from "./pages/LoginPage";
import { MetadataPage } from "./pages/MetadataPage";
import { OrgPage } from "./pages/OrgPage";
import { PromptsPage } from "./pages/PromptsPage";
import { PurchaseOrdersPage } from "./pages/PurchaseOrdersPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ReturnsPage } from "./pages/ReturnsPage";
import { SalesOrdersPage } from "./pages/SalesOrdersPage";
import { StocktakePage } from "./pages/StocktakePage";
import { SuppliersPage } from "./pages/SuppliersPage";
import { TransfersPage } from "./pages/TransfersPage";
import { WarehouseLayoutPage } from "./pages/WarehouseLayoutPage";
import { WarehousesPage } from "./pages/WarehousesPage";
import { UsersPage } from "./pages/UsersPage";
import { ToastProvider } from "./toast";

/**
 * 后台布局：按 ERP 业务域组织侧栏（销售 / 采购 / 产品 / 库存 / 财务）。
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
  const needsCompany = Boolean(user?.needsCompany);
  const path = location.pathname;

  const go = useCallback(
    (url: string) => {
      setMobileNav(false);
      navigate(url);
    },
    [navigate],
  );

  const inSection = (url: string) => path === url || path.startsWith(`${url}/`);

  if (needsCompany && path !== "/company/new") {
    return <Navigate to="/company/new" replace />;
  }

  const canSales = admin || Boolean(user?.canSales) || Boolean(user?.canOutbound);
  const canPurchase = admin || Boolean(user?.canPurchase) || Boolean(user?.canInbound);
  const canInventory = admin || Boolean(user?.canInbound) || Boolean(user?.canOutbound) || Boolean(user?.canStocktake) || Boolean(user?.canTransfer);
  const canFinance = admin || Boolean(user?.canFinance);
  const canOrg = admin || Boolean(user?.canManageOrg);

  const salesSubs = [
    { url: "/sales-orders", label: t("admin.menu.salesOrders"), onClick: () => go("/sales-orders") },
    ...(admin || user?.canSales
      ? [{ url: "/customers", label: t("admin.menu.customers"), onClick: () => go("/customers") }]
      : []),
    ...(admin || user?.canSales
      ? [{ url: "/sales-returns", label: t("admin.menu.salesReturns"), onClick: () => go("/sales-returns") }]
      : []),
  ];

  const purchaseSubs = [
    ...(admin || user?.canPurchase || user?.canInbound
      ? [{ url: "/purchase-orders", label: t("admin.menu.purchaseOrders"), onClick: () => go("/purchase-orders") }]
      : []),
    ...(admin || user?.canPurchase
      ? [{ url: "/suppliers", label: t("admin.menu.suppliers"), onClick: () => go("/suppliers") }]
      : []),
    ...(admin || user?.canPurchase
      ? [{ url: "/purchase-returns", label: t("admin.menu.purchaseReturns"), onClick: () => go("/purchase-returns") }]
      : []),
  ];

  const productSubs = [
    { url: "/items", label: t("admin.menu.allItems"), onClick: () => go("/items") },
    ...(admin
      ? [{ url: "/categories", label: t("admin.menu.categories"), onClick: () => go("/categories") }]
      : []),
  ];

  const inventorySubs = [
    { url: "/documents", label: t("admin.menu.documents"), onClick: () => go("/documents") },
    { url: "/stocktakes", label: t("admin.menu.stocktake"), onClick: () => go("/stocktakes") },
    ...(admin || user?.canInbound || user?.canOutbound
      ? [{ url: "/transfers", label: t("admin.menu.transfers"), onClick: () => go("/transfers") }]
      : []),
  ];

  const primaryItems = needsCompany
    ? [
        {
          url: "/company/new",
          label: t("admin.menu.companySetup"),
          icon: OrganizationIcon,
          onClick: () => go("/company/new"),
          selected: path.startsWith("/company"),
        },
      ]
    : [
        { url: "/", label: t("admin.menu.dashboard"), icon: HomeIcon, onClick: () => go("/"), selected: path === "/" },
        ...(canSales
          ? [
              {
                url: "/sales-orders",
                label: t("admin.menu.sales"),
                icon: OrderIcon,
                onClick: () => go("/sales-orders"),
                selected: inSection("/sales-orders") || inSection("/customers") || inSection("/sales-returns"),
                subNavigationItems: salesSubs,
              },
            ]
          : []),
        ...(canPurchase && purchaseSubs.length
          ? [
              {
                url: "/purchase-orders",
                label: t("admin.menu.purchase"),
                icon: DeliveryIcon,
                onClick: () => go(purchaseSubs[0]?.url ?? "/purchase-orders"),
                selected: inSection("/purchase-orders") || inSection("/suppliers") || inSection("/purchase-returns"),
                subNavigationItems: purchaseSubs,
              },
            ]
          : []),
        {
          url: "/items",
          label: t("admin.menu.items"),
          icon: ProductIcon,
          onClick: () => go("/items"),
          selected: inSection("/items") || inSection("/categories"),
          subNavigationItems: productSubs,
        },
        ...(canInventory
          ? [
              {
                url: "/warehouses",
                label: t("admin.menu.warehouses"),
                icon: LocationIcon,
                onClick: () => go("/warehouses"),
                selected: inSection("/warehouses"),
              },
              {
                url: "/documents",
                label: t("admin.menu.inventory"),
                icon: InventoryIcon,
                onClick: () => go("/documents"),
                selected: inSection("/documents") || inSection("/transfers") || inSection("/stocktakes"),
                subNavigationItems: inventorySubs,
              },
            ]
          : []),
        ...(canFinance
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

  const channelItems = needsCompany
    ? []
    : [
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
    ...(!admin && canOrg
      ? [
          {
            url: "/org",
            label: t("admin.menu.org"),
            icon: OrganizationIcon,
            onClick: () => go("/org"),
            selected: path.startsWith("/org"),
          },
        ]
      : []),
    ...(admin
      ? [
          {
            url: "/companies",
            label: t("admin.menu.companies"),
            icon: OrganizationIcon,
            onClick: () => go("/companies"),
            selected: path.startsWith("/companies"),
          },
          {
            url: "/users",
            label: t("admin.menu.users"),
            icon: PersonIcon,
            onClick: () => go("/users"),
            selected: path.startsWith("/users"),
          },
          {
            url: "/audit",
            label: t("admin.menu.audit"),
            icon: DatabaseIcon,
            onClick: () => go("/audit"),
            selected: path.startsWith("/audit"),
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
      {channelItems.length ? <Navigation.Section title={t("admin.menu.salesChannels")} items={channelItems} /> : null}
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
            {user?.companyGrace ? (
              <div style={{ marginBottom: 16 }}>
                <Banner tone="warning">
                  {t("admin.company.graceBanner", {
                    expiresAt: (user.companyExpiresAt ?? "").slice(0, 10),
                    company: user.companyName ?? "",
                  })}
                </Banner>
              </div>
            ) : null}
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

function RequireOrg(props: { children: ReactNode }) {
  const user = currentUser();
  if (user?.canManageOrg && user.companyId) return props.children;
  return <Navigate to={adminHome(user)} replace />;
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  {
    path: "/",
    element: <RequireAdmin />,
    children: [
      { index: true, element: <Home /> },
      { path: "company/new", element: <CompanySetupPage /> },
      { path: "items", element: <ItemsPage /> },
      { path: "items/:id", element: <ItemDetailPage /> },
      { path: "documents", element: <DocumentsPage /> },
      { path: "stocktakes", element: <StocktakePage /> },
      {
        path: "audit",
        element: (
          <RequireFullAdmin>
            <AuditLogPage />
          </RequireFullAdmin>
        ),
      },
      { path: "customers", element: <CustomersPage /> },
      { path: "suppliers", element: <SuppliersPage /> },
      { path: "purchase-orders", element: <PurchaseOrdersPage /> },
      { path: "sales-orders", element: <SalesOrdersPage /> },
      { path: "warehouses", element: <WarehousesPage /> },
      { path: "warehouses/:id/layout", element: <WarehouseLayoutPage /> },
      { path: "transfers", element: <TransfersPage /> },
      { path: "sales-returns", element: <ReturnsPage kind="sales" /> },
      { path: "purchase-returns", element: <ReturnsPage kind="purchase" /> },
      { path: "returns", element: <Navigate to="/sales-returns" replace /> },
      { path: "finance", element: <FinancePage /> },
      {
        path: "org",
        element: (
          <RequireOrg>
            <OrgPage />
          </RequireOrg>
        ),
      },
      {
        path: "companies",
        element: (
          <RequireFullAdmin>
            <CompaniesPage />
          </RequireFullAdmin>
        ),
      },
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
