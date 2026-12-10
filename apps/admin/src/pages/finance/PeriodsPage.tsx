import { BlockStack, Button, Card, IndexTable, InlineStack, Page, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { useLoadError } from "../../query";
import { closePeriod, listPeriods, openPeriod } from "../../services/erp";
import { queryKeys } from "../../services/keys";
import { useToast } from "../../toast";

/** 打开和关闭会计期间。 */
export function PeriodsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const periods = useQuery({ queryKey: queryKeys.periods, queryFn: listPeriods });
  useLoadError(periods.error, periods.errorUpdatedAt, t("common.loadFailed"));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));

  const periodMutation = useMutation({
    mutationFn: ({ action }: { action: "open" | "close" }) =>
      action === "open" ? openPeriod(Number(year), Number(month)) : closePeriod(Number(year), Number(month)),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.periods }),
    onError: (error: Error) => toast.error(error.message),
  });

  const rows = periods.data ?? [];

  function statusLabel(status: string) {
    if (status === "open" || status === "closed") return t(`admin.finance.periodStatus.${status}`);
    return status;
  }

  return (
    <Page fullWidth title={t("admin.menu.finance.periods")}>
      <BlockStack gap="400">
        <Card>
          <InlineStack gap="200" blockAlign="end">
            <div style={{ width: 120 }}>
              <TextField label={t("admin.finance.year")} value={year} onChange={setYear} autoComplete="off" />
            </div>
            <div style={{ width: 96 }}>
              <TextField label={t("admin.finance.month")} value={month} onChange={setMonth} autoComplete="off" />
            </div>
            <Button loading={periodMutation.isPending} onClick={() => void periodMutation.mutate({ action: "open" })}>
              {t("admin.finance.openPeriod")}
            </Button>
            <Button tone="critical" loading={periodMutation.isPending} onClick={() => void periodMutation.mutate({ action: "close" })}>
              {t("admin.finance.closePeriod")}
            </Button>
          </InlineStack>
        </Card>
        <Card padding="0">
          <IndexTable
            itemCount={rows.length}
            selectable={false}
            headings={[
              { title: t("admin.finance.year") },
              { title: t("admin.finance.month") },
              { title: t("common.col.status") },
            ]}
            loading={periods.isLoading}
          >
            {rows.map((row, index) => (
              <IndexTable.Row id={row.id} key={row.id} position={index}>
                <IndexTable.Cell>{row.year}</IndexTable.Cell>
                <IndexTable.Cell>{row.month}</IndexTable.Cell>
                <IndexTable.Cell>{statusLabel(row.status)}</IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
      </BlockStack>
    </Page>
  );
}
