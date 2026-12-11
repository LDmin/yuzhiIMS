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
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createStocktake, listStocktakes, listWarehouses, reconcileBalances } from "../services/erp";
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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState(0);
  const [warehouseId, setWarehouseId] = useState("");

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
      { label: t("admin.stocktake.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.stocktake.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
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
      refresh();
      navigate(`/stocktakes/${row.id}`);
    },
  });

  return (
    <Page fullWidth title={t("admin.menu.stocktake")}>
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
            <InlineStack gap="300" blockAlign="end" wrap={false}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Select
                  label={t("admin.orders.warehouse")}
                  options={warehouseOptions}
                  value={warehouseId || warehouseOptions[0]?.value || ""}
                  onChange={setWarehouseId}
                />
              </div>
              <Button
                variant="primary"
                loading={createMutation.isPending}
                onClick={() =>
                  void createMutation.mutateAsync().catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
                  })
                }
              >
                {t("admin.stocktake.create")}
              </Button>
            </InlineStack>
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
                { title: t("admin.stocktake.time") },
                { title: t("common.col.status") },
                { title: t("common.actions") },
              ]}
              loading={stocktakes.isLoading}
              emptyState={
                <EmptySearchResult title={t("admin.list.empty.title")} description={t("admin.list.empty.body")} withIllustration />
              }
            >
              {pageRows.map((row, index) => (
                <IndexTable.Row id={row.id} key={row.id} position={index}>
                  <IndexTable.Cell>
                    <Text as="span" variant="bodyMd" fontWeight="semibold">
                      {row.docNo}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{row.warehouse.code}</IndexTable.Cell>
                  <IndexTable.Cell>{new Date(row.createdAt).toLocaleString()}</IndexTable.Cell>
                  <IndexTable.Cell>{stocktakeStatusLabel(t, row.status)}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button size="slim" onClick={() => navigate(`/stocktakes/${row.id}`)}>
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
            <div className="stocktake-lines">
            <IndexTable
              itemCount={reconcile.data?.mismatches.length ?? 0}
              selectable={false}
              headings={[
                { title: t("admin.orders.warehouse") },
                { title: t("common.col.sku") },
                { title: t("admin.stocktake.warehouseOnHand") },
                { title: t("admin.stocktake.locationOnHand") },
                { title: t("admin.stocktake.txnOnHand") },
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
            </div>
          )}
        </Card>
      )}
    </Page>
  );
}
