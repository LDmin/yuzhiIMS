import { Banner, Frame, Icon, Navigation, TopBar } from "@shopify/polaris";
import {
  BookOpenIcon,
  CashDollarIcon,
  ChatIcon,
  DatabaseIcon,
  DeliveryIcon,
  HomeIcon,
  InventoryIcon,
  LanguageTranslateIcon,
  LocationIcon,
  OrderIcon,
  OrganizationIcon,
  ProductIcon,
} from "@shopify/polaris-icons";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Navigate, Outlet, RouterProvider, createBrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { adminHome, canEnterAdmin, clearSession, currentUser, getToken, setSession } from "./api";
import { queryClient } from "./query";
import { useI18n } from "./i18n";
import { fetchMe } from "./services/auth";
import { AiPage } from "./pages/AiPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { CompanySetupPage } from "./pages/CompanySetupPage";
import { CustomersPage } from "./pages/CustomersPage";
import { DashboardPage } from "./pages/DashboardPage";
import { AuditLogPage } from "./pages/AuditLogPage";
import { DocsPage } from "./pages/DocsPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { JournalsPage } from "./pages/finance/JournalsPage";
import { PayablesPage } from "./pages/finance/PayablesPage";
import { PeriodsPage } from "./pages/finance/PeriodsPage";
import { ReceivablesPage } from "./pages/finance/ReceivablesPage";
import { ReportsPage } from "./pages/finance/ReportsPage";
import { ItemDetailPage } from "./pages/ItemDetailPage";
import { ItemProductPage } from "./pages/ItemProductPage";
import { ItemsPage } from "./pages/ItemsPage";
import { LoginPage } from "./pages/LoginPage";
import { OrgDepartmentsPage } from "./pages/OrgDepartmentsPage";
import { OrgMembersPage } from "./pages/OrgMembersPage";
import { PurchaseOrderCreatePage } from "./pages/PurchaseOrderCreatePage";
import { PurchaseOrdersPage } from "./pages/PurchaseOrdersPage";
import { PurchaseReceivePage } from "./pages/PurchaseReceivePage";
import { RegisterPage } from "./pages/RegisterPage";
import { ReturnsPage } from "./pages/ReturnsPage";
import { SalesOrderCreatePage } from "./pages/SalesOrderCreatePage";
import { SalesOrdersPage } from "./pages/SalesOrdersPage";
import { SsoPage } from "./pages/SsoPage";
import { StocktakeCountPage } from "./pages/StocktakeCountPage";
import { StocktakePage } from "./pages/StocktakePage";
import { SuppliersPage } from "./pages/SuppliersPage";
import { TransfersPage } from "./pages/TransfersPage";
import { WarehouseLayoutPage } from "./pages/WarehouseLayoutPage";
import { WarehousesPage } from "./pages/WarehousesPage";
import { ToastProvider } from "./toast";

/**
 * 后台布局：按 ERP 业务域组织侧栏（销售 / 采购 / 产品 / 库存 / 财务）。
 */
