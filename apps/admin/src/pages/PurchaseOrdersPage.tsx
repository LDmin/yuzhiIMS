import {
  Box,
  Button,
  Card,
  EmptySearchResult,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Page,
  Pagination,
  Text as PolarisText,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { currentUser } from "../api";
import { OrderActionConfirm, type OrderAction } from "../components/OrderActionConfirm";
import { OrderLinesPreview } from "../components/OrderLinesPreview";
import { useI18n } from "../i18n";
import { orderStatusLabel } from "../orderStatus";
import { useLoadError } from "../query";
import {
  cancelPurchaseOrder,
  closePurchaseOrder,
  confirmPurchaseOrder,
  listPurchaseOrders,
  unconfirmPurchaseOrder,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type PoSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc";
type PoStatusTab = "all" | "draft" | "confirmed" | "partial" | "received" | "closed" | "cancelled";

const PAGE_SIZE = 50;
const STATUS_TABS: PoStatusTab[] = ["all", "draft", "confirmed", "partial", "received", "closed", "cancelled"];

/**
 * 采购订单列表：确认/收货；新建进入独立页面。
 */
export function PurchaseOrdersPage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canPurchase = Boolean(user?.canManageOrg) || Boolean(user?.canPurchase);
  const canApprove = Boolean(user?.canManageOrg) || Boolean(user?.canApprovePurchase ?? user?.canApprove);
  const canReceive = canPurchase || canApprove || Boolean(user?.canInbound);
  const query = useQuery({ queryKey: queryKeys.purchaseOrders, queryFn: listPurchaseOrders });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];

  const [search, setSearch] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [sortSelected, setSortSelected] = useState<PoSort[]>(["createdAt desc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);
  const [pending, setPending] = useState<{ id: string; docNo: string; action: OrderAction } | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };
  const confirmMutation = useMutation({ mutationFn: confirmPurchaseOrder, onSuccess: refresh });
  const cancelMutation = useMutation({ mutationFn: cancelPurchaseOrder, onSuccess: refresh });
  const unconfirmMutation = useMutation({ mutationFn: unconfirmPurchaseOrder, onSuccess: refresh });
  const closeMutation = useMutation({ mutationFn: closePurchaseOrder, onSuccess: refresh });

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
        return `${row.docNo} ${row.supplier.name} ${row.supplier.code} ${row.note ?? ""} ${lineText}`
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

  return (
    <Page
      fullWidth
      title={t("admin.menu.purchaseOrders")}
      primaryAction={
        canPurchase
          ? {
              content: t("admin.orders.add"),
              onAction: () => navigate("/purchase-orders/new"),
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
          onSort={(value) => setSortSelected(value as PoSort[])}
          loading={query.isFetching}
        />
        <IndexTable
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("common.col.status") },
            { title: t("admin.orders.note") },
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
                <PolarisText as="span" variant="bodyMd" fontWeight="semibold">
                  {row.docNo}
                </PolarisText>
              </IndexTable.Cell>
              <IndexTable.Cell>{row.supplier.name}</IndexTable.Cell>
              <IndexTable.Cell>{orderStatusLabel(t, row.status)}</IndexTable.Cell>
              <IndexTable.Cell>
                <div style={{ maxWidth: 240 }}>
                  <PolarisText as="span" truncate tone={row.note?.trim() ? undefined : "subdued"}>
                    {row.note?.trim() || "—"}
                  </PolarisText>
                </div>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <OrderLinesPreview
                  lines={row.lines.map((line) => ({
                    id: line.id,
                    text: `${line.sku} ${line.receivedQty ?? 0}/${line.qty}`,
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
                  {canPurchase && row.status === "draft" ? (
                    <Button size="slim" tone="critical" onClick={() => setPending({ id: row.id, docNo: row.docNo, action: "cancel" })}>
                      {t("admin.orders.cancel")}
                    </Button>
                  ) : null}
                  {canReceive && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button size="slim" onClick={() => navigate(`/purchase-orders/${row.id}/receive`)}>
                      {t("admin.orders.receive")}
                    </Button>
                  ) : null}
                  {canApprove && row.status === "confirmed" && row.lines.every((line) => (line.receivedQty ?? 0) === 0) ? (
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
      <OrderActionConfirm
        docNo={pending?.docNo ?? ""}
        action={pending?.action ?? null}
        side="purchase"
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
}
