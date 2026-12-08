import { isAdminRole } from "@yuzhi/shared";
import { Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { currentUser } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  cancelPurchaseOrder,
  confirmPurchaseOrder,
  createPurchaseOrder,
  listPurchaseOrders,
  listSuppliers,
  listWarehouseLocations,
  listWarehouses,
  receivePurchaseOrder,
  type PurchaseOrderRow,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DraftLine = { sku: string; qty: string; price: string };
type PartialQty = Record<string, string>;
type PartialLoc = Record<string, string>;

/**
 * 采购订单：多行新建、确认、部分收货。
 */
export function PurchaseOrdersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canPurchase = isAdminRole(user?.role ?? "viewer") || Boolean(user?.canPurchase);
  const canApprove = isAdminRole(user?.role ?? "viewer") || Boolean(user?.canApprovePurchase ?? user?.canApprove);
  const query = useQuery({ queryKey: queryKeys.purchaseOrders, queryFn: listPurchaseOrders });
  const suppliers = useQuery({ queryKey: queryKeys.suppliers, queryFn: listSuppliers });
  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(query.error ?? suppliers.error ?? warehouses.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];
  const [open, setOpen] = useState(false);
  const [receiveOrder, setReceiveOrder] = useState<PurchaseOrderRow | null>(null);
  const [partialQty, setPartialQty] = useState<PartialQty>({});
  const [partialLoc, setPartialLoc] = useState<PartialLoc>({});
  const [supplierCode, setSupplierCode] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([{ sku: "", qty: "1", price: "" }]);
  const receiveLocations = useQuery({
    queryKey: queryKeys.warehouseLocations(receiveOrder?.warehouse.id ?? ""),
    queryFn: () => listWarehouseLocations(receiveOrder!.warehouse.id),
    enabled: Boolean(receiveOrder?.warehouse.id),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };
  const createMutation = useMutation({ mutationFn: createPurchaseOrder, onSuccess: refresh });
  const confirmMutation = useMutation({ mutationFn: confirmPurchaseOrder, onSuccess: refresh });
  const cancelMutation = useMutation({ mutationFn: cancelPurchaseOrder, onSuccess: refresh });
  const receiveMutation = useMutation({
    mutationFn: ({
      id,
      lines,
    }: {
      id: string;
      lines?: Array<{ lineId: string; qty: number; locationId?: string }>;
    }) => receivePurchaseOrder(id, lines),
    onSuccess: refresh,
  });
  const locationOptions = useMemo(
    () => (receiveLocations.data ?? []).map((row) => ({ label: row.code, value: row.id })),
    [receiveLocations.data],
  );

  const supplierOptions = useMemo(
    () => (suppliers.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [suppliers.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehouses.data],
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

  async function submitReceive() {
    if (!receiveOrder) return;
    const defaultLoc = locationOptions[0]?.value;
    const partial = receiveOrder.lines
      .map((line) => ({
        lineId: line.id,
        qty: Number(partialQty[line.id] ?? "0"),
        locationId: partialLoc[line.id] || defaultLoc,
      }))
      .filter((line) => line.qty > 0);
    try {
      await receiveMutation.mutateAsync({ id: receiveOrder.id, lines: partial.length ? partial : undefined });
      setReceiveOrder(null);
      setPartialQty({});
      setPartialLoc({});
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
        <IndexTable
          itemCount={rows.length}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("common.col.status") },
            { title: t("admin.orders.col.lines") },
            { title: t("common.actions") },
          ]}
          loading={query.isLoading}
        >
          {rows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.supplier.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.status}</IndexTable.Cell>
              <IndexTable.Cell>
                <Text as="span" variant="bodySm">
                  {row.lines.map((line) => `${line.sku} ${line.receivedQty ?? 0}/${line.qty}`).join("；")}
                </Text>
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
                  {row.status === "confirmed" || row.status === "partial" ? (
                    <Button
                      size="slim"
                      onClick={() => {
                        setReceiveOrder(row);
                        setPartialQty(Object.fromEntries(row.lines.map((line) => [line.id, String(line.openQty)])));
                        setPartialLoc({});
                      }}
                    >
                      {t("admin.orders.receive")}
                    </Button>
                  ) : null}
                </InlineStack>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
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

      <Modal
        open={Boolean(receiveOrder)}
        onClose={() => setReceiveOrder(null)}
        title={t("admin.orders.receivePartial")}
        primaryAction={{ content: t("admin.orders.receive"), onAction: () => void submitReceive(), loading: receiveMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setReceiveOrder(null) }]}
      >
        <Modal.Section>
          <FormLayout>
            {(receiveOrder?.lines ?? []).map((line) => (
              <InlineStack key={line.id} gap="200" blockAlign="end">
                <div style={{ flex: 1 }}>
                  <TextField
                    label={`${line.sku} ${line.name}（未收 ${line.openQty}）`}
                    value={partialQty[line.id] ?? "0"}
                    onChange={(value) => setPartialQty((prev) => ({ ...prev, [line.id]: value }))}
                    autoComplete="off"
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <Select
                    label={t("admin.warehouses.location")}
                    options={locationOptions}
                    value={partialLoc[line.id] || locationOptions[0]?.value || ""}
                    onChange={(value) => setPartialLoc((prev) => ({ ...prev, [line.id]: value }))}
                  />
                </div>
              </InlineStack>
            ))}
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
