import {
  BlockStack,
  Box,
  Button,
  Card,
  EmptySearchResult,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Pagination,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { currentUser, qty } from "../api";
import { OrderActionConfirm, type OrderAction } from "../components/OrderActionConfirm";
import { OrderLinesPreview } from "../components/OrderLinesPreview";
import { useI18n } from "../i18n";
import { orderStatusLabel } from "../orderStatus";
import { useLoadError } from "../query";
import {
  cancelSalesOrder,
  closeSalesOrder,
  confirmSalesOrder,
  getSalesPicks,
  listSalesOrders,
  listWarehouseStockByLocation,
  rebuildSalesPicks,
  shipSalesOrder,
  unconfirmSalesOrder,
  type PickListRow,
  type SalesOrderRow,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/** lineId -> locationId -> qty string */
type ShipAlloc = Record<string, Record<string, string>>;
type LocStock = { locationId: string; locationCode: string; onHand: number };
type SoSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc";
type SoStatusTab = "all" | "draft" | "confirmed" | "partial" | "shipped" | "closed" | "cancelled";

const PAGE_SIZE = 50;
const STATUS_TABS: SoStatusTab[] = ["all", "draft", "confirmed", "partial", "shipped", "closed", "cancelled"];

/**
 * 销售订单列表：确认/发货；新建进入独立页面。
 */
export function SalesOrdersPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canSales = Boolean(user?.canManageOrg) || Boolean(user?.canSales);
  const canApprove = Boolean(user?.canManageOrg) || Boolean(user?.canApproveSales ?? user?.canApprove);
  const canShip = canSales || Boolean(user?.canOutbound);
  const query = useQuery({ queryKey: queryKeys.salesOrders, queryFn: listSalesOrders });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];

  const [search, setSearch] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [sortSelected, setSortSelected] = useState<SoSort[]>(["createdAt desc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const [shipOrder, setShipOrder] = useState<SalesOrderRow | null>(null);
  const [pickOrder, setPickOrder] = useState<SalesOrderRow | null>(null);
  const [picks, setPicks] = useState<PickListRow | null>(null);
  const [shipStocks, setShipStocks] = useState<Record<string, LocStock[]>>({});
  const [shipAlloc, setShipAlloc] = useState<ShipAlloc>({});
  const [shipLoading, setShipLoading] = useState(false);
  const [pending, setPending] = useState<{ id: string; docNo: string; action: OrderAction } | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.salesOrders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };
  const confirmMutation = useMutation({ mutationFn: confirmSalesOrder, onSuccess: refresh });
  const cancelMutation = useMutation({ mutationFn: cancelSalesOrder, onSuccess: refresh });
  const unconfirmMutation = useMutation({ mutationFn: unconfirmSalesOrder, onSuccess: refresh });
  const closeMutation = useMutation({ mutationFn: closeSalesOrder, onSuccess: refresh });
  const shipMutation = useMutation({
    mutationFn: ({
      id,
      lines: shipLines,
    }: {
      id: string;
      lines?: Array<{ lineId: string; qty: number; locationId?: string }>;
    }) => shipSalesOrder(id, shipLines),
    onSuccess: refresh,
  });

  function closeShipModal() {
    setShipOrder(null);
    setShipStocks({});
    setShipAlloc({});
    setShipLoading(false);
  }

  async function openShipModal(row: SalesOrderRow) {
    const lines = row.lines ?? [];
    if (!row.warehouse?.id || !lines.length) {
      toast.error(t("admin.orders.validation.lines"));
      return;
    }
    setShipOrder(row);
    setShipStocks({});
    setShipAlloc({});
    setShipLoading(true);
    try {
      const entries = await Promise.all(
        lines.map(async (line) => {
          const stocks = (await listWarehouseStockByLocation(row.warehouse.id, line.sku))
            .filter((loc) => loc.onHand > 0)
            .sort((a, b) => b.onHand - a.onHand || a.locationCode.localeCompare(b.locationCode))
            .map((loc) => ({
              locationId: loc.locationId,
              locationCode: loc.locationCode,
              onHand: loc.onHand,
            }));
          return [line.id, stocks] as const;
        }),
      );
      const nextStocks = Object.fromEntries(entries);
      const nextAlloc: ShipAlloc = {};
      for (const line of lines) {
        nextAlloc[line.id] = allocateShipQty(line.openQty, nextStocks[line.id] ?? []);
      }
      setShipStocks(nextStocks);
      setShipAlloc(nextAlloc);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.loadFailed"));
      setShipOrder(null);
    } finally {
      setShipLoading(false);
    }
  }

  const tabs: TabProps[] = useMemo(
    () =>
      STATUS_TABS.map((status) => ({
        id: status,
        content: status === "all" ? t("admin.list.tab.all") : orderStatusLabel(t, status),
        badge: String(status === "all" ? rows.length : rows.filter((row) => row.status === status).length),
      })),
    [rows, t],
  );

  const filteredRows = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const status = STATUS_TABS[selectedTab] ?? "all";
    let next = status === "all" ? rows : rows.filter((row) => row.status === status);
    if (keyword) {
      next = next.filter((row) => {
        const lineText = row.lines.map((line) => `${line.sku}`).join(" ");
        return `${row.docNo} ${row.customer.name} ${row.customer.code} ${row.note ?? ""} ${lineText}`
          .toLowerCase()
          .includes(keyword);
      });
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
  }, [rows, search, selectedTab, sortSelected]);

  useEffect(() => {
    setPage(1);
  }, [search, selectedTab, sortSelected]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, currentPage]);

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.documents.col.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.documents.col.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  async function submitShip() {
    if (!shipOrder) return;
    const partial: Array<{ lineId: string; qty: number; locationId: string }> = [];
    for (const line of shipOrder.lines) {
      const locs = shipStocks[line.id] ?? [];
      const alloc = shipAlloc[line.id] ?? {};
      let sum = 0;
      for (const loc of locs) {
        const value = Number(alloc[loc.locationId] ?? "0");
        if (!(value > 0)) continue;
        if (value > loc.onHand + 1e-9) {
          toast.error(t("admin.orders.shipQtyExceedsLoc"));
          return;
        }
        sum += value;
        partial.push({ lineId: line.id, qty: value, locationId: loc.locationId });
      }
      if (sum > line.openQty + 1e-9) {
        toast.error(t("admin.orders.shipQtyExceedsOpen"));
        return;
      }
    }
    if (!partial.length) {
      toast.error(t("admin.orders.validation.lines"));
      return;
    }
    try {
      await shipMutation.mutateAsync({ id: shipOrder.id, lines: partial });
      closeShipModal();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  function setLocQty(lineId: string, locationId: string, onHand: number, openQty: number, raw: string) {
    setShipAlloc((prev) => {
      const currentLine = { ...(prev[lineId] ?? {}) };
      const others = Object.entries(currentLine)
        .filter(([id]) => id !== locationId)
        .reduce((sum, [, value]) => sum + (Number(value) || 0), 0);
      const maxForLoc = Math.max(0, Math.min(onHand, openQty - others));
      const n = Number(raw);
      let next = raw;
      if (Number.isFinite(n) && n > 0) {
        next = String(Math.min(n, maxForLoc));
      } else if (raw.trim() !== "" && Number.isFinite(n) && n <= 0) {
        next = "0";
      }
      currentLine[locationId] = next;
      return { ...prev, [lineId]: currentLine };
    });
  }

  async function shipByPick() {
    if (!pickOrder || !(picks?.lines?.length)) return;
    try {
      for (const line of picks.lines) {
        await shipMutation.mutateAsync({
          id: pickOrder.id,
          lines: [{ lineId: line.orderLineId, qty: line.qty, locationId: line.locationId }],
        });
      }
      setPickOrder(null);
      setPicks(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  async function runPending() {
    if (!pending) return;
    const run =
      pending.action === "confirm"
        ? confirmMutation.mutateAsync
        : pending.action === "cancel"
          ? cancelMutation.mutateAsync
          : pending.action === "unconfirm"
            ? unconfirmMutation.mutateAsync
            : closeMutation.mutateAsync;
    try {
      await run(pending.id);
      setPending(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  return (
    <Page
      fullWidth
      title={t("admin.menu.orders")}
      primaryAction={
        canSales
          ? {
              content: t("admin.orders.add"),
              onAction: () => navigate("/sales-orders/new"),
            }
          : undefined
      }
    >
      <Card padding="0">
        <IndexFilters
          queryValue={search}
          queryPlaceholder={t("admin.orders.searchPlaceholder")}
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
          tabs={tabs}
          selected={selectedTab}
          onSelect={setSelectedTab}
          canCreateNewView={false}
          filters={[]}
          appliedFilters={[]}
          onClearAll={() => setSearch("")}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as SoSort[])}
          loading={query.isFetching}
        />
        <IndexTable
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("common.col.status") },
            { title: t("admin.orders.col.lines") },
            { title: t("admin.documents.col.time") },
            { title: t("common.actions") },
          ]}
          loading={query.isLoading}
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
              <IndexTable.Cell>{row.customer.name}</IndexTable.Cell>
              <IndexTable.Cell>{orderStatusLabel(t, row.status)}</IndexTable.Cell>
              <IndexTable.Cell>
                <OrderLinesPreview
                  lines={(row.lines ?? []).map((line) => ({
                    id: line.id,
                    text: `${line.sku} ${line.shippedQty ?? 0}/${line.qty}`,
                  }))}
                />
              </IndexTable.Cell>
              <IndexTable.Cell>{new Date(row.createdAt).toLocaleString()}</IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack gap="200">
                  {canApprove && row.status === "draft" ? (
                    <Button size="slim" onClick={() => setPending({ id: row.id, docNo: row.docNo, action: "confirm" })}>
                      {t("admin.orders.confirm")}
                    </Button>
                  ) : null}
                  {canSales && row.status === "draft" ? (
                    <Button size="slim" tone="critical" onClick={() => setPending({ id: row.id, docNo: row.docNo, action: "cancel" })}>
                      {t("admin.orders.cancel")}
                    </Button>
                  ) : null}
                  {canShip && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button
                      size="slim"
                      onClick={() => {
                        setPickOrder(row);
                        void getSalesPicks(row.id)
                          .then((result) => setPicks(result?.lines ? result : { id: "", status: "open", salesOrderId: row.id, lines: [] }))
                          .catch((e: unknown) => toast.error(e instanceof Error ? e.message : t("common.loadFailed")));
                      }}
                    >
                      {t("admin.orders.picks")}
                    </Button>
                  ) : null}
                  {canShip && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button size="slim" onClick={() => void openShipModal(row)}>
                      {t("admin.orders.ship")}
                    </Button>
                  ) : null}
                  {canApprove && row.status === "confirmed" && (row.lines ?? []).every((line) => (line.shippedQty ?? 0) === 0) ? (
                    <Button size="slim" onClick={() => setPending({ id: row.id, docNo: row.docNo, action: "unconfirm" })}>
                      {t("admin.orders.unconfirm")}
                    </Button>
                  ) : null}
                  {canApprove && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button size="slim" tone="critical" onClick={() => setPending({ id: row.id, docNo: row.docNo, action: "close" })}>
                      {t("admin.orders.close")}
                    </Button>
                  ) : null}
                </InlineStack>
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

      <Modal
        open={Boolean(shipOrder)}
        onClose={closeShipModal}
        title={t("admin.orders.shipPartial")}
        primaryAction={{
          content: t("admin.orders.ship"),
          onAction: () => void submitShip(),
          loading: shipMutation.isPending || shipLoading,
          disabled: shipLoading,
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: closeShipModal }]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            {shipOrder ? (
              <Text as="p" tone="subdued">
                {t("admin.orders.warehouse")}：{shipOrder.warehouse.code} {shipOrder.warehouse.name}
              </Text>
            ) : null}
            {shipLoading ? <Text as="p">{t("common.loading")}</Text> : null}
            {!shipLoading
              ? (shipOrder?.lines ?? []).map((line) => {
                  const locs = shipStocks[line.id] ?? [];
                  const alloc = shipAlloc[line.id] ?? {};
                  const sum = locs.reduce((total, loc) => total + (Number(alloc[loc.locationId] ?? "0") || 0), 0);
                  return (
                    <BlockStack key={line.id} gap="200">
                      <InlineStack align="space-between" gap="200" wrap>
                        <Text as="p" fontWeight="semibold">
                          {line.sku} {line.name}（未发 {qty(line.openQty, 0)}）
                        </Text>
                        <Text as="p" tone={sum > line.openQty + 1e-9 ? "critical" : "subdued"}>
                          {t("admin.orders.shipAllocTotal", {
                            sum: qty(sum, 0),
                            open: qty(line.openQty, 0),
                          })}
                        </Text>
                      </InlineStack>
                      {locs.length ? (
                        locs.map((loc) => (
                          <InlineStack key={loc.locationId} gap="300" wrap={false} blockAlign="center">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <Text as="p" variant="bodyMd">
                                {loc.locationCode}
                              </Text>
                              <Text as="p" tone="subdued" variant="bodySm">
                                {t("admin.orders.shipLocOnHand", { n: qty(loc.onHand, 0) })}
                              </Text>
                            </div>
                            <div style={{ width: 120 }}>
                              <TextField
                                label={t("admin.orders.shipLocQty")}
                                labelHidden
                                type="number"
                                min={0}
                                max={loc.onHand}
                                step={1}
                                inputMode="numeric"
                                value={alloc[loc.locationId] ?? "0"}
                                onChange={(value) => setLocQty(line.id, loc.locationId, loc.onHand, line.openQty, value)}
                                autoComplete="off"
                              />
                            </div>
                          </InlineStack>
                        ))
                      ) : (
                        <Text as="p" tone="critical">
                          {t("admin.orders.shipNoLocationStock")}
                        </Text>
                      )}
                    </BlockStack>
                  );
                })
              : null}
          </BlockStack>
        </Modal.Section>
      </Modal>

      <Modal
        open={Boolean(pickOrder)}
        onClose={() => {
          setPickOrder(null);
          setPicks(null);
        }}
        title={t("admin.orders.picks")}
        primaryAction={{
          content: t("admin.orders.shipByPick"),
          disabled: !(picks?.lines?.length) || pickOrder?.status === "partial",
          loading: shipMutation.isPending,
          onAction: () => void shipByPick(),
        }}
        secondaryActions={[
          {
            content: t("common.refresh"),
            onAction: () => {
              if (!pickOrder) return;
              void rebuildSalesPicks(pickOrder.id)
                .then((result) =>
                  setPicks(result?.lines ? result : { id: "", status: "open", salesOrderId: pickOrder.id, lines: [] }),
                )
                .catch((error: unknown) => toast.error(error instanceof Error ? error.message : t("common.saveFailed")));
            },
          },
        ]}
      >
        <Modal.Section>
          {(picks?.lines ?? []).map((line) => (
            <Text as="p" key={line.id}>
              {line.sku} · {line.locationCode} · {line.qty}
            </Text>
          ))}
          {!(picks?.lines?.length) ? <Text as="p">{t("common.noData")}</Text> : null}
        </Modal.Section>
      </Modal>
      <OrderActionConfirm
        docNo={pending?.docNo ?? ""}
        action={pending?.action ?? null}
        side="sales"
        loading={
          confirmMutation.isPending ||
          cancelMutation.isPending ||
          unconfirmMutation.isPending ||
          closeMutation.isPending
        }
        onClose={() => setPending(null)}
        onConfirm={() => void runPending()}
      />
    </Page>
  );
}

/** 按库位现存从多到少分摊未发数量（与拣货建议同策略）。 */
function allocateShipQty(need: number, locations: LocStock[]) {
  let remaining = Math.max(0, need);
  const out: Record<string, string> = {};
  for (const loc of locations) {
    const take = Math.min(remaining, Math.max(0, loc.onHand));
    out[loc.locationId] = take > 0 ? String(take) : "0";
    remaining -= take;
  }
  return out;
}
