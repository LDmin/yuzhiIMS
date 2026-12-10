import { BlockStack, Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { money } from "../../api";
import { useI18n } from "../../i18n";
import { useLoadError } from "../../query";
import {
  createPurchaseInvoice,
  createSalesInvoice,
  listCustomerAging,
  listCustomers,
  listPurchaseInvoices,
  listSalesInvoices,
  listSupplierAging,
  listSuppliers,
  listUninvoicedPurchases,
  listUninvoicedSales,
  paySupplier,
  receiveCustomer,
  voidPurchaseInvoice,
  voidSalesInvoice,
  type InvoiceRow,
  type UninvoicedLine,
} from "../../services/erp";
import { queryKeys } from "../../services/keys";
import { useToast } from "../../toast";

const INVOICE_STATUS = ["open", "partial", "paid", "voided"] as const;

/**
 * 应收或应付：发票、收付款、账龄。
 */
export function InvoiceWorkbench(props: { kind: "purchase" | "sales" }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const purchaseSide = props.kind === "purchase";
  const invoices = useQuery({
    queryKey: purchaseSide ? queryKeys.purchaseInvoices : queryKeys.salesInvoices,
    queryFn: purchaseSide ? listPurchaseInvoices : listSalesInvoices,
  });
  const aging = useQuery({
    queryKey: purchaseSide ? queryKeys.supplierAging : queryKeys.customerAging,
    queryFn: purchaseSide ? listSupplierAging : listCustomerAging,
  });
  const partners = useQuery({
    queryKey: purchaseSide ? queryKeys.suppliers : queryKeys.customers,
    queryFn: purchaseSide ? listSuppliers : listCustomers,
  });
  const uninvoiced = useQuery({
    queryKey: purchaseSide ? queryKeys.uninvoicedPurchases : queryKeys.uninvoicedSales,
    queryFn: purchaseSide ? listUninvoicedPurchases : listUninvoicedSales,
  });
  useLoadError(invoices.error ?? aging.error, invoices.errorUpdatedAt, t("common.loadFailed"));

  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [partnerCode, setPartnerCode] = useState("");
  const [selectedLines, setSelectedLines] = useState<Record<string, string>>({});
  const [payInvoice, setPayInvoice] = useState<InvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState("");

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseInvoices });
    void queryClient.invalidateQueries({ queryKey: queryKeys.salesInvoices });
    void queryClient.invalidateQueries({ queryKey: queryKeys.uninvoicedPurchases });
    void queryClient.invalidateQueries({ queryKey: queryKeys.uninvoicedSales });
    void queryClient.invalidateQueries({ queryKey: queryKeys.customerAging });
    void queryClient.invalidateQueries({ queryKey: queryKeys.supplierAging });
    void queryClient.invalidateQueries({ queryKey: queryKeys.trialBalance });
    void queryClient.invalidateQueries({ queryKey: queryKeys.balanceSheet });
    void queryClient.invalidateQueries({ queryKey: queryKeys.incomeStatement });
    void queryClient.invalidateQueries({ queryKey: queryKeys.journals });
  };

  const invoiceMutation = useMutation({
    mutationFn: async () => {
      const lines = Object.entries(selectedLines)
        .map(([stockLineId, qty]) => ({ stockLineId, qty: Number(qty) }))
        .filter((line) => line.qty > 0);
      if (!partnerCode || !lines.length) throw new Error(t("admin.orders.validation.lines"));
      if (purchaseSide) return createPurchaseInvoice({ supplierCode: partnerCode, lines });
      return createSalesInvoice({ customerCode: partnerCode, lines });
    },
    onSuccess: () => {
      refresh();
      setInvoiceOpen(false);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const settleMutation = useMutation({
    mutationFn: async () => {
      if (!payInvoice) throw new Error(t("common.saveFailed"));
      const amount = Number(payAmount);
      if (!(amount > 0)) throw new Error(t("admin.finance.validation.amount"));
      if (purchaseSide) {
        return paySupplier({
          supplierCode: payInvoice.supplier!.code,
          amount,
          allocations: [{ invoiceId: payInvoice.id, amount }],
        });
      }
      return receiveCustomer({
        customerCode: payInvoice.customer!.code,
        amount,
        allocations: [{ invoiceId: payInvoice.id, amount }],
      });
    },
    onSuccess: () => {
      refresh();
      setPayInvoice(null);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) => (purchaseSide ? voidPurchaseInvoice(id) : voidSalesInvoice(id)),
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message),
  });

  const partnerOptions = useMemo(
    () => (partners.data ?? []).map((row) => ({ label: `${row.code} ${row.name}`, value: row.code })),
    [partners.data],
  );
  const candidateLines: UninvoicedLine[] = uninvoiced.data ?? [];
  const rows = invoices.data ?? [];
  const agingRows = aging.data ?? [];

  function statusLabel(status: string) {
    return (INVOICE_STATUS as readonly string[]).includes(status) ? t(`admin.finance.status.${status}`) : status;
  }

  function openInvoice() {
    setPartnerCode("");
    setSelectedLines({});
    setInvoiceOpen(true);
  }

  return (
    <Page
      fullWidth
      title={t(purchaseSide ? "admin.menu.finance.payables" : "admin.menu.finance.receivables")}
      primaryAction={{
        content: t(purchaseSide ? "admin.finance.createPurchaseInvoice" : "admin.finance.createSalesInvoice"),
        onAction: openInvoice,
      }}
    >
      <BlockStack gap="400">
        <BlockStack gap="200">
          <Text as="h2" variant="headingMd">
            {t(purchaseSide ? "admin.finance.purchaseInvoices" : "admin.finance.salesInvoices")}
          </Text>
        <Card padding="0">
          <IndexTable
            itemCount={rows.length}
            selectable={false}
            headings={[
              { title: t("admin.orders.col.docNo") },
              { title: t("admin.orders.col.partner") },
              { title: t("common.col.status") },
              { title: t("admin.finance.open"), alignment: "end" },
              { title: t("common.actions") },
            ]}
            loading={invoices.isLoading}
          >
            {rows.map((row, index) => (
              <IndexTable.Row id={row.id} key={row.id} position={index}>
                <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
                <IndexTable.Cell>{purchaseSide ? row.supplier?.name : row.customer?.name}</IndexTable.Cell>
                <IndexTable.Cell>{statusLabel(row.status)}</IndexTable.Cell>
                <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
                <IndexTable.Cell>
                  <InlineActions
                    payLabel={t(purchaseSide ? "admin.finance.pay" : "admin.finance.receive")}
                    voidLabel={t("admin.finance.void")}
                    canSettle={row.open > 0 && row.status !== "voided"}
                    canVoid={row.status === "open" && row.paid === 0}
                    onSettle={() => {
                      setPayInvoice(row);
                      setPayAmount(String(row.open));
                    }}
                    onVoid={() => void voidMutation.mutate(row.id)}
                  />
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
        </BlockStack>
        <BlockStack gap="200">
          <Text as="h2" variant="headingMd">
            {t(purchaseSide ? "admin.finance.agingSuppliers" : "admin.finance.agingCustomers")}
          </Text>
        <Card padding="0">
          <IndexTable
            itemCount={agingRows.length}
            selectable={false}
            headings={[
              { title: t("admin.orders.col.docNo") },
              { title: t("admin.orders.col.partner") },
              { title: t("admin.finance.open"), alignment: "end" },
              { title: t("admin.finance.overdueDays"), alignment: "end" },
            ]}
            loading={aging.isLoading}
          >
            {agingRows.map((row, index) => (
              <IndexTable.Row id={row.invoiceId} key={row.invoiceId} position={index}>
                <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
                <IndexTable.Cell>{purchaseSide ? row.supplier?.name : row.customer?.name}</IndexTable.Cell>
                <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
                <IndexTable.Cell>{row.overdueDays}</IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
        </BlockStack>
      </BlockStack>

      <Modal
        open={invoiceOpen}
        onClose={() => setInvoiceOpen(false)}
        title={t(purchaseSide ? "admin.finance.createPurchaseInvoice" : "admin.finance.createSalesInvoice")}
        primaryAction={{
          content: t("common.save"),
          loading: invoiceMutation.isPending,
          onAction: () => void invoiceMutation.mutate(),
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setInvoiceOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <Select label={t("admin.orders.col.partner")} options={partnerOptions} value={partnerCode} onChange={setPartnerCode} />
            {candidateLines.map((line) => (
              <TextField
                key={line.stockLineId}
                label={`${line.docNo} ${line.sku}（可开 ${line.openQty}）`}
                value={selectedLines[line.stockLineId] ?? ""}
                onChange={(value) => setSelectedLines((prev) => ({ ...prev, [line.stockLineId]: value }))}
                autoComplete="off"
                placeholder={String(line.openQty)}
              />
            ))}
            {!candidateLines.length ? <Text as="p">{t("common.noData")}</Text> : null}
          </FormLayout>
        </Modal.Section>
      </Modal>

      <Modal
        open={Boolean(payInvoice)}
        onClose={() => setPayInvoice(null)}
        title={t(purchaseSide ? "admin.finance.pay" : "admin.finance.receive")}
        primaryAction={{
          content: t("common.save"),
          loading: settleMutation.isPending,
          onAction: () => void settleMutation.mutate(),
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setPayInvoice(null) }]}
      >
        <Modal.Section>
          <FormLayout>
            <Text as="p">
              {payInvoice?.docNo} {t("admin.finance.open")} {money(payInvoice?.open)}
            </Text>
            <TextField label={t("admin.finance.amount")} value={payAmount} onChange={setPayAmount} autoComplete="off" />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}

function InlineActions(props: {
  payLabel: string;
  voidLabel: string;
  canSettle: boolean;
  canVoid: boolean;
  onSettle: () => void;
  onVoid: () => void;
}) {
  return (
    <InlineStack gap="200">
      {props.canSettle ? (
        <Button size="slim" onClick={props.onSettle}>
          {props.payLabel}
        </Button>
      ) : null}
      {props.canVoid ? (
        <Button size="slim" tone="critical" onClick={props.onVoid}>
          {props.voidLabel}
        </Button>
      ) : null}
    </InlineStack>
  );
}
