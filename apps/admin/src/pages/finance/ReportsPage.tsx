import { BlockStack, Card, IndexTable, Page, Text } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { money } from "../../api";
import { useI18n } from "../../i18n";
import { useLoadError } from "../../query";
import { getBalanceSheet, getIncomeStatement, getTrialBalance, type StatementLine } from "../../services/erp";
import { queryKeys } from "../../services/keys";

/** 科目余额、资产负债表和利润表。 */
export function ReportsPage() {
  const { t } = useI18n();
  const trial = useQuery({ queryKey: queryKeys.trialBalance, queryFn: getTrialBalance });
  const balanceSheet = useQuery({ queryKey: queryKeys.balanceSheet, queryFn: getBalanceSheet });
  const income = useQuery({ queryKey: queryKeys.incomeStatement, queryFn: getIncomeStatement });
  useLoadError(trial.error ?? balanceSheet.error ?? income.error, trial.errorUpdatedAt, t("common.loadFailed"));

  return (
    <Page fullWidth title={t("admin.menu.finance.reports")}>
      <BlockStack gap="400">
        <BlockStack gap="200">
          <Text as="h2" variant="headingMd">
            {t("admin.finance.trialBalance")}
          </Text>
        <Card padding="0">
          <div className="table-labels">
          <IndexTable
            itemCount={trial.data?.length ?? 0}
            selectable={false}
            headings={[
              { title: t("admin.finance.account") },
              { title: t("admin.finance.debit") },
              { title: t("admin.finance.credit") },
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
          </div>
        </Card>
        </BlockStack>
        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              {t("admin.finance.balanceSheet")}
            </Text>
            <StatementTable title={t("admin.finance.assets")} rows={balanceSheet.data?.assets ?? []} />
            <StatementTable title={t("admin.finance.liabilities")} rows={balanceSheet.data?.liabilities ?? []} />
            <Text as="p">
              {t("admin.finance.assets")} {money(balanceSheet.data?.assetTotal ?? 0)} · {t("admin.finance.liabilities")}{" "}
              {money(balanceSheet.data?.liabilityTotal ?? 0)} · {t("admin.finance.profit")} {money(balanceSheet.data?.profit ?? 0)}
            </Text>
          </BlockStack>
        </Card>
        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">
              {t("admin.finance.income")}
            </Text>
            <StatementTable title={t("admin.finance.revenue")} rows={income.data?.income ?? []} />
            <StatementTable title={t("admin.finance.expense")} rows={income.data?.expense ?? []} />
            <Text as="p">
              {t("admin.finance.profit")} {money(income.data?.profit ?? 0)}
            </Text>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}

function StatementTable(props: { title: string; rows: StatementLine[] }) {
  const { t } = useI18n();
  return (
    <BlockStack gap="200">
      <Text as="h3" variant="headingSm">
        {props.title}
      </Text>
    <div className="table-labels">
    <IndexTable
      itemCount={props.rows.length}
      selectable={false}
      headings={[
        { title: t("admin.finance.account") },
        { title: t("admin.finance.amount") },
      ]}
    >
      {props.rows.map((row, index) => (
        <IndexTable.Row id={`${props.title}-${row.code}`} key={row.code} position={index}>
          <IndexTable.Cell>
            {row.code} {row.name}
          </IndexTable.Cell>
          <IndexTable.Cell>{money(row.balance ?? row.amount ?? 0)}</IndexTable.Cell>
        </IndexTable.Row>
      ))}
    </IndexTable>
    </div>
    </BlockStack>
  );
}
