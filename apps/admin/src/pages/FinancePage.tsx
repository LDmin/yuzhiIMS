import { Button, Card, FormLayout, IndexTable, InlineStack, Modal, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { money } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  closePeriod,
  createPurchaseInvoice,
  createSalesInvoice,
  getBalanceSheet,
  getIncomeStatement,
  getTrialBalance,
  listCustomerAging,
  listCustomers,
  listJournals,
  listPeriods,
  listPurchaseInvoices,
  listSalesInvoices,
  listSupplierAging,
  listSuppliers,
  listUninvoicedPurchases,
  listUninvoicedSales,
  openPeriod,
  paySupplier,
  receiveCustomer,
  voidPurchaseInvoice,
  voidSalesInvoice,
  type InvoiceRow,
  type UninvoicedLine,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 财务：开票、收付款、期间和科目余额。
 */
export function FinancePage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const purchase = useQuery({ queryKey: queryKeys.purchaseInvoices, queryFn: listPurchaseInvoices });
  const sales = useQuery({ queryKey: queryKeys.salesInvoices, queryFn: listSalesInvoices });
  const trial = useQuery({ queryKey: queryKeys.trialBalance, queryFn: getTrialBalance });
  const balanceSheet = useQuery({ queryKey: queryKeys.balanceSheet, queryFn: getBalanceSheet });
  const income = useQuery({ queryKey: queryKeys.incomeStatement, queryFn: getIncomeStatement });
  const customerAging = useQuery({ queryKey: queryKeys.customerAging, queryFn: listCustomerAging });
  const supplierAging = useQuery({ queryKey: queryKeys.supplierAging, queryFn: listSupplierAging });
  const journals = useQuery({ queryKey: queryKeys.journals, queryFn: listJournals });
  const periods = useQuery({ queryKey: queryKeys.periods, queryFn: listPeriods });
  const suppliers = useQuery({ queryKey: queryKeys.suppliers, queryFn: listSuppliers });
  const customers = useQuery({ queryKey: queryKeys.customers, queryFn: listCustomers });
  const uninvoicedPo = useQuery({ queryKey: queryKeys.uninvoicedPurchases, queryFn: listUninvoicedPurchases });
  const uninvoicedSo = useQuery({ queryKey: queryKeys.uninvoicedSales, queryFn: listUninvoicedSales });
  useLoadError(purchase.error ?? sales.error ?? trial.error, purchase.errorUpdatedAt, t("common.loadFailed"));

  const [invoiceKind, setInvoiceKind] = useState<"purchase" | "sales" | null>(null);
  const [partnerCode, setPartnerCode] = useState("");
  const [selectedLines, setSelectedLines] = useState<Record<string, string>>({});
  const [payInvoice, setPayInvoice] = useState<InvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [periodYear, setPeriodYear] = useState(String(new Date().getFullYear()));
  const [periodMonth, setPeriodMonth] = useState(String(new Date().getMonth() + 1));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.purchaseInvoices });
    void queryClient.invalidateQueries({ queryKey: queryKeys.salesInvoices });
    void queryClient.invalidateQueries({ queryKey: queryKeys.uninvoicedPurchases });
    void queryClient.invalidateQueries({ queryKey: queryKeys.uninvoicedSales });
    void queryClient.invalidateQueries({ queryKey: queryKeys.trialBalance });
    void queryClient.invalidateQueries({ queryKey: queryKeys.balanceSheet });
    void queryClient.invalidateQueries({ queryKey: queryKeys.incomeStatement });
    void queryClient.invalidateQueries({ queryKey: queryKeys.customerAging });
    void queryClient.invalidateQueries({ queryKey: queryKeys.supplierAging });
    void queryClient.invalidateQueries({ queryKey: queryKeys.journals });
    void queryClient.invalidateQueries({ queryKey: queryKeys.periods });
  };

  const invoiceMutation = useMutation({
    mutationFn: async () => {
      const lines = Object.entries(selectedLines)
        .map(([stockLineId, qty]) => ({ stockLineId, qty: Number(qty) }))
        .filter((line) => line.qty > 0);
      if (!partnerCode || !lines.length) throw new Error(t("admin.orders.validation.lines"));
      if (invoiceKind === "purchase") return createPurchaseInvoice({ supplierCode: partnerCode, lines });
      return createSalesInvoice({ customerCode: partnerCode, lines });
    },
    onSuccess: refresh,
  });

  const settleMutation = useMutation({
    mutationFn: async () => {
      if (!payInvoice) throw new Error(t("common.saveFailed"));
      const amount = Number(payAmount);
      if (!(amount > 0)) throw new Error(t("admin.finance.validation.amount"));
      if (payInvoice.supplier) {
        return paySupplier({
          supplierCode: payInvoice.supplier.code,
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
    onSuccess: refresh,
  });

  const voidMutation = useMutation({
    mutationFn: ({ kind, id }: { kind: "purchase" | "sales"; id: string }) =>
      kind === "purchase" ? voidPurchaseInvoice(id) : voidSalesInvoice(id),
    onSuccess: refresh,
  });

  const periodMutation = useMutation({
    mutationFn: ({ action }: { action: "open" | "close" }) =>
      action === "open" ? openPeriod(Number(periodYear), Number(periodMonth)) : closePeriod(Number(periodYear), Number(periodMonth)),
    onSuccess: refresh,
  });

  const partnerOptions = useMemo(() => {
    const rows = invoiceKind === "purchase" ? suppliers.data ?? [] : customers.data ?? [];
    return rows.map((row) => ({ label: `${row.code} ${row.name}`, value: row.code }));
  }, [invoiceKind, suppliers.data, customers.data]);

  const candidateLines: UninvoicedLine[] = invoiceKind === "purchase" ? uninvoicedPo.data ?? [] : uninvoicedSo.data ?? [];

  function openInvoice(kind: "purchase" | "sales") {
    setInvoiceKind(kind);
    setPartnerCode("");
    setSelectedLines({});
  }

  return (
    <Page
      fullWidth
      title={t("admin.menu.finance")}
      primaryAction={{ content: t("admin.finance.createPurchaseInvoice"), onAction: () => openInvoice("purchase") }}
      secondaryActions={[{ content: t("admin.finance.createSalesInvoice"), onAction: () => openInvoice("sales") }]}
    >
      <Card>
        <InlineStack align="space-between" blockAlign="center">
          <Text as="h2" variant="headingMd">
            {t("admin.finance.periods")}
          </Text>
          <InlineStack gap="200">
            <div style={{ width: 100 }}>
              <TextField label={t("admin.finance.year")} labelHidden value={periodYear} onChange={setPeriodYear} autoComplete="off" />
            </div>
            <div style={{ width: 80 }}>
              <TextField label={t("admin.finance.month")} labelHidden value={periodMonth} onChange={setPeriodMonth} autoComplete="off" />
            </div>
            <Button onClick={() => void periodMutation.mutateAsync({ action: "open" }).catch((e) => toast.error(String(e.message)))}>
              {t("admin.finance.openPeriod")}
            </Button>
            <Button tone="critical" onClick={() => void periodMutation.mutateAsync({ action: "close" }).catch((e) => toast.error(String(e.message)))}>
              {t("admin.finance.closePeriod")}
            </Button>
          </InlineStack>
        </InlineStack>
        <Text as="p" tone="subdued">
          {(periods.data ?? []).map((row) => `${row.year}-${row.month}:${row.status}`).join("  ") || t("common.noData")}
        </Text>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.purchaseInvoices")}
        </Text>
        <IndexTable
          itemCount={purchase.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("common.col.status") },
            { title: t("admin.finance.open"), alignment: "end" },
            { title: t("common.actions") },
          ]}
          loading={purchase.isLoading}
        >
          {(purchase.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.supplier?.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.status}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack gap="200">
                  {row.open > 0 && row.status !== "voided" ? (
                    <Button
                      size="slim"
                      onClick={() => {
                        setPayInvoice(row);
                        setPayAmount(String(row.open));
                      }}
                    >
                      {t("admin.finance.pay")}
                    </Button>
                  ) : null}
                  {row.status === "open" && row.paid === 0 ? (
                    <Button
                      size="slim"
                      tone="critical"
                      onClick={() =>
                        void voidMutation.mutateAsync({ kind: "purchase", id: row.id }).catch((e) => toast.error(String(e.message)))
                      }
                    >
                      {t("admin.finance.void")}
                    </Button>
                  ) : null}
                </InlineStack>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.salesInvoices")}
        </Text>
        <IndexTable
          itemCount={sales.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("common.col.status") },
            { title: t("admin.finance.open"), alignment: "end" },
            { title: t("common.actions") },
          ]}
          loading={sales.isLoading}
        >
          {(sales.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.customer?.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.status}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
              <IndexTable.Cell>
                <InlineStack gap="200">
                  {row.open > 0 && row.status !== "voided" ? (
                    <Button
                      size="slim"
                      onClick={() => {
                        setPayInvoice(row);
                        setPayAmount(String(row.open));
                      }}
                    >
                      {t("admin.finance.receive")}
                    </Button>
                  ) : null}
                  {row.status === "open" && row.paid === 0 ? (
                    <Button
                      size="slim"
                      tone="critical"
                      onClick={() =>
                        void voidMutation.mutateAsync({ kind: "sales", id: row.id }).catch((e) => toast.error(String(e.message)))
                      }
                    >
                      {t("admin.finance.void")}
                    </Button>
                  ) : null}
                </InlineStack>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.trialBalance")}
        </Text>
        <IndexTable
          itemCount={trial.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.finance.account") },
            { title: t("admin.finance.debit"), alignment: "end" },
            { title: t("admin.finance.credit"), alignment: "end" },
          ]}
          loading={trial.isLoading}
        >
          {(trial.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.code} key={row.code} position={index}>
              <IndexTable.Cell>
                {row.code} {row.name}
              </IndexTable.Cell>
              <IndexTable.Cell>{money(row.debit)}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.credit)}</IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.balanceSheet")}
        </Text>
        <Text as="p">
          {t("admin.finance.assets")} {money(balanceSheet.data?.assetTotal ?? 0)} · {t("admin.finance.liabilities")}{" "}
          {money(balanceSheet.data?.liabilityTotal ?? 0)} · {t("admin.finance.profit")} {money(balanceSheet.data?.profit ?? 0)}
        </Text>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.income")}
        </Text>
        <Text as="p">
          {t("admin.finance.profit")} {money(income.data?.profit ?? 0)}
        </Text>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.agingCustomers")}
        </Text>
        <IndexTable
          itemCount={customerAging.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("admin.finance.open"), alignment: "end" },
            { title: t("admin.finance.overdueDays"), alignment: "end" },
          ]}
        >
          {(customerAging.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.invoiceId} key={row.invoiceId} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.customer?.name}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
              <IndexTable.Cell>{row.overdueDays}</IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.agingSuppliers")}
        </Text>
        <IndexTable
          itemCount={supplierAging.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.orders.col.partner") },
            { title: t("admin.finance.open"), alignment: "end" },
            { title: t("admin.finance.overdueDays"), alignment: "end" },
          ]}
        >
          {(supplierAging.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.invoiceId} key={row.invoiceId} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.supplier?.name}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
              <IndexTable.Cell>{row.overdueDays}</IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
      <div style={{ height: 16 }} />
      <Card>
        <Text as="h2" variant="headingMd">
          {t("admin.finance.journals")}
        </Text>
        <IndexTable
          itemCount={journals.data?.length ?? 0}
          selectable={false}
          headings={[
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.finance.memo") },
            { title: t("common.col.status") },
          ]}
          loading={journals.isLoading}
        >
          {(journals.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.memo}</IndexTable.Cell>
              <IndexTable.Cell>{row.sourceType}</IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>

      <Modal
        open={Boolean(invoiceKind)}
        onClose={() => setInvoiceKind(null)}
        title={invoiceKind === "purchase" ? t("admin.finance.createPurchaseInvoice") : t("admin.finance.createSalesInvoice")}
        primaryAction={{
          content: t("common.save"),
          loading: invoiceMutation.isPending,
          onAction: () =>
            void invoiceMutation
              .mutateAsync()
              .then(() => setInvoiceKind(null))
              .catch((e) => toast.error(String(e.message))),
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setInvoiceKind(null) }]}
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
        title={payInvoice?.supplier ? t("admin.finance.pay") : t("admin.finance.receive")}
        primaryAction={{
          content: t("common.save"),
          loading: settleMutation.isPending,
          onAction: () =>
            void settleMutation
              .mutateAsync()
              .then(() => setPayInvoice(null))
              .catch((e) => toast.error(String(e.message))),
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
