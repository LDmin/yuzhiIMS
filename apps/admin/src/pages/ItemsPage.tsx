import {
  ActionList,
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
  Popover,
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
import { ImageIcon, MenuHorizontalIcon } from "@shopify/polaris-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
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
import {
  listItems,
  setItemListing,
  setProductListing,
  type ItemListRow,
  type ProductListRow,
} from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type ProductView = "all" | "active" | "discontinued";
type CategoryOperator = "is" | "isNot";
type StockFilter = "ok" | "low" | "zero" | "";
type SortKey = "name" | "sku" | "onHand" | "available" | "inTransit" | "reorderPoint" | "gap" | "suggestedQty";
type SortDir = "asc" | "desc";
type ItemSort = `${SortKey} ${SortDir}`;
type QuickOrderKind = "purchase" | "sales";
type ListingStatus = "active" | "discontinued";
type ListingTarget =
  | { kind: "product"; id: string; label: string; next: ListingStatus }
  | { kind: "sku"; id: string; label: string; next: ListingStatus }
  | { kind: "products"; ids: string[]; next: ListingStatus };

type RowAction = {
  content: string;
  tone?: "critical";
  onAction: () => void;
};

let openMenuId: string | null = null;
const menuListeners = new Set<(id: string | null) => void>();

function setOpenMenu(id: string | null) {
  openMenuId = id;
  menuListeners.forEach((listener) => listener(id));
}

/** 超过两个操作时，优先露出 primary，其余收进三个点。同时只打开一个菜单。 */
function RowActions({ primary, more }: { primary: RowAction[]; more: RowAction[] }) {
  const { t } = useI18n();
  const menuId = useId();
  const [activeId, setActiveId] = useState(openMenuId);
  const actions = [...primary, ...more];
  const inline = actions.length <= 2 ? actions : primary.length > 0 && primary.length <= 2 ? primary : actions.slice(0, 2);
  const overflow = actions.length <= 2 ? [] : primary.length > 0 && primary.length <= 2 ? more : actions.slice(2);
  const open = activeId === menuId;

  useEffect(() => {
    menuListeners.add(setActiveId);
    return () => {
      menuListeners.delete(setActiveId);
    };
  }, []);

  if (!actions.length) return null;

  return (
    <InlineStack gap="200" wrap={false} blockAlign="center">
      {inline.map((action) => (
        <Button key={action.content} size="slim" tone={action.tone} onClick={action.onAction}>
          {action.content}
        </Button>
      ))}
      {overflow.length ? (
        <Popover
          active={open}
          preferredAlignment="right"
          onClose={() => {
            if (openMenuId === menuId) setOpenMenu(null);
          }}
          activator={
            <Button
              size="slim"
              icon={MenuHorizontalIcon}
              accessibilityLabel={t("admin.items.moreActions")}
              onClick={() => setOpenMenu(open ? null : menuId)}
            />
          }
        >
          <ActionList
            actionRole="menuitem"
            items={overflow.map((action) => ({
              content: action.content,
              destructive: action.tone === "critical",
              onAction: () => {
                setOpenMenu(null);
                action.onAction();
              },
            }))}
          />
        </Popover>
      ) : null}
    </InlineStack>
  );
}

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
  const canItems = Boolean(user?.canManageItems);
  const canPurchase = admin || Boolean(user?.canPurchase);
  const canSales = admin || Boolean(user?.canSales);
  const canPlan = canPurchase;
  const canSeeAvailable = admin || Boolean(user?.canSales) || Boolean(user?.canOutbound) || Boolean(user?.canQuery);
  const showActions = canPurchase || canSales || canItems;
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

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [quickKind, setQuickKind] = useState<QuickOrderKind | null>(null);
  const [quickItems, setQuickItems] = useState<ItemListRow[]>([]);
  const [quickPartner, setQuickPartner] = useState("");
  const [quickWarehouse, setQuickWarehouse] = useState("");
  const [quickQty, setQuickQty] = useState<Record<string, string>>({});
  const [quickPrice, setQuickPrice] = useState<Record<string, string>>({});
  const [quickNote, setQuickNote] = useState("");
  const [listing, setListing] = useState<ListingTarget | null>(null);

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

  const listingMutation = useMutation({
    mutationFn: async (target: ListingTarget) => {
      if (target.kind === "sku") return setItemListing(target.id, target.next);
      if (target.kind === "product") return setProductListing(target.id, target.next);
      await Promise.all(target.ids.map((id) => setProductListing(id, target.next)));
    },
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

  function warehouseStock(item: ItemListRow, warehouseCode: string) {
    const code = warehouseCode.trim();
    if (!code) {
      return { onHand: item.onHand, available: item.available };
    }
    const wh = item.warehouseBalances?.find((row) => row.warehouseCode === code);
    if (wh) return { onHand: wh.onHand, available: wh.available };
    return { onHand: 0, available: 0 };
  }

  function clampSalesQty(raw: string, available: number) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return raw;
    const max = Math.max(0, Math.floor(available));
    if (n > max) return String(max);
    return raw;
  }

  function openProduct(product: ProductListRow) {
    const first = product.skus[0];
    if (!first) return;
    if (canItems && first.productId) {
      navigate(`/items/products/${product.id}`);
      return;
    }
    navigate(`/items/${first.id}`);
  }

  function openQuickOrder(kind: QuickOrderKind, items: ItemListRow[]) {
    if (!items.length) return;
    if (kind === "purchase") {
      goPurchase(items);
      return;
    }
    const warehouse = warehouseOptions[0]?.value || "";
    const qtyMap: Record<string, string> = {};
    const priceMap: Record<string, string> = {};
    for (const item of items) {
      const available = warehouseStock(item, warehouse).available;
      qtyMap[item.id] = available > 0 ? "1" : "0";
      const price = item.listPrice || item.unitCost;
      priceMap[item.id] = price ? String(price) : "";
    }
    setQuickItems(items);
    setQuickKind(kind);
    setQuickQty(qtyMap);
    setQuickPrice(priceMap);
    setQuickNote("");
    setQuickPartner(customerOptions[0]?.value || "");
    setQuickWarehouse(warehouse);
  }

  function onQuickWarehouseChange(code: string) {
    setQuickWarehouse(code);
    if (quickKind !== "sales") return;
    setQuickQty((current) => {
      const next: Record<string, string> = { ...current };
      for (const item of quickItems) {
        const available = warehouseStock(item, code).available;
        next[item.id] = clampSalesQty(current[item.id] ?? "0", available);
      }
      return next;
    });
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
    if (quickKind === "sales") {
      const over = quickItems.some((item) => {
        const line = orderLines.find((row) => row.sku === item.sku);
        if (!line) return false;
        return line.qty > warehouseStock(item, quickWarehouse).available + 1e-9;
      });
      if (over) {
        toast.error(t("admin.items.quick.qtyExceedsAvailable"));
        return;
      }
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
        onClick={() => setExpanded((current) => ({ ...current, [product.id]: !current[product.id] }))}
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
              <RowActions
                primary={[
                  ...(canPurchase
                    ? [{ content: t("admin.items.action.purchase"), onAction: () => openQuickOrder("purchase", product.skus) }]
                    : []),
                  ...(canSales && product.skus.some((row) => row.status === "active")
                    ? [
                        {
                          content: t("admin.items.action.sales"),
                          onAction: () => openQuickOrder("sales", product.skus.filter((row) => row.status === "active")),
                        },
                      ]
                    : []),
                ]}
                more={
                  canItems
                    ? [
                        {
                          content: t("admin.items.edit"),
                          onAction: () =>
                            navigate(
                              product.skus[0]?.productId
                                ? `/items/products/${product.id}`
                                : `/items/${product.skus[0]?.id ?? product.id}`,
                            ),
                        },
                        {
                          content: product.status === "active" ? t("admin.items.action.unlist") : t("admin.items.action.list"),
                          tone: product.status === "active" ? "critical" : undefined,
                          onAction: () =>
                            setListing({
                              kind: "product",
                              id: product.id,
                              label: product.name,
                              next: product.status === "active" ? "discontinued" : "active",
                            }),
                        },
                      ]
                    : []
                }
              />
            </div>
          </IndexTable.Cell>
        ) : null}
      </IndexTable.Row>
    );

    if (!isOpen) return [productRow];

    const skuRows = product.skus.map((skuRow) => {
      const skuKey = `${product.id}:${skuRow.id}`;
      return (
      <IndexTable.Row
        id={skuKey}
        key={skuKey}
        position={rowPosition++}
        selected={selectedResources.includes(product.id) || selectedResources.includes(skuKey)}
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
              <RowActions
                primary={[
                  ...(canPurchase
                    ? [{ content: t("admin.items.action.purchase"), onAction: () => openQuickOrder("purchase", [skuRow]) }]
                    : []),
                  ...(canSales && skuRow.status === "active"
                    ? [{ content: t("admin.items.action.sales"), onAction: () => openQuickOrder("sales", [skuRow]) }]
                    : []),
                ]}
                more={
                  canItems
                    ? [
                        {
                          content: t("admin.items.edit"),
                          onAction: () => navigate(`/items/${skuRow.id}`),
                        },
                        {
                          content: skuRow.status === "active" ? t("admin.items.action.unlist") : t("admin.items.action.list"),
                          tone: skuRow.status === "active" ? "critical" : undefined,
                          onAction: () =>
                            setListing({
                              kind: "sku",
                              id: skuRow.id,
                              label: skuRow.sku,
                              next: skuRow.status === "active" ? "discontinued" : "active",
                            }),
                        },
                      ]
                    : []
                }
              />
            </div>
          </IndexTable.Cell>
        ) : null}
      </IndexTable.Row>
      );
    });

    return [productRow, ...skuRows];
  });

  function selectedSkuRows() {
    const rows: ItemListRow[] = [];
    const seen = new Set<string>();
    for (const product of pageProducts) {
      const whole = selectedResources.includes(product.id);
      for (const sku of product.skus) {
        if (!whole && !selectedResources.includes(`${product.id}:${sku.id}`)) continue;
        if (seen.has(sku.id)) continue;
        seen.add(sku.id);
        rows.push(sku);
      }
    }
    return rows;
  }

  const bulkActions = [
    {
      content: t("admin.items.bulk.open"),
      onAction: () => {
        const picked = selectedSkuRows();
        const first = picked[0];
        if (!first) return;
        const product = pageProducts.find((row) => row.id === first.productId || row.skus.some((sku) => sku.id === first.id));
        if (product && selectedResources.includes(product.id)) openProduct(product);
        else navigate(`/items/${first.id}`);
      },
    },
    ...(canPurchase
      ? [
          {
            content: t("admin.items.bulk.purchase"),
            onAction: () => openQuickOrder("purchase", selectedSkuRows()),
          },
        ]
      : []),
    ...(canSales
      ? [
          {
            content: t("admin.items.bulk.sales"),
            onAction: () => openQuickOrder("sales", selectedSkuRows().filter((row) => row.status === "active")),
          },
        ]
      : []),
    ...(canItems && pageProducts.some((row) => selectedResources.includes(row.id) && row.status !== "active")
      ? [
          {
            content: t("admin.items.bulk.list"),
            onAction: () =>
              setListing({
                kind: "products",
                ids: pageProducts
                  .filter((row) => selectedResources.includes(row.id) && row.status !== "active")
                  .map((row) => row.id),
                next: "active",
              }),
          },
        ]
      : []),
    ...(canItems && pageProducts.some((row) => selectedResources.includes(row.id) && row.status === "active")
      ? [
          {
            content: t("admin.items.bulk.unlist"),
            onAction: () =>
              setListing({
                kind: "products",
                ids: pageProducts
                  .filter((row) => selectedResources.includes(row.id) && row.status === "active")
                  .map((row) => row.id),
                next: "discontinued",
              }),
          },
        ]
      : []),
  ];

  async function confirmListing() {
    if (!listing) return;
    try {
      await listingMutation.mutateAsync(listing);
      toast.success(listing.next === "active" ? t("admin.items.listing.doneList") : t("admin.items.listing.doneUnlist"));
      setListing(null);
      clearSelection();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.items.listing.failed"));
    }
  }

  const listingMessage = !listing
    ? ""
    : listing.kind === "products"
      ? t(listing.next === "active" ? "admin.items.listing.listBulk" : "admin.items.listing.unlistBulk", {
          n: listing.ids.length,
        })
      : listing.kind === "sku"
        ? t(listing.next === "active" ? "admin.items.listing.listSku" : "admin.items.listing.unlistSku", {
            sku: listing.label,
          })
        : t(listing.next === "active" ? "admin.items.listing.listProduct" : "admin.items.listing.unlistProduct", {
            name: listing.label,
          });

  return (
    <Page
      fullWidth
      title={t("admin.menu.items")}
      primaryAction={
        canItems
          ? {
              content: t("admin.items.create"),
              onAction: () => navigate("/items/new"),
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
        open={listing != null}
        onClose={() => {
          if (!listingMutation.isPending) setListing(null);
        }}
        title={listing?.next === "discontinued" ? t("admin.items.listing.unlistTitle") : t("admin.items.listing.listTitle")}
        primaryAction={{
          content: listing?.next === "discontinued" ? t("admin.items.action.unlist") : t("admin.items.action.list"),
          destructive: listing?.next === "discontinued",
          loading: listingMutation.isPending,
          onAction: () => void confirmListing(),
        }}
        secondaryActions={[
          { content: t("common.cancel"), disabled: listingMutation.isPending, onAction: () => setListing(null) },
        ]}
      >
        <Modal.Section>
          <Text as="p">{listingMessage}</Text>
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
              onChange={onQuickWarehouseChange}
            />
            <TextField label={t("admin.orders.note")} value={quickNote} onChange={setQuickNote} autoComplete="off" />
            {quickItems.map((item) => {
              const stock = warehouseStock(item, quickWarehouse);
              const maxQty = Math.max(0, Math.floor(stock.available));
              return (
                <InlineStack key={item.id} gap="300" wrap={false} blockAlign="end">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text as="p" variant="bodyMd" fontWeight="semibold" truncate>
                      {item.name}
                    </Text>
                    <Text as="p" tone="subdued" variant="bodySm">
                      {item.sku}
                    </Text>
                    {quickKind === "sales" ? (
                      <Text as="p" tone={stock.available <= 0 ? "critical" : "subdued"} variant="bodySm">
                        {t("admin.items.quick.warehouseStock", {
                          onHand: qty(stock.onHand, 0),
                          available: qty(stock.available, 0),
                        })}
                      </Text>
                    ) : null}
                  </div>
                  <TextField
                    label={t("admin.orders.qty")}
                    type="number"
                    min={quickKind === "sales" ? 0 : 1}
                    max={quickKind === "sales" ? maxQty : undefined}
                    step={1}
                    inputMode="numeric"
                    value={quickQty[item.id] ?? ""}
                    onChange={(value) =>
                      setQuickQty((current) => ({
                        ...current,
                        [item.id]:
                          quickKind === "sales" ? clampSalesQty(value, stock.available) : value,
                      }))
                    }
                    autoComplete="off"
                    error={
                      quickKind === "sales" && Number(quickQty[item.id] ?? "0") > maxQty
                        ? t("admin.items.quick.qtyExceedsAvailable")
                        : undefined
                    }
                  />
                  <TextField
                    label={t("admin.orders.price")}
                    type="number"
                    value={quickPrice[item.id] ?? ""}
                    onChange={(value) => setQuickPrice((current) => ({ ...current, [item.id]: value }))}
                    autoComplete="off"
                  />
                </InlineStack>
              );
            })}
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
