import {
  Badge,
  Box,
  Button,
  Card,
  ChoiceList,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Pagination,
  Select,
  Text,
  TextField,
  Thumbnail,
  useIndexResourceState,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type IndexTableProps,
  type TabProps,
} from "@shopify/polaris";
import { ImageIcon } from "@shopify/polaris-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { keepPreviousData, useLoadError } from "../query";
import {
  createPurchaseOrder,
  createSalesOrder,
  listCustomers,
  listSuppliers,
  listWarehouses,
} from "../services/erp";
import { listGroups } from "../services/groups";
import { createItem, listItems, type ItemListRow, type ProductListRow } from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type ProductView = "all" | "active" | "discontinued";
type CategoryOperator = "is" | "isNot";
type StockFilter = "ok" | "low" | "zero" | "";
type SortKey = "name" | "sku" | "onHand" | "available" | "inTransit" | "reorderPoint" | "gap" | "suggestedQty";
type SortDir = "asc" | "desc";
type ItemSort = `${SortKey} ${SortDir}`;
type QuickOrderKind = "purchase" | "sales";

const UNCATEGORIZED = "none";
const PAGE_SIZE = 50;
const VIEW_TABS: ProductView[] = ["all", "active", "discontinued"];
const SORT_KEYS: SortKey[] = ["name", "sku", "onHand", "available", "inTransit", "reorderPoint", "gap", "suggestedQty"];

/**
 * 产品列表：IndexFilters 标签 / 搜索 / 筛选 / 排序，保留分页与快捷下单。
 */
