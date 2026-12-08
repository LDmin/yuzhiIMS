import { isAdminRole } from "@yuzhi/shared";
import { Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { currentUser } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  cancelSalesOrder,
  confirmSalesOrder,
  createSalesOrder,
  getSalesPicks,
  listCustomers,
  listSalesOrders,
  listWarehouseLocations,
  listWarehouses,
  rebuildSalesPicks,
  shipSalesOrder,
  type PickListRow,
  type SalesOrderRow,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DraftLine = { sku: string; qty: string; price: string };
type PartialQty = Record<string, string>;
type PartialLoc = Record<string, string>;

/**
 * 销售订单：多行新建、确认、部分发货。
 */
export function SalesOrdersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canSales = isAdminRole(user?.role ?? "viewer") || Boolean(user?.canSales);
  const canApprove = isAdminRole(user?.role ?? "viewer") || Boolean(user?.canApproveSales ?? user?.canApprove);
  const query = useQuery({ queryKey: queryKeys.salesOrders, queryFn: listSalesOrders });
  const customers = useQuery({ queryKey: queryKeys.customers, queryFn: listCustomers });
  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(query.error ?? customers.error ?? warehouses.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];
  const [open, setOpen] = useState(false);
  const [shipOrder, setShipOrder] = useState<SalesOrderRow | null>(null);
  const [pickOrder, setPickOrder] = useState<SalesOrderRow | null>(null);
  const [picks, setPicks] = useState<PickListRow | null>(null);
  const [partialQty, setPartialQty] = useState<PartialQty>({});
  const [partialLoc, setPartialLoc] = useState<PartialLoc>({});
  const [customerCode, setCustomerCode] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([{ sku: "", qty: "1", price: "" }]);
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
  const createMutation = useMutation({ mutationFn: createSalesOrder, onSuccess: refresh });
  const confirmMutation = useMutation({ mutationFn: confirmSalesOrder, onSuccess: refresh });
  const cancelMutation = useMutation({ mutationFn: cancelSalesOrder, onSuccess: refresh });
  const shipMutation = useMutation({
    mutationFn: ({
      id,
      lines,
    }: {
      id: string;
      lines?: Array<{ lineId: string; qty: number; locationId?: string }>;
    }) => shipSalesOrder(id, lines),
    onSuccess: refresh,
  });
  const locationOptions = useMemo(
    () => (shipLocations.data ?? []).map((row) => ({ label: row.code, value: row.id })),
    [shipLocations.data],
  );

  const customerOptions = useMemo(
    () => (customers.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [customers.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehouses.data],
  );

  function resetForm() {
    setCustomerCode(customerOptions[0]?.value ?? "");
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
    if (!customerCode || !parsed.length) {
      toast.error(t("admin.orders.validation.lines"));
      return;
    }
    try {
      await createMutation.mutateAsync({
        customerCode,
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

  async function submitShip() {
    if (!shipOrder) return;
    const defaultLoc = locationOptions[0]?.value;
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
              <IndexTable.Cell>{row.customer.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.status}</IndexTable.Cell>
              <IndexTable.Cell>
                <Text as="span" variant="bodySm">
                  {row.lines.map((line) => `${line.sku} ${line.shippedQty ?? 0}/${line.qty}`).join("；")}
                </Text>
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
                  {row.status === "confirmed" || row.status === "partial" ? (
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
                  {row.status === "confirmed" || row.status === "partial" ? (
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
            <Select label={t("admin.orders.customerCode")} options={customerOptions} value={customerCode} onChange={setCustomerCode} />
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
                <Button tone="critical" disabled={lines.length <= 1} onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}>
                  {t("common.delete")}
                </Button>
              </InlineStack>
            ))}
            <Button onClick={() => setLines((prev) => [...prev, { sku: "", qty: "1", price: "" }])}>{t("admin.orders.addLine")}</Button>
          </FormLayout>
        </Modal.Section>
      </Modal>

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
            {(shipOrder?.lines ?? []).map((line) => (
              <InlineStack key={line.id} gap="200" blockAlign="end" wrap={false}>
                <div style={{ flex: 1 }}>
                  <TextField
                    label={`${line.sku} ${line.name}（未发 ${line.openQty}）`}
                    value={partialQty[line.id] ?? "0"}
                    onChange={(value) => setPartialQty((prev) => ({ ...prev, [line.id]: value }))}
                    autoComplete="off"
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <Select
                    label={t("admin.orders.location")}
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
