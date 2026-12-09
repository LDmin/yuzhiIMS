import {
  Box,
  Button,
  Card,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Page,
  Pagination,
  Select,
  Tabs,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  cancelStocktake,
  createStocktake,
  listStocktakes,
  listWarehouses,
  postStocktake,
  reconcileBalances,
  updateStocktakeLines,
  type StocktakeRow,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type StocktakeSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc";
type StocktakeStatusTab = "all" | "draft" | "counting" | "posted" | "cancelled";

const PAGE_SIZE = 50;
const STATUS_TABS: StocktakeStatusTab[] = ["all", "draft", "counting", "posted", "cancelled"];

function stocktakeStatusLabel(t: (key: string) => string, status: string) {
  if (status === "draft" || status === "counting" || status === "posted" || status === "cancelled") {
    return t(`admin.stocktake.status.${status}`);
  }
  return status;
}

/**
 * 盘点录入与仓级/库位/流水对账。
 */
export function StocktakePage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState(0);
  const [warehouseId, setWarehouseId] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});

  const [search, setSearch] = useState("");
  const [selectedStatusTab, setSelectedStatusTab] = useState(0);
  const [sortSelected, setSortSelected] = useState<StocktakeSort[]>(["createdAt desc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  const stocktakes = useQuery({ queryKey: queryKeys.stocktakes, queryFn: listStocktakes });
  const reconcile = useQuery({
    queryKey: queryKeys.reconcile(warehouseId),
    queryFn: () => reconcileBalances(warehouseId || undefined),
    enabled: tab === 1,
  });
  useLoadError(warehouses.error ?? stocktakes.error ?? reconcile.error, stocktakes.errorUpdatedAt, t("common.loadFailed"));

  const rows = stocktakes.data ?? [];
  const active = rows.find((row) => row.id === activeId) ?? null;
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.id })),
    [warehouses.data],
  );

  const statusTabs: TabProps[] = useMemo(
    () =>
      STATUS_TABS.map((status) => ({
        id: status,
        content: status === "all" ? t("admin.list.tab.all") : stocktakeStatusLabel(t, status),
        badge: String(status === "all" ? rows.length : rows.filter((row) => row.status === status).length),
      })),
    [rows, t],
  );

  const filteredRows = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const status = STATUS_TABS[selectedStatusTab] ?? "all";
    let next = status === "all" ? rows : rows.filter((row) => row.status === status);
    if (keyword) {
      next = next.filter((row) =>
        `${row.docNo} ${row.warehouse.code} ${row.warehouse.name} ${row.note ?? ""}`.toLowerCase().includes(keyword),
      );
    }
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "createdAt desc").split(" ") as ["createdAt" | "docNo", "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort((left, right) => {
      if (field === "createdAt") {
        return (new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()) * factor;
      }
      return left.docNo.localeCompare(right.docNo, undefined, { sensitivity: "base" }) * factor;
    });
  }, [rows, search, selectedStatusTab, sortSelected]);

  useEffect(() => {
    setPage(1);
  }, [search, selectedStatusTab, sortSelected]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, currentPage]);

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.documents.col.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.documents.col.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.orders.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.stocktakes });
    void queryClient.invalidateQueries({ queryKey: ["reconcile"] });
  };

  const createMutation = useMutation({
    mutationFn: () => createStocktake({ warehouseId: warehouseId || warehouseOptions[0]?.value || "" }),
    onSuccess: (row) => {
      setActiveId(row.id);
      setCounts(Object.fromEntries(row.lines.map((line) => [line.id, line.countedQty == null ? String(line.bookQty) : String(line.countedQty)])));
      refresh();
    },
  });
  const saveMutation = useMutation({
    mutationFn: (row: StocktakeRow) =>
      updateStocktakeLines(
        row.id,
        row.lines.map((line) => ({ id: line.id, countedQty: Number(counts[line.id] ?? line.bookQty) })),
      ),
    onSuccess: refresh,
  });
  const postMutation = useMutation({
    mutationFn: async (row: StocktakeRow) => {
      await updateStocktakeLines(
        row.id,
        row.lines.map((line) => ({ id: line.id, countedQty: Number(counts[line.id] ?? line.bookQty) })),
      );
      return postStocktake(row.id);
    },
    onSuccess: refresh,
  });
  const cancelMutation = useMutation({ mutationFn: cancelStocktake, onSuccess: refresh });

  function openRow(row: StocktakeRow) {
    setActiveId(row.id);
    setCounts(Object.fromEntries(row.lines.map((line) => [line.id, line.countedQty == null ? String(line.bookQty) : String(line.countedQty)])));
  }

  const open = active && (active.status === "draft" || active.status === "counting");

  return (
    <Page
      fullWidth
      title={t("admin.menu.stocktake")}
      primaryAction={
        tab === 0
          ? {
              content: t("admin.stocktake.create"),
              loading: createMutation.isPending,
              onAction: () =>
                void createMutation.mutateAsync().catch((error: unknown) => {
                  toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                }),
            }
          : undefined
      }
    >
      <Tabs
        tabs={[
          { id: "count", content: t("admin.menu.stocktake") },
          { id: "reconcile", content: t("admin.stocktake.reconcile") },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      <div style={{ height: 16 }} />
      {tab === 0 ? (
        <>
          <Card>
            <FormLayout>
              <Select
                label={t("admin.orders.warehouse")}
                options={warehouseOptions}
                value={warehouseId || warehouseOptions[0]?.value || ""}
                onChange={setWarehouseId}
              />
            </FormLayout>
          </Card>
          <div style={{ height: 16 }} />
          <Card padding="0">
            <IndexFilters
              queryValue={search}
              queryPlaceholder={t("admin.stocktake.searchPlaceholder")}
              onQueryChange={setSearch}
              onQueryClear={() => setSearch("")}
              cancelAction={{
                onAction: () => {
                  setSearch("");
                  setMode(IndexFiltersMode.Default);
                },
                disabled: false,
                loading: false,
              }}
              tabs={statusTabs}
              selected={selectedStatusTab}
              onSelect={setSelectedStatusTab}
              canCreateNewView={false}
              filters={[]}
              appliedFilters={[]}
              onClearAll={() => setSearch("")}
              mode={mode}
              setMode={setMode}
              sortOptions={sortOptions}
              sortSelected={sortSelected}
              onSort={(value) => setSortSelected(value as StocktakeSort[])}
              loading={stocktakes.isFetching}
            />
            <IndexTable
              itemCount={filteredRows.length}
              selectable={false}
              headings={[
                { title: t("admin.orders.col.docNo") },
                { title: t("admin.orders.warehouse") },
                { title: t("common.col.status") },
                { title: t("common.actions") },
              ]}
              loading={stocktakes.isLoading}
              emptyState={
                <EmptySearchResult title={t("admin.list.empty.title")} description={t("admin.list.empty.body")} withIllustration />
              }
            >
              {pageRows.map((row, index) => (
                <IndexTable.Row id={row.id} key={row.id} position={index} selected={row.id === activeId}>
                  <IndexTable.Cell>
                    <Text as="span" variant="bodyMd" fontWeight="semibold">
                      {row.docNo}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{row.warehouse.code}</IndexTable.Cell>
                  <IndexTable.Cell>{stocktakeStatusLabel(t, row.status)}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button size="slim" onClick={() => openRow(row)}>
                      {t("common.edit")}
                    </Button>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
            {filteredRows.length > PAGE_SIZE ? (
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
          {active ? (
            <>
              <div style={{ height: 16 }} />
              <Card>
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    {active.docNo} · {stocktakeStatusLabel(t, active.status)}
                    {active.postedDocNo ? ` · ${active.postedDocNo}` : ""}
                  </Text>
                  {open ? (
                    <InlineStack gap="200">
                      <Button
                        onClick={() =>
                          void saveMutation.mutateAsync(active).catch((error: unknown) => {
                            toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                          })
                        }
                        loading={saveMutation.isPending}
                      >
                        {t("admin.stocktake.saveCounts")}
                      </Button>
                      <Button
                        variant="primary"
                        loading={postMutation.isPending}
                        onClick={() =>
                          void postMutation.mutateAsync(active).catch((error: unknown) => {
                            toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                          })
                        }
                      >
                        {t("admin.stocktake.post")}
                      </Button>
                      <Button
                        tone="critical"
                        onClick={() =>
                          void cancelMutation.mutateAsync(active.id).catch((error: unknown) => {
                            toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                          })
                        }
                      >
                        {t("common.cancel")}
                      </Button>
                    </InlineStack>
                  ) : null}
                </InlineStack>
                <IndexTable
                  itemCount={active.lines.length}
                  selectable={false}
                  headings={[
                    { title: t("common.col.sku") },
                    { title: t("admin.stocktake.location") },
                    { title: t("admin.stocktake.book"), alignment: "end" },
                    { title: t("admin.stocktake.counted") },
                    { title: t("admin.stocktake.variance"), alignment: "end" },
                  ]}
                >
                  {active.lines.map((line, index) => {
                    const counted = Number(counts[line.id] ?? line.countedQty ?? line.bookQty);
                    const variance = Number.isFinite(counted) ? counted - line.bookQty : line.varianceQty;
                    return (
                      <IndexTable.Row id={line.id} key={line.id} position={index}>
                        <IndexTable.Cell>
                          {line.sku} {line.name}
                        </IndexTable.Cell>
                        <IndexTable.Cell>{line.locationCode}</IndexTable.Cell>
                        <IndexTable.Cell>{line.bookQty}</IndexTable.Cell>
                        <IndexTable.Cell>
                          {open ? (
                            <TextField
                              label={t("admin.stocktake.counted")}
                              labelHidden
                              value={counts[line.id] ?? ""}
                              onChange={(value) => setCounts((prev) => ({ ...prev, [line.id]: value }))}
                              autoComplete="off"
                            />
                          ) : (
                            line.countedQty ?? t("common.emDash")
                          )}
                        </IndexTable.Cell>
                        <IndexTable.Cell>{variance}</IndexTable.Cell>
                      </IndexTable.Row>
                    );
                  })}
                </IndexTable>
              </Card>
            </>
          ) : null}
        </>
      ) : (
        <Card>
          <FormLayout>
            <Select
              label={t("admin.orders.warehouse")}
              options={[{ label: t("admin.stocktake.allWarehouses"), value: "" }, ...warehouseOptions]}
              value={warehouseId}
              onChange={setWarehouseId}
            />
          </FormLayout>
          {(reconcile.data?.mismatches.length ?? 0) === 0 ? (
            <Text as="p">{t("admin.stocktake.noMismatch")}</Text>
          ) : (
            <IndexTable
              itemCount={reconcile.data?.mismatches.length ?? 0}
              selectable={false}
              headings={[
                { title: t("admin.orders.warehouse") },
                { title: t("common.col.sku") },
                { title: t("admin.stocktake.warehouseOnHand"), alignment: "end" },
                { title: t("admin.stocktake.locationOnHand"), alignment: "end" },
                { title: t("admin.stocktake.txnOnHand"), alignment: "end" },
              ]}
              loading={reconcile.isLoading}
            >
              {(reconcile.data?.mismatches ?? []).map((row, index) => (
                <IndexTable.Row id={`${row.warehouseId}-${row.sku}`} key={`${row.warehouseId}-${row.sku}`} position={index}>
                  <IndexTable.Cell>{row.warehouseCode}</IndexTable.Cell>
                  <IndexTable.Cell>
                    {row.sku} {row.name}
                  </IndexTable.Cell>
                  <IndexTable.Cell>{row.warehouseOnHand}</IndexTable.Cell>
                  <IndexTable.Cell>{row.locationOnHand}</IndexTable.Cell>
                  <IndexTable.Cell>{row.transactionOnHand}</IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
      )}
    </Page>
  );
}
