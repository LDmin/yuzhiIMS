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
  Modal,
  Page,
  Pagination,
  Select,
  Text as PolarisText,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { currentUser } from "../api";
import { useI18n } from "../i18n";
import { orderStatusLabel } from "../orderStatus";
import { useLoadError } from "../query";
import {
  cancelPurchaseOrder,
  closePurchaseOrder,
  confirmPurchaseOrder,
  createPurchaseOrder,
  listPurchaseOrders,
  listSuppliers,
  listWarehouses,
  unconfirmPurchaseOrder,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DraftLine = { sku: string; qty: string; price: string };
type PoSort = "createdAt desc" | "createdAt asc" | "docNo asc" | "docNo desc";
type PoStatusTab = "all" | "draft" | "confirmed" | "partial" | "received" | "closed" | "cancelled";

const PAGE_SIZE = 50;
const STATUS_TABS: PoStatusTab[] = ["all", "draft", "confirmed", "partial", "received", "closed", "cancelled"];

/**
 * 采购订单：多行新建、确认；收货进入独立详情页。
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
  const suppliers = useQuery({ queryKey: queryKeys.suppliers, queryFn: listSuppliers });
  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(query.error ?? suppliers.error ?? warehouses.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];

  const [search, setSearch] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [sortSelected, setSortSelected] = useState<PoSort[]>(["createdAt desc"]);
  const [page, setPage] = useState(1);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);

  const [open, setOpen] = useState(false);
  const [supplierCode, setSupplierCode] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([{ sku: "", qty: "1", price: "" }]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };
  const createMutation = useMutation({ mutationFn: createPurchaseOrder, onSuccess: refresh });
  const confirmMutation = useMutation({ mutationFn: confirmPurchaseOrder, onSuccess: refresh });
  const cancelMutation = useMutation({ mutationFn: cancelPurchaseOrder, onSuccess: refresh });
  const unconfirmMutation = useMutation({ mutationFn: unconfirmPurchaseOrder, onSuccess: refresh });
  const closeMutation = useMutation({ mutationFn: closePurchaseOrder, onSuccess: refresh });

  const supplierOptions = useMemo(
    () => (suppliers.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [suppliers.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehouses.data],
  );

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
      { label: t("admin.documents.col.time"), value: "createdAt asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.documents.col.time"), value: "createdAt desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.orders.col.docNo"), value: "docNo asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.orders.col.docNo"), value: "docNo desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  function resetForm() {
    setSupplierCode(supplierOptions[0]?.value ?? "");
    setWarehouseCode(warehouseOptions[0]?.value ?? "WH-MAIN");
    setNote("");
    setLines([{ sku: "", qty: "1", price: "" }]);
  }

  async function save() {
    const parsed = lines
      .map((line) => ({
        sku: line.sku.trim(),
        qty: Number(line.qty),
        price: line.price.trim() ? Number(line.price) : undefined,
      }))
      .filter((line) => line.sku && line.qty > 0);
    if (!supplierCode || !parsed.length) {
      toast.error(t("admin.orders.validation.lines"));
      return;
    }
    try {
      await createMutation.mutateAsync({
        supplierCode,
        warehouseCode: warehouseCode || undefined,
        note: note.trim() || undefined,
        lines: parsed,
      });
      setOpen(false);
      resetForm();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  return (
    <Page
      fullWidth
      title={t("admin.menu.purchaseOrders")}
      primaryAction={
        canPurchase
          ? {
              content: t("admin.orders.add"),
              onAction: () => {
                resetForm();
                setOpen(true);
              },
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
                <PolarisText as="span" variant="bodyMd" fontWeight="semibold">
                  {row.docNo}
                </PolarisText>
              </IndexTable.Cell>
              <IndexTable.Cell>{row.supplier.name}</IndexTable.Cell>
              <IndexTable.Cell>{orderStatusLabel(t, row.status)}</IndexTable.Cell>
              <IndexTable.Cell>
                <PolarisText as="span" variant="bodySm">
                  {row.lines.map((line) => `${line.sku} ${line.receivedQty ?? 0}/${line.qty}`).join("；")}
                </PolarisText>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack gap="200">
                  {canApprove && row.status === "draft" ? (
                    <Button size="slim" onClick={() => void confirmMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.confirm")}
                    </Button>
                  ) : null}
                  {canPurchase && row.status === "draft" ? (
                    <Button size="slim" tone="critical" onClick={() => void cancelMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.cancel")}
                    </Button>
                  ) : null}
                  {canReceive && (row.status === "confirmed" || row.status === "partial") ? (
                    <Button size="slim" onClick={() => navigate(`/purchase-orders/${row.id}/receive`)}>
                      {t("admin.orders.receive")}
                    </Button>
                  ) : null}
                  {canApprove && row.status === "confirmed" && row.lines.every((line) => (line.receivedQty ?? 0) === 0) ? (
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
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.orders.add")}
        primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <Select label={t("admin.orders.supplierCode")} options={supplierOptions} value={supplierCode} onChange={setSupplierCode} />
            <Select label={t("admin.orders.warehouse")} options={warehouseOptions} value={warehouseCode} onChange={setWarehouseCode} />
            <TextField label={t("admin.orders.note")} value={note} onChange={setNote} autoComplete="off" />
            {lines.map((line, index) => (
              <InlineStack key={index} gap="200" blockAlign="end" wrap={false}>
                <div style={{ flex: 2 }}>
                  <TextField label={t("common.col.sku")} value={line.sku} onChange={(value) => setLines((prev) => prev.map((row, i) => (i === index ? { ...row, sku: value } : row)))} autoComplete="off" />
                </div>
                <div style={{ flex: 1 }}>
                  <TextField label={t("admin.orders.qty")} value={line.qty} onChange={(value) => setLines((prev) => prev.map((row, i) => (i === index ? { ...row, qty: value } : row)))} autoComplete="off" />
                </div>
                <div style={{ flex: 1 }}>
                  <TextField label={t("admin.orders.price")} value={line.price} onChange={(value) => setLines((prev) => prev.map((row, i) => (i === index ? { ...row, price: value } : row)))} autoComplete="off" />
                </div>
                <Button
                  tone="critical"
                  disabled={lines.length <= 1}
                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                >
                  {t("common.delete")}
                </Button>
              </InlineStack>
            ))}
            <Button onClick={() => setLines((prev) => [...prev, { sku: "", qty: "1", price: "" }])}>{t("admin.orders.addLine")}</Button>
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
