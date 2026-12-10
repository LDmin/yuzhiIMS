import { BlockStack, Card, FormLayout, Page, Select, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { currentUser } from "../api";
import { OrderDraftLines, type OrderDraftLine } from "../components/OrderDraftLines";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createSalesOrder, listCustomers, listWarehouses } from "../services/erp";
import { listItems } from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 新建销售订单（整页）。
 */
export function SalesOrderCreatePage() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canSales = Boolean(user?.canManageOrg) || Boolean(user?.canSales);

  const customers = useQuery({ queryKey: queryKeys.customers, queryFn: listCustomers, enabled: canSales });
  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses, enabled: canSales });
  const catalogQuery = useQuery({
    queryKey: queryKeys.items.list({ view: "products" }),
    queryFn: () => listItems(),
    enabled: canSales,
  });
  useLoadError(customers.error ?? warehouses.error ?? catalogQuery.error, customers.errorUpdatedAt, t("common.loadFailed"));

  const [customerCode, setCustomerCode] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<OrderDraftLine[]>([{ productId: "", sku: "", qty: "1", price: "" }]);

  const customerOptions = useMemo(
    () => (customers.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [customers.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehouses.data],
  );
  const products = catalogQuery.data?.products ?? [];

  useEffect(() => {
    if (!customerCode && customerOptions[0]) setCustomerCode(customerOptions[0].value);
  }, [customerCode, customerOptions]);
  useEffect(() => {
    if (!warehouseCode && warehouseOptions[0]) setWarehouseCode(warehouseOptions[0].value);
  }, [warehouseCode, warehouseOptions]);

  const createMutation = useMutation({
    mutationFn: createSalesOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.salesOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });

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
      toast.success(t("common.saved"));
      navigate("/sales-orders");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  if (!canSales) {
    return (
      <Page title={t("admin.orders.add")} backAction={{ content: t("admin.menu.salesOrders"), onAction: () => navigate("/sales-orders") }}>
        <Card>{t("admin.dashboard.noPermission")}</Card>
      </Page>
    );
  }

  return (
    <Page
      fullWidth
      title={t("admin.orders.add")}
      backAction={{ content: t("admin.menu.salesOrders"), onAction: () => navigate("/sales-orders") }}
      primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: createMutation.isPending }}
      secondaryActions={[{ content: t("common.cancel"), onAction: () => navigate("/sales-orders") }]}
    >
      <BlockStack gap="400">
        <Card>
          <FormLayout>
            <FormLayout.Group>
              <Select label={t("admin.orders.customerCode")} options={customerOptions} value={customerCode} onChange={setCustomerCode} />
              <Select label={t("admin.orders.warehouse")} options={warehouseOptions} value={warehouseCode} onChange={setWarehouseCode} />
            </FormLayout.Group>
            <TextField label={t("admin.orders.note")} value={note} onChange={setNote} autoComplete="off" />
          </FormLayout>
        </Card>
        <Card>
          <BlockStack gap="300">
            <OrderDraftLines
              lines={lines}
              products={products}
              onChange={setLines}
              warehouseCode={warehouseCode}
              showStockHint
              defaultPrice={(item) => (item.listPrice ? String(item.listPrice) : item.unitCost ? String(item.unitCost) : "")}
            />
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