export function ItemsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { t } = useI18n();
  const user = currentUser();
  const admin = Boolean(user?.canManageOrg);
  const canPurchase = admin || Boolean(user?.canPurchase);
  const canSales = admin || Boolean(user?.canSales);
  const canPlan = canPurchase;
  const canSeeAvailable = admin || Boolean(user?.canSales) || Boolean(user?.canOutbound) || Boolean(user?.canQuery);
  const showActions = canPurchase || canSales;
  const queryClient = useQueryClient();
  const skipUrlWrite = useRef(true);
  const hydratingRef = useRef(false);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [categoryOperator, setCategoryOperator] = useState<CategoryOperator>("is");
  const [stockFilter, setStockFilter] = useState<StockFilter>("");
  const [sortSelected, setSortSelected] = useState<ItemSort[]>(["name asc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const [open, setOpen] = useState(false);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [productCode, setProductCode] = useState("");
  const [productName, setProductName] = useState("");
  const [abcClass, setAbcClass] = useState("B");
  const [unitCost, setUnitCost] = useState("10");
  const [categoryGroupId, setCategoryGroupId] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [quickKind, setQuickKind] = useState<QuickOrderKind | null>(null);
  const [quickItems, setQuickItems] = useState<ItemListRow[]>([]);
  const [quickPartner, setQuickPartner] = useState("");
  const [quickWarehouse, setQuickWarehouse] = useState("");
  const [quickQty, setQuickQty] = useState<Record<string, string>>({});
  const [quickPrice, setQuickPrice] = useState<Record<string, string>>({});
  const [quickNote, setQuickNote] = useState("");

  useEffect(() => {
    const next = parseItemsSearchParams(searchParams);
    hydratingRef.current = true;
    skipUrlWrite.current = true;
    setQuery(next.q);
    setDebounced(next.q);
    setSelectedTab(Math.max(0, VIEW_TABS.indexOf(next.view)));
    setCategoryFilter(next.category);
    setCategoryOperator(next.categoryOp);
    setStockFilter(next.stock);
    setSortSelected([`${next.sort} ${next.dir}` as ItemSort]);
    setPage(next.page);
    // 外链带参进入时展开筛选条，让已应用条件直接可见
    if (next.q || next.category.length || next.stock) {
      setMode(IndexFiltersMode.Filtering);
    }
  }, [searchParams, setMode]);

  useEffect(() => {
    const handle = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [query]);

  const view = VIEW_TABS[selectedTab] ?? "all";
  const [sortKey, sortDir] = (sortSelected[0] ?? "name asc").split(" ") as [SortKey, SortDir];

  const prevFilterKey = useRef("");
  useEffect(() => {
    const key = [debounced, view, categoryFilter.join(","), categoryOperator, stockFilter, sortSelected[0]].join("|");
    const changed = Boolean(prevFilterKey.current) && prevFilterKey.current !== key;
    prevFilterKey.current = key;
    if (changed && !hydratingRef.current && !skipUrlWrite.current) setPage(1);
  }, [debounced, view, categoryFilter, categoryOperator, stockFilter, sortSelected]);

  useEffect(() => {
    if (skipUrlWrite.current) {
      skipUrlWrite.current = false;
      hydratingRef.current = false;
      return;
    }
    const next = buildItemsSearchParams({
      q: debounced,
      view,
      category: categoryFilter,
      categoryOp: categoryOperator,
      stock: stockFilter,
      sort: sortKey,
      dir: sortDir,
      page,
    });
    if (next.toString() === searchParams.toString()) return;
    setSearchParams(next, { replace: true });
  }, [
    debounced,
    view,
    categoryFilter,
    categoryOperator,
    stockFilter,
    sortKey,
    sortDir,
    page,
    searchParams,
    setSearchParams,
  ]);

  const listParams = useMemo(
    () => ({
      q: debounced,
      status: (view === "all" ? "" : view) as "" | "active" | "discontinued",
      category: categoryFilter,
      categoryOp: categoryOperator,
      stock: canPlan ? stockFilter : ("" as StockFilter),
      sort: sortKey,
      dir: sortDir,
      page,
      pageSize: PAGE_SIZE,
    }),
    [debounced, view, categoryFilter, categoryOperator, stockFilter, canPlan, sortKey, sortDir, page],
  );

  const itemsQuery = useQuery({
    queryKey: queryKeys.items.list(listParams),
    queryFn: () => listItems(listParams),
    placeholderData: keepPreviousData,
  });
  const groupsQuery = useQuery({
    queryKey: queryKeys.groups("seasonal"),
    queryFn: () => listGroups("seasonal"),
  });
  const suppliersQuery = useQuery({
    queryKey: queryKeys.suppliers,
    queryFn: listSuppliers,
    enabled: canPurchase,
  });
  const customersQuery = useQuery({
    queryKey: queryKeys.customers,
    queryFn: listCustomers,
    enabled: canSales,
  });
  const warehousesQuery = useQuery({
    queryKey: queryKeys.warehouses,
    queryFn: listWarehouses,
    enabled: canPurchase || canSales,
  });
  useLoadError(itemsQuery.error, itemsQuery.errorUpdatedAt, t("common.loadFailed"));
  const pageProducts = itemsQuery.data?.products ?? [];
  const total = itemsQuery.data?.total ?? 0;
  const counts = itemsQuery.data?.counts ?? { all: 0, active: 0, discontinued: 0 };
  const categories = groupsQuery.data ?? [];
  const loading = itemsQuery.isLoading;
  const supplierOptions = useMemo(
    () => (suppliersQuery.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [suppliersQuery.data],
  );
  const customerOptions = useMemo(
    () => (customersQuery.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [customersQuery.data],
  );
  const warehouseOptions = useMemo(
    () => (warehousesQuery.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehousesQuery.data],
  );

  const createMutation = useMutation({
    mutationFn: createItem,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.items.all }),
  });
  const purchaseMutation = useMutation({
    mutationFn: createPurchaseOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });
  const salesMutation = useMutation({
    mutationFn: createSalesOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.salesOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });

  const visibleSortKeys = useMemo(() => {
    const keys: SortKey[] = ["name", "sku", "onHand"];
    if (canSeeAvailable) keys.push("available");
    if (canPlan) keys.push("inTransit");
    return keys;
  }, [canPlan, canSeeAvailable]);

  useEffect(() => {
    if (!visibleSortKeys.includes(sortKey)) setSortSelected(["name asc"]);
  }, [sortKey, visibleSortKeys]);

  useEffect(() => {
    if (!canPlan && stockFilter) setStockFilter("");
  }, [canPlan, stockFilter]);

  const tabs: TabProps[] = useMemo(
    () => [
      { id: "all", content: t("admin.items.tab.all"), badge: String(counts.all) },
      { id: "active", content: t("admin.items.status.listed"), badge: String(counts.active) },
      { id: "discontinued", content: t("admin.items.status.unlisted"), badge: String(counts.discontinued) },
    ],
    [counts, t],
  );

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);

  const { selectedResources, allResourcesSelected, handleSelectionChange, clearSelection } =
    useIndexResourceState(pageProducts as unknown as Array<{ [key: string]: unknown }>, {
      resourceIDResolver: (resource) => String(resource.id),
    });

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(() => {
    const labels: Record<SortKey, string> = {
      name: t("common.col.name"),
      sku: t("admin.items.col.productCode"),
      onHand: t("common.col.onHand"),
      available: t("common.col.available"),
      inTransit: t("common.col.inTransit"),
      reorderPoint: t("common.col.reorderPoint"),
      gap: t("common.col.gap"),
      suggestedQty: t("common.col.suggestedQty"),
    };
    return visibleSortKeys.flatMap((key) => [
      { label: labels[key], value: `${key} asc`, directionLabel: t("admin.items.sort.asc") },
      { label: labels[key], value: `${key} desc`, directionLabel: t("admin.items.sort.desc") },
    ]);
  }, [t, visibleSortKeys]);

  const filters: IndexFiltersProps["filters"] = [
    {
      key: "category",
      label: t("admin.items.category"),
      filter: (
        <FormLayout>
          <ChoiceList
            title={t("admin.items.filter.is")}
            titleHidden
            choices={[
              { label: t("admin.items.filter.is"), value: "is" },
              { label: t("admin.items.filter.isNot"), value: "isNot" },
            ]}
            selected={[categoryOperator]}
            onChange={(value) => setCategoryOperator(value[0] === "isNot" ? "isNot" : "is")}
          />
          <ChoiceList
            title={t("admin.items.category")}
            titleHidden
            allowMultiple
            choices={[
              { label: t("admin.items.categoryNone"), value: UNCATEGORIZED },
              ...categories.map((row) => ({ label: row.name, value: row.id })),
            ]}
            selected={categoryFilter}
            onChange={setCategoryFilter}
          />
        </FormLayout>
      ),
      shortcut: true,
    },
    ...(canPlan
      ? [
          {
            key: "stock",
            label: t("admin.items.col.stockEnough"),
            filter: (
              <ChoiceList
                title={t("admin.items.col.stockEnough")}
                titleHidden
                choices={[
                  { label: t("admin.item.status.ok"), value: "ok" },
                  { label: t("admin.item.status.low"), value: "low" },
                  { label: t("admin.dashboard.stat.zeroStock"), value: "zero" },
                ]}
                selected={stockFilter ? [stockFilter] : []}
                onChange={(value) => setStockFilter((value[0] as StockFilter) || "")}
              />
            ),
            shortcut: true,
          },
        ]
      : []),
  ];

  const appliedFilters: IndexFiltersProps["appliedFilters"] = [];
  if (categoryFilter.length) {
    const labels = categoryFilter.map((id) =>
      id === UNCATEGORIZED ? t("admin.items.categoryNone") : (categories.find((row) => row.id === id)?.name ?? id),
    );
    appliedFilters.push({
      key: "category",
      label: t(categoryOperator === "is" ? "admin.items.filter.categoryIs" : "admin.items.filter.categoryIsNot", {
        value: labels.join(", "),
      }),
      onRemove: () => {
        setCategoryFilter([]);
        setCategoryOperator("is");
      },
    });
  }
  if (stockFilter) {
    const value =
      stockFilter === "ok"
        ? t("admin.item.status.ok")
        : stockFilter === "low"
          ? t("admin.item.status.low")
          : t("admin.dashboard.stat.zeroStock");
    appliedFilters.push({
      key: "stock",
      label: t("admin.items.filter.stockIs", { value }),
      onRemove: () => setStockFilter(""),
    });
  }

  function goPurchase(items: ItemListRow[]) {
    if (!items.length) return;
    const params = new URLSearchParams();
    const skus = [...new Set(items.map((row) => row.sku).filter(Boolean))];
    if (skus.length === 1) params.set("sku", skus[0]!);
    else if (skus.length > 1) params.set("skus", skus.join(","));
    const supplier = items.find((row) => row.supplier?.code)?.supplier?.code;
    if (supplier) params.set("supplier", supplier);
    navigate(`/purchase-orders/new?${params.toString()}`);
  }

  function openQuickOrder(kind: QuickOrderKind, items: ItemListRow[]) {
    if (!items.length) return;
    if (kind === "purchase") {
      goPurchase(items);
      return;
    }
    const qtyMap: Record<string, string> = {};
    const priceMap: Record<string, string> = {};
    for (const item of items) {
      qtyMap[item.id] = "1";
      const price = item.unitCost;
      priceMap[item.id] = price ? String(price) : "";
    }
    setQuickItems(items);
    setQuickKind(kind);
    setQuickQty(qtyMap);
    setQuickPrice(priceMap);
    setQuickNote("");
    setQuickPartner(customerOptions[0]?.value || "");
    setQuickWarehouse(warehouseOptions[0]?.value || "");
  }

  function closeQuickOrder() {
    setQuickKind(null);
    setQuickItems([]);
  }

  async function submitQuickOrder() {
    if (!quickKind || !quickItems.length) return;
    const orderLines = quickItems
      .map((item) => ({
        sku: item.sku,
        qty: Number(quickQty[item.id] ?? "0"),
        price: quickPrice[item.id]?.trim() ? Number(quickPrice[item.id]) : undefined,
      }))
      .filter((line) => line.sku && line.qty > 0);
    if (!quickPartner || !orderLines.length) {
      toast.error(t("admin.orders.validation.lines"));
      return;
    }
    try {
      if (quickKind === "purchase") {
        const order = await purchaseMutation.mutateAsync({
          supplierCode: quickPartner,
          warehouseCode: quickWarehouse || undefined,
          note: quickNote.trim() || undefined,
          lines: orderLines,
        });
        toast.success(t("admin.items.quick.purchaseCreated", { docNo: order.docNo }));
        closeQuickOrder();
        navigate("/purchase-orders");
        return;
      }
      const order = await salesMutation.mutateAsync({
        customerCode: quickPartner,
        warehouseCode: quickWarehouse || undefined,
        note: quickNote.trim() || undefined,
        lines: orderLines,
      });
      toast.success(t("admin.items.quick.salesCreated", { docNo: order.docNo }));
      closeQuickOrder();
      navigate("/sales-orders");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  async function submitItem() {
    try {
      const created = await createMutation.mutateAsync({
        sku,
        name,
        abcClass,
        unitCost: Number(unitCost),
        ...(categoryGroupId ? { categoryGroupId } : {}),
        ...(productCode.trim() ? { productCode: productCode.trim() } : {}),
        ...(productName.trim() ? { productName: productName.trim() } : {}),
      });
      toast.success(t("admin.items.createSuccess"));
      setOpen(false);
      setSku("");
      setName("");
      setProductCode("");
      setProductName("");
      setAbcClass("B");
      setUnitCost("10");
      setCategoryGroupId("");
      navigate(`/items/${created.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.items.createFailed"));
    }
  }

  const headings = [
    { title: t("admin.items.col.product") },
    { title: t("admin.items.category") },
    { title: t("common.col.onHand"), alignment: "end" as const },
    ...(canSeeAvailable ? [{ title: t("common.col.available"), alignment: "end" as const }] : []),
    ...(canPlan
      ? [
          { title: t("common.col.inTransit"), alignment: "end" as const },
          { title: t("admin.items.col.stockEnough") },
        ]
      : []),
    { title: t("common.col.status") },
    ...(showActions ? [{ title: t("common.actions") }] : []),
  ] as unknown as IndexTableProps["headings"];

  function renderProductMetrics(row: ProductListRow): ReactNode[] {
    const cells: ReactNode[] = [
      <IndexTable.Cell key="onHand">
        <Text as="span" alignment="end" numeric tone={row.onHand <= 0 ? "critical" : undefined}>
          {qty(row.onHand, 0)}
        </Text>
      </IndexTable.Cell>,
    ];
    if (canSeeAvailable) {
      cells.push(
        <IndexTable.Cell key="available">
          <Text as="span" alignment="end" numeric tone={row.available <= 0 ? "critical" : undefined}>
            {qty(row.available, 0)}
          </Text>
        </IndexTable.Cell>,
      );
    }
    if (canPlan) {
      cells.push(
        <IndexTable.Cell key="inTransit">
          <Text as="span" alignment="end" numeric>
            {qty(row.inTransit, 0)}
          </Text>
        </IndexTable.Cell>,
        <IndexTable.Cell key="enough">
          {row.belowReorderCount > 0 ? (
            <Badge tone="warning">{t("admin.items.variantsLow", { n: row.belowReorderCount })}</Badge>
          ) : (
            <Badge tone="success">{t("admin.item.status.ok")}</Badge>
          )}
        </IndexTable.Cell>,
      );
    }
    return cells;
  }

  function renderSkuMetrics(row: ItemListRow): ReactNode[] {
    const cells: ReactNode[] = [
      <IndexTable.Cell key="onHand">
        <Text as="span" alignment="end" numeric tone={row.onHand <= 0 ? "critical" : undefined}>
          {qty(row.onHand, 0)}
        </Text>
      </IndexTable.Cell>,
    ];
    if (canSeeAvailable) {
      cells.push(
        <IndexTable.Cell key="available">
          <Text as="span" alignment="end" numeric tone={row.available <= 0 ? "critical" : undefined}>
            {qty(row.available, 0)}
          </Text>
        </IndexTable.Cell>,
      );
    }
    if (canPlan) {
      cells.push(
        <IndexTable.Cell key="inTransit">
          <Text as="span" alignment="end" numeric>
            {qty(row.inTransit, 0)}
          </Text>
        </IndexTable.Cell>,
        <IndexTable.Cell key="enough">
          {row.snapshot == null ? (
            <Text as="span" tone="subdued">
              —
            </Text>
          ) : row.belowReorder ? (
            <Badge tone="warning">{t("admin.item.status.low")}</Badge>
          ) : (
            <Badge tone="success">{t("admin.item.status.ok")}</Badge>
          )}
        </IndexTable.Cell>,
      );
    }
    return cells;
  }

  let rowPosition = 0;
  const rowMarkup = pageProducts.flatMap((product) => {
    const isOpen = Boolean(expanded[product.id]);
    const productRow = (
      <IndexTable.Row
        id={product.id}
        key={product.id}
        position={rowPosition++}
        selected={selectedResources.includes(product.id)}
        onClick={() => {
          const first = product.skus[0];
          if (first) navigate(`/items/${first.id}`);
        }}
      >
        <IndexTable.Cell>
          <InlineStack gap="200" blockAlign="center" wrap={false}>
            <div
              onClick={(event) => {
                event.stopPropagation();
                setExpanded((current) => ({ ...current, [product.id]: !current[product.id] }));
              }}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <Button size="slim" variant="plain">
                {`${isOpen ? "▾" : "▸"} ${product.variantCount}`}
              </Button>
            </div>
            <ProductCell
              name={product.name}
              code={product.code}
              thumb={product.images[0]?.url}
            />
          </InlineStack>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span">{product.category?.name ?? t("admin.items.categoryNone")}</Text>
        </IndexTable.Cell>
        {renderProductMetrics(product)}
        <IndexTable.Cell>
          {product.status === "active" ? (
            <Badge tone="success">{t("admin.items.status.listed")}</Badge>
          ) : (
            <Badge>{t("admin.items.status.unlisted")}</Badge>
          )}
        </IndexTable.Cell>
        {showActions ? (
          <IndexTable.Cell>
            <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
              <InlineStack gap="200" wrap={false}>
                {canPurchase ? (
                  <Button size="slim" onClick={() => openQuickOrder("purchase", product.skus)}>
                    {t("admin.items.action.purchase")}
                  </Button>
                ) : null}
                {canSales ? (
                  <Button size="slim" onClick={() => openQuickOrder("sales", product.skus)}>
                    {t("admin.items.action.sales")}
                  </Button>
                ) : null}
              </InlineStack>
            </div>
          </IndexTable.Cell>
        ) : null}
      </IndexTable.Row>
    );

    if (!isOpen) return [productRow];

    const skuRows = product.skus.map((skuRow) => (
      <IndexTable.Row
        id={`${product.id}:${skuRow.id}`}
        key={`${product.id}:${skuRow.id}`}
        position={rowPosition++}
        onClick={() => navigate(`/items/${skuRow.id}`)}
      >
        <IndexTable.Cell>
          <div style={{ paddingLeft: 28 }}>
            <Text as="span" variant="bodyMd" fontWeight="semibold">
              {skuRow.sku}
            </Text>
            <Text as="p" tone="subdued" variant="bodySm">
              {[skuRow.color, skuRow.size].filter(Boolean).join(" · ") || skuRow.name}
            </Text>
          </div>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" tone="subdued">
            {[skuRow.color, skuRow.size].filter(Boolean).join(" / ") || "—"}
          </Text>
        </IndexTable.Cell>
        {renderSkuMetrics(skuRow)}
        <IndexTable.Cell>
          {skuRow.status === "active" ? (
            <Badge tone="success">{t("admin.items.status.listed")}</Badge>
          ) : (
            <Badge>{t("admin.items.status.unlisted")}</Badge>
          )}
        </IndexTable.Cell>
        {showActions ? (
          <IndexTable.Cell>
            <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
              <InlineStack gap="200" wrap={false}>
                {canPurchase ? (
                  <Button size="slim" onClick={() => openQuickOrder("purchase", [skuRow])}>
                    {t("admin.items.action.purchase")}
                  </Button>
                ) : null}
                {canSales ? (
                  <Button size="slim" onClick={() => openQuickOrder("sales", [skuRow])}>
                    {t("admin.items.action.sales")}
                  </Button>
                ) : null}
              </InlineStack>
            </div>
          </IndexTable.Cell>
        ) : null}
      </IndexTable.Row>
    ));

    return [productRow, ...skuRows];
  });

  const bulkActions = [
    {
      content: t("admin.items.bulk.open"),
      onAction: () => {
        const product = pageProducts.find((row) => row.id === selectedResources[0]);
        const first = product?.skus[0];
        if (first) navigate(`/items/${first.id}`);
      },
    },
    ...(canPurchase
      ? [
          {
            content: t("admin.items.bulk.purchase"),
            onAction: () => {
              const selected = pageProducts
                .filter((row) => selectedResources.includes(row.id))
                .flatMap((row) => row.skus);
              openQuickOrder("purchase", selected);
            },
          },
        ]
      : []),
    ...(canSales
      ? [
          {
            content: t("admin.items.bulk.sales"),
            onAction: () => {
              const selected = pageProducts
                .filter((row) => selectedResources.includes(row.id))
                .flatMap((row) => row.skus);
              openQuickOrder("sales", selected);
            },
          },
        ]
      : []),
  ];

  return (
    <Page
      fullWidth
      title={t("admin.menu.items")}
      primaryAction={
        admin
          ? {
              content: t("admin.items.create"),
              onAction: () => {
                void groupsQuery.refetch();
                setOpen(true);
              },
            }
          : undefined
      }
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder={t("admin.items.searchPlaceholder")}
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          cancelAction={{
            onAction: () => {
              setQuery("");
              setCategoryFilter([]);
              setCategoryOperator("is");
              setStockFilter("");
              clearSelection();
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
          tabs={tabs}
          selected={selectedTab}
          onSelect={(index) => {
            setSelectedTab(index);
            clearSelection();
          }}
          canCreateNewView={false}
          filters={filters}
          appliedFilters={appliedFilters}
          onClearAll={() => {
            setCategoryFilter([]);
            setCategoryOperator("is");
            setStockFilter("");
          }}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as ItemSort[])}
          loading={itemsQuery.isFetching}
        />
        <IndexTable
          resourceName={{
            singular: t("admin.items.resource.singular"),
            plural: t("admin.items.resource.plural"),
          }}
          itemCount={total}
          selectedItemsCount={allResourcesSelected ? "All" : selectedResources.length}
          onSelectionChange={handleSelectionChange}
          headings={headings}
          loading={loading}
          emptyState={
            <EmptySearchResult title={t("admin.items.empty.title")} description={t("admin.items.empty.body")} withIllustration />
          }
          promotedBulkActions={selectedResources.length ? bulkActions : undefined}
        >
          {rowMarkup}
        </IndexTable>
        {total > PAGE_SIZE ? (
          <Box padding="300">
            <InlineStack align="center">
              <Pagination
                hasPrevious={currentPage > 1}
                onPrevious={() => setPage((value) => Math.max(1, value - 1))}
                hasNext={currentPage < pageCount}
                onNext={() => setPage((value) => Math.min(pageCount, value + 1))}
                label={`${currentPage} / ${pageCount}`}
              />
            </InlineStack>
          </Box>
        ) : null}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.items.createTitle")}
        primaryAction={{ content: t("common.save"), onAction: () => void submitItem(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField
              label={t("admin.items.col.productCode")}
              value={productCode}
              onChange={setProductCode}
              autoComplete="off"
              helpText={t("admin.items.productCodeHelp")}
            />
            <TextField
              label={t("admin.items.productName")}
              value={productName}
              onChange={setProductName}
              autoComplete="off"
            />
            <TextField label={t("common.col.sku")} value={sku} onChange={setSku} autoComplete="off" />
            <TextField label={t("common.col.name")} value={name} onChange={setName} autoComplete="off" />
            <Select
              label={t("admin.items.category")}
              options={[
                { label: t("admin.items.categoryNone"), value: "" },
                ...categories.map((row) => ({ label: `${row.name} (${row.code})`, value: row.id })),
              ]}
              value={categoryGroupId}
              onChange={setCategoryGroupId}
            />
            <Select
              label={t("common.col.abc")}
              options={["A", "B", "C"].map((value) => ({ value, label: value }))}
              value={abcClass}
              onChange={setAbcClass}
            />
            <TextField
              label={t("admin.items.unitCost")}
              type="number"
              value={unitCost}
              onChange={setUnitCost}
              autoComplete="off"
            />
          </FormLayout>
        </Modal.Section>
      </Modal>

      <Modal
        open={quickKind != null}
        onClose={closeQuickOrder}
        title={quickKind === "sales" ? t("admin.items.quick.salesTitle") : t("admin.items.quick.purchaseTitle")}
        primaryAction={{
          content: t("common.save"),
          onAction: () => void submitQuickOrder(),
          loading: purchaseMutation.isPending || salesMutation.isPending,
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: closeQuickOrder }]}
      >
        <Modal.Section>
          <FormLayout>
            <Select
              label={quickKind === "sales" ? t("admin.orders.customerCode") : t("admin.orders.supplierCode")}
              options={quickKind === "sales" ? customerOptions : supplierOptions}
              value={quickPartner}
              onChange={setQuickPartner}
            />
            <Select
              label={t("admin.orders.warehouse")}
              options={warehouseOptions}
              value={quickWarehouse}
              onChange={setQuickWarehouse}
            />
            <TextField label={t("admin.orders.note")} value={quickNote} onChange={setQuickNote} autoComplete="off" />
            {quickItems.map((item) => (
              <InlineStack key={item.id} gap="300" wrap={false} blockAlign="end">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text as="p" variant="bodyMd" fontWeight="semibold" truncate>
                    {item.name}
                  </Text>
                  <Text as="p" tone="subdued" variant="bodySm">
                    {item.sku}
                  </Text>
                </div>
                <TextField
                  label={t("admin.orders.qty")}
                  type="number"
                  value={quickQty[item.id] ?? ""}
                  onChange={(value) => setQuickQty((current) => ({ ...current, [item.id]: value }))}
                  autoComplete="off"
                />
                <TextField
                  label={t("admin.orders.price")}
                  type="number"
                  value={quickPrice[item.id] ?? ""}
                  onChange={(value) => setQuickPrice((current) => ({ ...current, [item.id]: value }))}
                  autoComplete="off"
                />
              </InlineStack>
            ))}
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}

function ProductCell(props: { name: string; code: string; thumb?: string }) {
  return (
    <InlineStack gap="300" blockAlign="center" wrap={false}>
      <Thumbnail source={props.thumb || ImageIcon} alt={props.name} size="small" />
      <div>
        <Text as="span" variant="bodyMd" fontWeight="semibold">
          {props.name}
        </Text>
        <Text as="p" tone="subdued" variant="bodySm">
          {props.code}
        </Text>
      </div>
    </InlineStack>
  );
}

function parseView(value: string | null): ProductView {
  if (value === "active" || value === "discontinued") return value;
  return "all";
}

function parseStock(value: string | null): StockFilter {
  if (value === "ok" || value === "low" || value === "zero") return value;
  return "";
}

function parseSort(value: string | null): SortKey {
  if (value && SORT_KEYS.includes(value as SortKey)) return value as SortKey;
  return "name";
}

function parseDir(value: string | null): SortDir {
  return value === "desc" ? "desc" : "asc";
}

function parseItemsSearchParams(params: URLSearchParams) {
  const category = (params.get("category") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const pageRaw = Number(params.get("page") ?? "1");
  return {
    q: params.get("q")?.trim() ?? "",
    view: parseView(params.get("view")),
    category,
    categoryOp: params.get("categoryOp") === "isNot" ? ("isNot" as const) : ("is" as const),
    stock: parseStock(params.get("stock")),
    sort: parseSort(params.get("sort")),
    dir: parseDir(params.get("dir") ?? (params.get("sort") ? "desc" : "asc")),
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1,
  };
}

function buildItemsSearchParams(input: {
  q: string;
  view: ProductView;
  category: string[];
  categoryOp: CategoryOperator;
  stock: StockFilter;
  sort: SortKey;
  dir: SortDir;
  page: number;
}) {
  const params = new URLSearchParams();
  if (input.q) params.set("q", input.q);
  if (input.view !== "all") params.set("view", input.view);
  if (input.category.length) params.set("category", input.category.join(","));
  if (input.category.length && input.categoryOp !== "is") params.set("categoryOp", input.categoryOp);
  if (input.stock) params.set("stock", input.stock);
  if (!(input.sort === "name" && input.dir === "asc")) {
    params.set("sort", input.sort);
    params.set("dir", input.dir);
  }
  if (input.page > 1) params.set("page", String(input.page));
  return params;
}