function Shell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { locale, setLocale, t } = useI18n();
  const [user, setUser] = useState(() => currentUser());
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    void fetchMe()
      .then((me) => {
        setSession(token, me);
        setUser(me);
      })
      .catch(() => undefined);
  }, []);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const admin = Boolean(user?.canManageOrg);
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

  const canApprovePurchase = admin || Boolean(user?.canApprovePurchase ?? user?.canApprove);
  const canApproveSales = admin || Boolean(user?.canApproveSales ?? user?.canApprove);
  const canSales = admin || Boolean(user?.canSales) || Boolean(user?.canOutbound) || canApproveSales;
  const canPurchase = admin || Boolean(user?.canPurchase) || Boolean(user?.canInbound) || canApprovePurchase;
  const canInventory =
    admin || Boolean(user?.canInbound) || Boolean(user?.canOutbound) || Boolean(user?.canStocktake) || Boolean(user?.canTransfer);
  const canFinance = admin || Boolean(user?.canFinance);
  const canOrg = Boolean(user?.canManageOrg && user.companyId);
  const canItems = Boolean(user?.canManageItems);
  const canDocuments = admin || Boolean(user?.canInbound) || Boolean(user?.canOutbound) || Boolean(user?.canAdjust);
  const canStocktake = admin || Boolean(user?.canStocktake);
  const canTransfer = admin || Boolean(user?.canTransfer) || Boolean(user?.canInbound) || Boolean(user?.canOutbound);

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
    ...(admin || user?.canPurchase || user?.canInbound || canApprovePurchase
      ? [{ url: "/purchase-orders", label: t("admin.menu.purchaseOrders"), onClick: () => go("/purchase-orders") }]
      : []),
    ...(admin || user?.canPurchase
      ? [{ url: "/purchase-returns", label: t("admin.menu.purchaseReturns"), onClick: () => go("/purchase-returns") }]
      : []),
    ...(admin || user?.canPurchase
      ? [{ url: "/suppliers", label: t("admin.menu.suppliers"), onClick: () => go("/suppliers") }]
      : []),
  ];

  const productSubs = [
    { url: "/items", label: t("admin.menu.allItems"), onClick: () => go("/items") },
    ...(canItems
      ? [{ url: "/categories", label: t("admin.menu.categories"), onClick: () => go("/categories") }]
      : []),
  ];

  const inventorySubs = [
    ...(canDocuments ? [{ url: "/documents", label: t("admin.menu.documents"), onClick: () => go("/documents") }] : []),
    ...(canStocktake ? [{ url: "/stocktakes", label: t("admin.menu.stocktake"), onClick: () => go("/stocktakes") }] : []),
    ...(canTransfer ? [{ url: "/transfers", label: t("admin.menu.transfers"), onClick: () => go("/transfers") }] : []),
  ];
  const inventoryHome = inventorySubs[0]?.url ?? "/documents";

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
              ...(inventorySubs.length
                ? [
                    {
                      url: inventoryHome,
                      label: t("admin.menu.inventory"),
                      icon: InventoryIcon,
                      onClick: () => go(inventoryHome),
                      selected: inSection("/documents") || inSection("/transfers") || inSection("/stocktakes"),
                      subNavigationItems: inventorySubs,
                    },
                  ]
                : []),
            ]
          : []),
        ...(canFinance
          ? [
              {
                url: "/finance/receivables",
                label: t("admin.menu.finance"),
                icon: CashDollarIcon,
                onClick: () => go("/finance/receivables"),
                selected: inSection("/finance"),
                subNavigationItems: [
                  { url: "/finance/receivables", label: t("admin.menu.finance.receivables"), onClick: () => go("/finance/receivables") },
                  { url: "/finance/payables", label: t("admin.menu.finance.payables"), onClick: () => go("/finance/payables") },
                  { url: "/finance/journals", label: t("admin.menu.finance.journals"), onClick: () => go("/finance/journals") },
                  { url: "/finance/reports", label: t("admin.menu.finance.reports"), onClick: () => go("/finance/reports") },
                  { url: "/finance/periods", label: t("admin.menu.finance.periods"), onClick: () => go("/finance/periods") },
                ],
              },
            ]
          : []),
      ];

  const orgSubs = [
    { url: "/org/departments", label: t("admin.menu.org.departments"), onClick: () => go("/org/departments") },
    { url: "/org/members", label: t("admin.menu.org.members"), onClick: () => go("/org/members") },
  ];

  const systemItems = [
    {
      url: "/docs",
      label: t("admin.menu.docs"),
      icon: BookOpenIcon,
      onClick: () => go("/docs"),
      selected: path.startsWith("/docs"),
    },
    ...(canOrg
      ? [
          {
            url: "/org/departments",
            label: t("admin.menu.org"),
            icon: OrganizationIcon,
            onClick: () => go("/org/departments"),
            selected: path.startsWith("/org"),
            subNavigationItems: orgSubs,
          },
        ]
      : []),
    ...(admin
      ? [
          {
            url: "/ai",
            label: t("admin.menu.agents"),
            icon: ChatIcon,
            onClick: () => go("/ai"),
            selected: path.startsWith("/ai"),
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
  ];

  const navigation = (
    <Navigation location={path}>
      <Navigation.Section items={primaryItems} />
      {systemItems.length ? <Navigation.Section title={t("admin.menu.system")} items={systemItems} /> : null}
    </Navigation>
  );

  const userMenu = (
    <TopBar.UserMenu
      name={user?.displayName ?? t("admin.header.fallbackName")}
      detail={user?.phone ?? ""}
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

function RequireCompanyAdmin(props: { children: ReactNode }) {
  if (!currentUser()?.canManageOrg) return <Navigate to={adminHome(currentUser())} replace />;
  return props.children;
}

function RequireItems(props: { children: ReactNode }) {
  if (!currentUser()?.canManageItems) return <Navigate to={adminHome(currentUser())} replace />;
  return props.children;
}

function RequireOrg(props: { children: ReactNode }) {
  const user = currentUser();
  if (user?.canManageOrg && user.companyId) return props.children;
  return <Navigate to={adminHome(user)} replace />;
}

/**
 * 路由级权限：侧栏隐藏不够，直达 URL 也要拦。组织管理员视为全开。
 */
function RequirePerm(props: {
  children: ReactNode;
  anyOf: Array<
    | "canManageOrg"
    | "canPurchase"
    | "canSales"
    | "canInbound"
    | "canOutbound"
    | "canFinance"
    | "canStocktake"
    | "canTransfer"
    | "canAdjust"
    | "canApprovePurchase"
    | "canApproveSales"
    | "canApprove"
  >;
}) {
  const user = currentUser();
  if (!user) return <Navigate to="/login" replace />;
  if (user.canManageOrg) return props.children;
  const ok = props.anyOf.some((key) => {
    if (key === "canApprovePurchase") return Boolean(user.canApprovePurchase ?? user.canApprove);
    if (key === "canApproveSales") return Boolean(user.canApproveSales ?? user.canApprove);
    if (key === "canApprove") return Boolean(user.canApprove || user.canApprovePurchase || user.canApproveSales);
    return Boolean(user[key]);
  });
  if (!ok) return <Navigate to={adminHome(user)} replace />;
  return props.children;
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  { path: "/sso", element: <SsoPage /> },
  /** 使用说明公开可读，无需登录。 */
  { path: "/docs", element: <DocsPage /> },
  {
    path: "/",
    element: <RequireAdmin />,
    children: [
      { index: true, element: <Home /> },
      { path: "company/new", element: <CompanySetupPage /> },
      { path: "items", element: <ItemsPage /> },
      {
        path: "items/new",
        element: (
          <RequireItems>
            <ItemProductPage />
          </RequireItems>
        ),
      },
      {
        path: "items/products/:productId",
        element: (
          <RequireItems>
            <ItemProductPage />
          </RequireItems>
        ),
      },
      { path: "items/:id", element: <ItemDetailPage /> },
      {
        path: "documents",
        element: (
          <RequirePerm anyOf={["canInbound", "canOutbound", "canAdjust"]}>
            <DocumentsPage />
          </RequirePerm>
        ),
      },
      {
        path: "stocktakes",
        element: (
          <RequirePerm anyOf={["canStocktake"]}>
            <StocktakePage />
          </RequirePerm>
        ),
      },
      {
        path: "stocktakes/:id",
        element: (
          <RequirePerm anyOf={["canStocktake"]}>
            <StocktakeCountPage />
          </RequirePerm>
        ),
      },
      {
        path: "audit",
        element: (
          <RequireCompanyAdmin>
            <AuditLogPage />
          </RequireCompanyAdmin>
        ),
      },
      {
        path: "customers",
        element: (
          <RequirePerm anyOf={["canSales"]}>
            <CustomersPage />
          </RequirePerm>
        ),
      },
      {
        path: "suppliers",
        element: (
          <RequirePerm anyOf={["canPurchase"]}>
            <SuppliersPage />
          </RequirePerm>
        ),
      },
      {
        path: "purchase-orders",
        element: (
          <RequirePerm anyOf={["canPurchase", "canInbound", "canApprovePurchase"]}>
            <PurchaseOrdersPage />
          </RequirePerm>
        ),
      },
      {
        path: "purchase-orders/new",
        element: (
          <RequirePerm anyOf={["canPurchase"]}>
            <PurchaseOrderCreatePage />
          </RequirePerm>
        ),
      },
      {
        path: "purchase-orders/:id/receive",
        element: (
          <RequirePerm anyOf={["canPurchase", "canInbound"]}>
            <PurchaseReceivePage />
          </RequirePerm>
        ),
      },
      {
        path: "sales-orders",
        element: (
          <RequirePerm anyOf={["canSales", "canOutbound", "canApproveSales"]}>
            <SalesOrdersPage />
          </RequirePerm>
        ),
      },
      {
        path: "sales-orders/new",
        element: (
          <RequirePerm anyOf={["canSales"]}>
            <SalesOrderCreatePage />
          </RequirePerm>
        ),
      },
      {
        path: "warehouses",
        element: (
          <RequirePerm anyOf={["canInbound", "canOutbound", "canStocktake", "canTransfer"]}>
            <WarehousesPage />
          </RequirePerm>
        ),
      },
      {
        path: "warehouses/:id/layout",
        element: (
          <RequirePerm anyOf={["canInbound", "canOutbound", "canStocktake", "canTransfer"]}>
            <WarehouseLayoutPage />
          </RequirePerm>
        ),
      },
      {
        path: "transfers",
        element: (
          <RequirePerm anyOf={["canTransfer", "canInbound", "canOutbound"]}>
            <TransfersPage />
          </RequirePerm>
        ),
      },
      {
        path: "sales-returns",
        element: (
          <RequirePerm anyOf={["canSales"]}>
            <ReturnsPage kind="sales" />
          </RequirePerm>
        ),
      },
      {
        path: "purchase-returns",
        element: (
          <RequirePerm anyOf={["canPurchase"]}>
            <ReturnsPage kind="purchase" />
          </RequirePerm>
        ),
      },
      { path: "returns", element: <Navigate to="/sales-returns" replace /> },
      { path: "finance", element: <Navigate to="/finance/receivables" replace /> },
      {
        path: "finance/receivables",
        element: (
          <RequirePerm anyOf={["canFinance"]}>
            <ReceivablesPage />
          </RequirePerm>
        ),
      },
      {
        path: "finance/payables",
        element: (
          <RequirePerm anyOf={["canFinance"]}>
            <PayablesPage />
          </RequirePerm>
        ),
      },
      {
        path: "finance/journals",
        element: (
          <RequirePerm anyOf={["canFinance"]}>
            <JournalsPage />
          </RequirePerm>
        ),
      },
      {
        path: "finance/reports",
        element: (
          <RequirePerm anyOf={["canFinance"]}>
            <ReportsPage />
          </RequirePerm>
        ),
      },
      {
        path: "finance/periods",
        element: (
          <RequirePerm anyOf={["canFinance"]}>
            <PeriodsPage />
          </RequirePerm>
        ),
      },
      { path: "docs", element: <Navigate to="/docs" replace /> },
      { path: "org", element: <Navigate to="/org/departments" replace /> },
      {
        path: "org/departments",
        element: (
          <RequireOrg>
            <OrgDepartmentsPage />
          </RequireOrg>
        ),
      },
      {
        path: "org/members",
        element: (
          <RequireOrg>
            <OrgMembersPage />
          </RequireOrg>
        ),
      },
      {
        path: "categories",
        element: (
          <RequireItems>
            <CategoriesPage />
          </RequireItems>
        ),
      },
      {
        path: "ai",
        element: (
          <RequireCompanyAdmin>
            <AiPage />
          </RequireCompanyAdmin>
        ),
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
