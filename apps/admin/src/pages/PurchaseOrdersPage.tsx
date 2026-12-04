import { Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { confirmPurchaseOrder, createPurchaseOrder, listPurchaseOrders, receivePurchaseOrder } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 采购订单列表与确认、收货。
 */
export function PurchaseOrdersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.purchaseOrders, queryFn: listPurchaseOrders });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];
  const [open, setOpen] = useState(false);
  const [supplierCode, setSupplierCode] = useState("SUP-01");
  const [sku, setSku] = useState("");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders });
  const createMutation = useMutation({ mutationFn: createPurchaseOrder, onSuccess: refresh });
  const confirmMutation = useMutation({ mutationFn: confirmPurchaseOrder, onSuccess: refresh });
  const receiveMutation = useMutation({ mutationFn: receivePurchaseOrder, onSuccess: refresh });

  async function save() {
    try {
      await createMutation.mutateAsync({
        supplierCode: supplierCode.trim(),
        lines: [{ sku: sku.trim(), qty: Number(qty), price: price ? Number(price) : undefined }],
      });
      setOpen(false);
      setSku("");
      setQty("1");
      setPrice("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  return (
    <Page fullWidth title={t("admin.menu.purchaseOrders")} primaryAction={{ content: t("admin.orders.add"), onAction: () => setOpen(true) }}>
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
                  {row.status === "draft" ? (
                    <Button size="slim" onClick={() => void confirmMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.confirm")}
                    </Button>
                  ) : null}
                  {row.status === "confirmed" || row.status === "partial" ? (
                    <Button size="slim" onClick={() => void receiveMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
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
            <TextField label={t("admin.orders.supplierCode")} value={supplierCode} onChange={setSupplierCode} autoComplete="off" />
            <TextField label={t("common.col.sku")} value={sku} onChange={setSku} autoComplete="off" />
            <TextField label={t("admin.orders.qty")} value={qty} onChange={setQty} autoComplete="off" />
            <TextField label={t("admin.orders.price")} value={price} onChange={setPrice} autoComplete="off" />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
