import { Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { confirmSalesOrder, createSalesOrder, listSalesOrders, shipSalesOrder } from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 销售订单列表与确认、发货。
 */
export function SalesOrdersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.salesOrders, queryFn: listSalesOrders });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];
  const [open, setOpen] = useState(false);
  const [customerCode, setCustomerCode] = useState("CUS-02");
  const [sku, setSku] = useState("");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.salesOrders });
  const createMutation = useMutation({ mutationFn: createSalesOrder, onSuccess: refresh });
  const confirmMutation = useMutation({ mutationFn: confirmSalesOrder, onSuccess: refresh });
  const shipMutation = useMutation({ mutationFn: shipSalesOrder, onSuccess: refresh });

  async function save() {
    try {
      await createMutation.mutateAsync({
        customerCode: customerCode.trim(),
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
    <Page fullWidth title={t("admin.menu.orders")} primaryAction={{ content: t("admin.orders.add"), onAction: () => setOpen(true) }}>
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
                  {row.status === "draft" ? (
                    <Button size="slim" onClick={() => void confirmMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
                      {t("admin.orders.confirm")}
                    </Button>
                  ) : null}
                  {row.status === "confirmed" || row.status === "partial" ? (
                    <Button size="slim" onClick={() => void shipMutation.mutateAsync(row.id).catch((e) => toast.error(String(e.message)))}>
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
            <TextField label={t("admin.orders.customerCode")} value={customerCode} onChange={setCustomerCode} autoComplete="off" />
            <TextField label={t("common.col.sku")} value={sku} onChange={setSku} autoComplete="off" />
            <TextField label={t("admin.orders.qty")} value={qty} onChange={setQty} autoComplete="off" />
            <TextField label={t("admin.orders.price")} value={price} onChange={setPrice} autoComplete="off" />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
