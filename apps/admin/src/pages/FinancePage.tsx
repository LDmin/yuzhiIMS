import { Card, IndexTable, Page, Text } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { getTrialBalance, listPurchaseInvoices, listSalesInvoices } from "../services/erp";
import { queryKeys } from "../services/keys";
import { money } from "../api";

/**
 * 发票列表和科目余额。
 */
export function FinancePage() {
  const { t } = useI18n();
  const purchase = useQuery({ queryKey: queryKeys.purchaseInvoices, queryFn: listPurchaseInvoices });
  const sales = useQuery({ queryKey: queryKeys.salesInvoices, queryFn: listSalesInvoices });
  const trial = useQuery({ queryKey: queryKeys.trialBalance, queryFn: getTrialBalance });
  useLoadError(
    purchase.error ?? sales.error ?? trial.error,
    Math.max(purchase.errorUpdatedAt, sales.errorUpdatedAt, trial.errorUpdatedAt),
    t("common.loadFailed"),
  );

  return (
    <Page fullWidth title={t("admin.menu.finance")}>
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
          ]}
          loading={purchase.isLoading}
        >
          {(purchase.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.supplier?.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.status}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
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
          ]}
          loading={sales.isLoading}
        >
          {(sales.data ?? []).map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.customer?.name}</IndexTable.Cell>
              <IndexTable.Cell>{row.status}</IndexTable.Cell>
              <IndexTable.Cell>{money(row.open)}</IndexTable.Cell>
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
    </Page>
  );
}
