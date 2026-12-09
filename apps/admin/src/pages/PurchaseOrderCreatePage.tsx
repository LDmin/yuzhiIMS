import { BlockStack, Card, FormLayout, Page, Select, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { currentUser } from "../api";
import { OrderDraftLines, type OrderDraftLine } from "../components/OrderDraftLines";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createPurchaseOrder, listSuppliers, listWarehouses } from "../services/erp";
import { listItems, type ItemListRow, type ProductListRow } from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 新建采购订单（整页）。支持 URL 预填：sku / skus / supplier / warehouse。
 */
export function PurchaseOrderCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canPurchase = Boolean(user?.canManageOrg) || Boolean(user?.canPurchase);
  const hydrated = useRef(false);

  const suppliers = useQuery({ queryKey: queryKeys.suppliers, queryFn: listSuppliers, enabled: canPurchase });
  const warehouses = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses, enabled: canPurchase });
  const catalogQuery = useQuery({
    queryKey: queryKeys.items.list({ view: "products" }),
    queryFn: () => listItems(),
    enabled: canPurchase,
  });
  useLoadError(suppliers.error ?? warehouses.error ?? catalogQuery.error, suppliers.errorUpdatedAt, t("common.loadFailed"));

  const [supplierCode, setSupplierCode] = useState("");
  const [warehouseCode, setWarehouseCode] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<OrderDraftLine[]>([{ productId: "", sku: "", qty: "1", price: "" }]);

  const supplierOptions = useMemo(
    () => (suppliers.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [suppliers.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [warehouses.data],
  );
  const products = catalogQuery.data?.products ?? [];

  useEffect(() => {
    if (hydrated.current) return;
    if (!products.length || !supplierOptions.length || !warehouseOptions.length) return;
    hydrated.current = true;

    const presetSkus = parsePresetSkus(searchParams);
    const presetSupplier = searchParams.get("supplier")?.trim() || "";
    const presetWarehouse = searchParams.get("warehouse")?.trim() || "";

    const skuIndex = buildSkuIndex(products);
    const draftLines = presetSkus.length
      ? presetSkus
          .map((sku) => toDraftLine(skuIndex.get(sku)))
          .filter((row): row is OrderDraftLine => Boolean(row))
      : [];

    if (draftLines.length) setLines(draftLines);

    const fromItems = presetSkus
      .map((sku) => skuIndex.get(sku))
      .filter((row): row is ItemListRow => Boolean(row));
    const supplierFromSku = fromItems.find((row) => row.supplier?.code)?.supplier?.code ?? "";
    setSupplierCode(
      (presetSupplier && supplierOptions.some((row) => row.value === presetSupplier) ? presetSupplier : "") ||
        (supplierFromSku && supplierOptions.some((row) => row.value === supplierFromSku) ? supplierFromSku : "") ||
        supplierOptions[0]?.value ||
        "",
    );
    setWarehouseCode(
      (presetWarehouse && warehouseOptions.some((row) => row.value === presetWarehouse) ? presetWarehouse : "") ||
        warehouseOptions[0]?.value ||
        "",
    );
  }, [products, supplierOptions, warehouseOptions, searchParams]);

  useEffect(() => {
    if (hydrated.current) return;
    if (!supplierCode && supplierOptions[0]) setSupplierCode(supplierOptions[0].value);
  }, [supplierCode, supplierOptions]);
  useEffect(() => {
    if (hydrated.current) return;
    if (!warehouseCode && warehouseOptions[0]) setWarehouseCode(warehouseOptions[0].value);
  }, [warehouseCode, warehouseOptions]);

  const createMutation = useMutation({
    mutationFn: createPurchaseOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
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
      toast.success(t("common.saved"));
      navigate("/purchase-orders");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  if (!canPurchase) {
    return (
      <Page title={t("admin.orders.add")} backAction={{ content: t("admin.menu.purchaseOrders"), onAction: () => navigate("/purchase-orders") }}>
        <Card>{t("admin.dashboard.noPermission")}</Card>
      </Page>
    );
  }

  return (
    <Page
      fullWidth
      title={t("admin.orders.add")}
      backAction={{ content: t("admin.menu.purchaseOrders"), onAction: () => navigate("/purchase-orders") }}
      primaryAction={{ content: t("common.save"), onAction: () => void save(), loading: createMutation.isPending }}
      secondaryActions={[{ content: t("common.cancel"), onAction: () => navigate("/purchase-orders") }]}
    >
      <BlockStack gap="400">
        <Card>
          <FormLayout>
            <FormLayout.Group>
              <Select label={t("admin.orders.supplierCode")} options={supplierOptions} value={supplierCode} onChange={setSupplierCode} />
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
              preferSuggestedQty
              defaultPrice={(item) => {
                const price = item.supplier?.price || item.unitCost;
                return price ? String(price) : "";
              }}
            />
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}

function parsePresetSkus(params: URLSearchParams) {
  const single = params.get("sku")?.trim();
  const many = (params.get("skus") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const list = single ? [single, ...many] : many;
  return [...new Set(list)];
}

function buildSkuIndex(products: ProductListRow[]) {
  const map = new Map<string, ItemListRow>();
  for (const product of products) {
    for (const sku of product.skus) {
      map.set(sku.sku, { ...sku, productId: sku.productId ?? product.id });
    }
  }
  return map;
}

function toDraftLine(item: ItemListRow | undefined): OrderDraftLine | null {
  if (!item) return null;
  const suggested =
    item.suggestedQty && item.suggestedQty > 0
      ? item.suggestedQty
      : Math.max(1, item.snapshot?.eoq ?? 1);
  const price = item.supplier?.price || item.unitCost;
  return {
    productId: item.productId ?? item.product?.id ?? "",
    sku: item.sku,
    qty: String(Math.ceil(suggested)),
    price: price ? String(price) : "",
  };
}
