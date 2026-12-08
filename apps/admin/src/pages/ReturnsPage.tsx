import { Button, Card, FormLayout, IndexTable, Modal, Page, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  listReturnablePurchases,
  listReturnableSales,
  purchaseReturn,
  salesReturn,
  type ReturnableLine,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type ReturnKind = "purchase" | "sales";

/**
 * 采购退货或销售退货（由路由决定类型）。
 */
export function ReturnsPage({ kind }: { kind: ReturnKind }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const isPurchase = kind === "purchase";
  const list = useQuery({
    queryKey: isPurchase ? queryKeys.returnablePurchases : queryKeys.returnableSales,
    queryFn: isPurchase ? listReturnablePurchases : listReturnableSales,
  });
  useLoadError(list.error, list.errorUpdatedAt, t("common.loadFailed"));
  const [open, setOpen] = useState(false);
  const [docId, setDocId] = useState("");
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: isPurchase ? queryKeys.returnablePurchases : queryKeys.returnableSales,
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.documents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.items.all });
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const source = list.data ?? [];
      const lines = source
        .filter((row) => row.stockDocumentId === docId)
        .map((row) => ({ stockLineId: row.stockLineId, qty: Number(qtyMap[row.stockLineId] ?? "0") }))
        .filter((row) => row.qty > 0);
      if (!docId || !lines.length) throw new Error(t("admin.orders.validation.lines"));
      if (isPurchase) return purchaseReturn({ stockDocumentId: docId, lines });
      return salesReturn({ stockDocumentId: docId, lines });
    },
    onSuccess: refresh,
  });

  const docs = useMemo(() => {
    const source = list.data ?? [];
    const map = new Map<string, ReturnableLine[]>();
    for (const row of source) {
      const bucket = map.get(row.stockDocumentId) ?? [];
      bucket.push(row);
      map.set(row.stockDocumentId, bucket);
    }
    return [...map.entries()];
  }, [list.data]);

  function openReturn() {
    setOpen(true);
    setDocId("");
    setQtyMap({});
  }

  return (
    <Page
      fullWidth
      title={isPurchase ? t("admin.menu.purchaseReturns") : t("admin.menu.salesReturns")}
      primaryAction={{
        content: isPurchase ? t("admin.returns.purchase") : t("admin.returns.sales"),
        onAction: openReturn,
      }}
    >
      <Card>
        <Text as="h2" variant="headingMd">
          {isPurchase ? t("admin.returns.purchaseable") : t("admin.returns.salesable")}
        </Text>
        <IndexTable
          itemCount={list.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("common.col.sku") },
            { title: t("admin.returns.openQty"), alignment: "end" },
          ]}
          loading={list.isLoading}
        >
          {(list.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.stockLineId} key={row.stockLineId} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>
                {row.sku} {row.name}
              </IndexTable.Cell>
              <IndexTable.Cell>{row.openQty}</IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={isPurchase ? t("admin.returns.purchase") : t("admin.returns.sales")}
        primaryAction={{
          content: t("common.save"),
          loading: mutation.isPending,
          onAction: () =>
            void mutation
              .mutateAsync()
              .then(() => setOpen(false))
              .catch((e) => toast.error(String(e.message))),
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            {docs.map(([id, lines]) => (
              <Button key={id} pressed={docId === id} onClick={() => setDocId(id)}>
                {lines[0]?.docNo}
              </Button>
            ))}
            {(docs.find(([id]) => id === docId)?.[1] ?? []).map((line) => (
              <TextField
                key={line.stockLineId}
                label={`${line.sku}（可退 ${line.openQty}）`}
                value={qtyMap[line.stockLineId] ?? ""}
                onChange={(value) => setQtyMap((prev) => ({ ...prev, [line.stockLineId]: value }))}
                autoComplete="off"
              />
            ))}
            {!docs.length ? <Text as="p">{t("common.noData")}</Text> : null}
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
