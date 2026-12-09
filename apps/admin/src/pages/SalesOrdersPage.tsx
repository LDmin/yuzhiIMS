import {
  BlockStack,
  Box,
  Button,
  Card,
  EmptySearchResult,
  FormLayout,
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
import { currentUser } from "../api";
import { LocationCascadePicker } from "../components/LocationCascadePicker";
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
  listWarehouseLocations,
  rebuildSalesPicks,
  shipSalesOrder,
  unconfirmSalesOrder,
  type PickListRow,
  type SalesOrderRow,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type PartialQty = Record<string, string>;
type PartialLoc = Record<string, string>;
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
  const [partialQty, setPartialQty] = useState<PartialQty>({});
  const [partialLoc, setPartialLoc] = useState<PartialLoc>({});
  const shipLocations = useQuery({
    queryKey: queryKeys.warehouseLocations(shipOrder?.warehouse.id ?? ""),
    queryFn: () => listWarehouseLocations(shipOrder!.warehouse.id),
    enabled: Boolean(shipOrder?.warehouse.id),
  });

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
  const shipLocationRows = shipLocations.data ?? [];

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
      { label: t("admin.documents.col.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.documents.col.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.orders.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  async function submitShip() {
    if (!shipOrder) return;
    const defaultLoc = shipLocationRows[0]?.id;
    const partial = shipOrder.lines
      .map((line) => ({
        lineId: line.id,
        qty: Number(partialQty[line.id] ?? "0"),
        locationId: partialLoc[line.id] || defaultLoc,
      }))
      .filter((line) => line.qty > 0);
    try {
      await shipMutation.mutateAsync({ id: shipOrder.id, lines: partial.length ? partial : undefined });
      setShipOrder(null);
      setPartialQty({});
      setPartialLoc({});
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  async function shipByPick() {
    if (!pickOrder || !picks?.lines.length) return;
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
                  lines={row.lines.map((line) => ({
                    id: line.id,
                    text: `${line.sku} ${line.shippedQty ?? 0}/${line.qty}`,
                  }))}
                />
              </IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack gap="200">
                  {canApprove && row.status === "draft" ? (
                    <Button size="slim" onClick={() => void confirmMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.confirm")}
                    </Button>
                  ) : null}
                  {canSales && row.status === "draft" ? (
                    <Button size="slim" tone="critical" onClick={() => void cancelMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.cancel")}
                    </Button>
                  ) : null}
                  {canShip && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button
                      size="slim"
                      onClick={() => {
                        setPickOrder(row);
                        void getSalesPicks(row.id)
                          .then((result) => setPicks(result))
                          .catch((e: unknown) => toast.error(e instanceof Error ? e.message : t("common.loadFailed")));
                      }}
                    >
                      {t("admin.orders.picks")}
                    </Button>
                  ) : null}
                  {canShip && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button
                      size="slim"
                      onClick={() => {
                        setShipOrder(row);
                        setPartialQty(Object.fromEntries(row.lines.map((line) => [line.id, String(line.openQty)])));
                        setPartialLoc({});
                      }}
                    >
                      {t("admin.orders.ship")}
                    </Button>
                  ) : null}
                  {canApprove && row.status === "confirmed" && row.lines.every((line) => (line.shippedQty ?? 0) === 0) ? (
                    <Button size="slim" onClick={() => void unconfirmMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.unconfirm")}
                    </Button>
                  ) : null}
                  {canApprove && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button size="slim" tone="critical" onClick={() => void closeMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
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
        onClose={() => {
          setShipOrder(null);
          setPartialQty({});
          setPartialLoc({});
        }}
        title={t("admin.orders.shipPartial")}
        primaryAction={{ content: t("admin.orders.ship"), onAction: () => void submitShip(), loading: shipMutation.isPending }}
        secondaryActions={[
          {
            content: t("common.cancel"),
            onAction: () => {
              setShipOrder(null);
              setPartialQty({});
              setPartialLoc({});
            },
          },
        ]}
      >
        <Modal.Section>
          <FormLayout>
            {shipOrder ? (
              <Text as="p" tone="subdued">
                {t("admin.orders.warehouse")}：{shipOrder.warehouse.code} {shipOrder.warehouse.name}
              </Text>
            ) : null}
            {(shipOrder?.lines ?? []).map((line) => (
              <BlockStack key={line.id} gap="200">
                <TextField
                  label={`${line.sku} ${line.name}（未发 ${line.openQty}）`}
                  value={partialQty[line.id] ?? "0"}
                  onChange={(value) => setPartialQty((prev) => ({ ...prev, [line.id]: value }))}
                  autoComplete="off"
                />
                <LocationCascadePicker
                  t={t}
                  locations={shipLocationRows}
                  locationId={partialLoc[line.id] || ""}
                  onChange={(value) => setPartialLoc((prev) => ({ ...prev, [line.id]: value }))}
                />
              </BlockStack>
            ))}
          </FormLayout>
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
          disabled: !picks?.lines.length || pickOrder?.status === "partial",
          loading: shipMutation.isPending,
          onAction: () => void shipByPick(),
        }}
        secondaryActions={[
          {
            content: t("common.refresh"),
            onAction: () => {
              if (!pickOrder) return;
              void rebuildSalesPicks(pickOrder.id)
                .then((result) => setPicks(result))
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
          {!picks?.lines.length ? <Text as="p">{t("common.noData")}</Text> : null}
        </Modal.Section>
      </Modal>
    </Page>
  );
}
