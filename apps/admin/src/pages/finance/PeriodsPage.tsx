import { BlockStack, Box, Button, Card, IndexTable, InlineStack, Page, Popover, Select, Text } from "@shopify/polaris";
import { QuestionCircleIcon } from "@shopify/polaris-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../../i18n";
import { useLoadError } from "../../query";
import { closePeriod, listPeriods, openPeriod } from "../../services/erp";
import { queryKeys } from "../../services/keys";
import { useToast } from "../../toast";

/** 期间只记到年月。 */
function periodLabel(year: number, month: number) {
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { year: "numeric", month: "long" });
}

/** 打开和关闭会计期间。 */
export function PeriodsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const periods = useQuery({ queryKey: queryKeys.periods, queryFn: listPeriods });
  useLoadError(periods.error, periods.errorUpdatedAt, t("common.loadFailed"));
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [month, setMonth] = useState(() => String(new Date().getMonth() + 1));
  const [helpOpen, setHelpOpen] = useState(false);

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    return Array.from({ length: 11 }, (_, index) => {
      const value = String(current - 5 + index);
      return { label: value, value };
    });
  }, []);
  const monthOptions = useMemo(
    () =>
      Array.from({ length: 12 }, (_, index) => {
        const value = String(index + 1);
        return {
          label: new Date(2000, index, 1).toLocaleDateString(undefined, { month: "long" }),
          value,
        };
      }),
    [],
  );

  const openMutation = useMutation({
    mutationFn: () => openPeriod(Number(year), Number(month)),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.periods }),
    onError: (error: Error) => toast.error(error.message),
  });
  const closeMutation = useMutation({
    mutationFn: (row: { year: number; month: number }) => closePeriod(row.year, row.month),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.periods }),
    onError: (error: Error) => toast.error(error.message),
  });

  const rows = periods.data ?? [];

  function statusLabel(status: string) {
    if (status === "open" || status === "closed") return t(`admin.finance.periodStatus.${status}`);
    return status;
  }

  return (
    <Page
      fullWidth
      title={t("admin.menu.finance.periods")}
      titleMetadata={
        <Popover
          active={helpOpen}
          preferredAlignment="left"
          onClose={() => setHelpOpen(false)}
          activator={
            <Button
              icon={QuestionCircleIcon}
              variant="plain"
              accessibilityLabel={t("admin.finance.periodHelpLabel")}
              onClick={() => setHelpOpen((open) => !open)}
            />
          }
        >
          <Box padding="400" width="320px">
            <BlockStack gap="200">
              <Text as="p">{t("admin.finance.periodHelp.open")}</Text>
              <Text as="p">{t("admin.finance.periodHelp.close")}</Text>
            </BlockStack>
          </Box>
        </Popover>
      }
    >
      <BlockStack gap="400">
        <Card>
          <InlineStack gap="200" blockAlign="end">
            <div style={{ width: 120 }}>
              <Select label={t("admin.finance.year")} options={yearOptions} value={year} onChange={setYear} />
            </div>
            <div style={{ width: 140 }}>
              <Select label={t("admin.finance.month")} options={monthOptions} value={month} onChange={setMonth} />
            </div>
            <Button loading={openMutation.isPending} onClick={() => void openMutation.mutate()}>
              {t("admin.finance.openPeriod")}
            </Button>
          </InlineStack>
        </Card>
        <Card padding="0">
          <div className="table-labels">
            <IndexTable
              itemCount={rows.length}
              selectable={false}
              headings={[{ title: t("admin.finance.periodDate") }, { title: t("common.col.status") }]}
              loading={periods.isLoading}
            >
              {rows.map((row, index) => (
                <IndexTable.Row id={row.id} key={row.id} position={index}>
                  <IndexTable.Cell>{periodLabel(row.year, row.month)}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={row.status === "open"}
                      aria-label={`${periodLabel(row.year, row.month)} ${statusLabel(row.status)}`}
                      title={row.status === "closed" ? t("admin.finance.periodHelp.close") : undefined}
                      className={row.status === "open" ? "period-switch is-on" : "period-switch"}
                      disabled={row.status !== "open" || closeMutation.isPending}
                      onClick={() => void closeMutation.mutate({ year: row.year, month: row.month })}
                    />
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          </div>
        </Card>
      </BlockStack>
    </Page>
  );
}
