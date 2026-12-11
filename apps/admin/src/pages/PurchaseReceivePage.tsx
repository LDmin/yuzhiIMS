import {
  Banner,
  BlockStack,
  Button,
  Card,
  InlineStack,
  Modal,
  Page,
  Text as PolarisText,
  TextField,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { currentUser } from "../api";
import { LocationCascadePicker } from "../components/LocationCascadePicker";
import { useI18n } from "../i18n";
import { orderStatusLabel } from "../orderStatus";
import { useLoadError } from "../query";
import { getPurchaseOrder, listWarehouseLocations, receivePurchaseOrder } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type PartialQty = Record<string, string>;
type PartialLoc = Record<string, string>;

function clampReceiveQty(raw: string, openQty: number) {
  if (raw.trim() === "") return "";
  const max = Math.max(0, openQty);
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n > max) return String(max);
  return raw;
}

/**
 * 采购收货详情页：按行填写数量与级联库位。数量不超过该行未收数量。
 */
export function PurchaseReceivePage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = currentUser();
  const canReceive = Boolean(user?.canManageOrg) || Boolean(user?.canPurchase) || Boolean(user?.canInbound);

  const orderQuery = useQuery({
    queryKey: [...queryKeys.purchaseOrders, "detail", id],
    queryFn: () => getPurchaseOrder(id),
    enabled: Boolean(id),
  });
  useLoadError(orderQuery.error, orderQuery.errorUpdatedAt, t("common.loadFailed"));
  const order = orderQuery.data;

  const locationsQuery = useQuery({
    queryKey: queryKeys.warehouseLocations(order?.warehouse.id ?? ""),
    queryFn: () => listWarehouseLocations(order!.warehouse.id),
    enabled: Boolean(order?.warehouse.id),
  });
  const locationRows = locationsQuery.data ?? [];

  const [partialQty, setPartialQty] = useState<PartialQty>({});
  const [partialLoc, setPartialLoc] = useState<PartialLoc>({});
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (!order) return;
    setPartialQty(Object.fromEntries(order.lines.map((line) => [line.id, String(line.openQty)])));
    setPartialLoc({});
  }, [order]);

  const receiveMutation = useMutation({
    mutationFn: (lines: Array<{ lineId: string; qty: number; locationId?: string }>) =>
      receivePurchaseOrder(id, lines.length ? lines : undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
      void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
      void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });

  async function submitReceive() {
    if (!order) return;
    const defaultLoc = locationRows[0]?.id;
    const lines = order.lines
      .map((line) => ({
        lineId: line.id,
        qty: Math.min(line.openQty, Math.max(0, Number(partialQty[line.id] ?? "0") || 0)),
        locationId: partialLoc[line.id] || defaultLoc,
      }))
      .filter((line) => line.qty > 0);
    try {
      await receiveMutation.mutateAsync(lines);
      toast.success(t("admin.orders.receiveSuccess"));
      navigate("/purchase-orders");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  const receivable = order && (order.status === "confirmed" || order.status === "partial");

  return (
    <Page
      fullWidth
      title={order ? `${t("admin.orders.receiveTitle")} · ${order.docNo}` : t("admin.orders.receiveTitle")}
      backAction={{ content: t("admin.orders.backToList"), onAction: () => navigate("/purchase-orders") }}
      primaryAction={
        canReceive && receivable
          ? {
              content: t("admin.orders.receive"),
              onAction: () => setConfirmOpen(true),
              loading: receiveMutation.isPending,
            }
          : undefined
      }
      secondaryActions={[{ content: t("common.cancel"), onAction: () => navigate("/purchase-orders") }]}
    >
      <BlockStack gap="400">
        {orderQuery.isLoading ? <PolarisText as="p">{t("common.loading")}</PolarisText> : null}
        {order && !receivable ? (
          <Banner tone="warning">
            {t("common.col.status")}：{orderStatusLabel(t, order.status)}
          </Banner>
        ) : null}
        {order ? (
          <Card>
            <BlockStack gap="300">
              <InlineStack gap="400" wrap>
                <PolarisText as="p">
                  {t("admin.orders.col.docNo")}：{order.docNo}
                </PolarisText>
                <PolarisText as="p">
                  {t("admin.orders.col.partner")}：{order.supplier.name}
                </PolarisText>
                <PolarisText as="p">
                  {t("common.col.status")}：{orderStatusLabel(t, order.status)}
                </PolarisText>
                <PolarisText as="p">
                  {t("admin.orders.warehouse")}：{order.warehouse.code} {order.warehouse.name}
                </PolarisText>
              </InlineStack>
              <PolarisText as="p" tone="subdued">
                {t("admin.orders.receiveHint")}
              </PolarisText>
            </BlockStack>
          </Card>
        ) : null}
        {order ? (
          <Card>
            <BlockStack gap="400">
              {order.lines.map((line) => (
                <Card key={line.id}>
                  <BlockStack gap="300">
                    <PolarisText as="h3" variant="headingSm">
                      {line.sku} · {line.name}
                    </PolarisText>
                    <PolarisText as="p" tone="subdued">
                      {t("admin.orders.openQty", { qty: String(line.openQty) })} · {line.receivedQty ?? 0}/{line.qty}
                    </PolarisText>
                    <TextField
                      label={t("admin.orders.qty")}
                      type="number"
                      min={0}
                      max={line.openQty}
                      value={partialQty[line.id] ?? "0"}
                      onChange={(value) =>
                        setPartialQty((prev) => ({ ...prev, [line.id]: clampReceiveQty(value, line.openQty) }))
                      }
                      autoComplete="off"
                      disabled={!canReceive || !receivable || line.openQty <= 0}
                    />
                    <LocationCascadePicker
                      t={t}
                      locations={locationRows}
                      locationId={partialLoc[line.id] || ""}
                      onChange={(value) => setPartialLoc((prev) => ({ ...prev, [line.id]: value }))}
                      disabled={!canReceive || !receivable}
                    />
                  </BlockStack>
                </Card>
              ))}
              {canReceive && receivable ? (
                <InlineStack>
                  <Button variant="primary" loading={receiveMutation.isPending} onClick={() => setConfirmOpen(true)}>
                    {t("admin.orders.receive")}
                  </Button>
                </InlineStack>
              ) : null}
            </BlockStack>
          </Card>
        ) : null}
      </BlockStack>
      <Modal
        open={confirmOpen}
        onClose={() => {
          if (!receiveMutation.isPending) setConfirmOpen(false);
        }}
        title={t("admin.orders.ask.receiveTitle")}
        primaryAction={{
          content: t("admin.orders.receive"),
          loading: receiveMutation.isPending,
          onAction: () => void submitReceive(),
        }}
        secondaryActions={[
          { content: t("common.cancel"), disabled: receiveMutation.isPending, onAction: () => setConfirmOpen(false) },
        ]}
      >
        <Modal.Section>
          <PolarisText as="p">{t("admin.orders.ask.receive", { docNo: order?.docNo ?? "" })}</PolarisText>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
