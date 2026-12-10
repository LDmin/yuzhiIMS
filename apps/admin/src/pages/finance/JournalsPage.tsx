import { Card, IndexTable, Page } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useI18n } from "../../i18n";
import { useLoadError } from "../../query";
import { listJournals } from "../../services/erp";
import { queryKeys } from "../../services/keys";

/** 记账凭证。 */
export function JournalsPage() {
  const { t } = useI18n();
  const journals = useQuery({ queryKey: queryKeys.journals, queryFn: listJournals });
  useLoadError(journals.error, journals.errorUpdatedAt, t("common.loadFailed"));
  const rows = journals.data ?? [];

  return (
    <Page fullWidth title={t("admin.menu.finance.journals")}>
      <Card padding="0">
        <IndexTable
          itemCount={rows.length}
          selectable={false}
          headings={[
            { title: t("admin.documents.col.time") },
            { title: t("admin.orders.col.docNo") },
            { title: t("admin.finance.memo") },
            { title: t("admin.finance.source") },
          ]}
          loading={journals.isLoading}
        >
          {rows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.entryDate.slice(0, 10)}</IndexTable.Cell>
              <IndexTable.Cell>{row.docNo}</IndexTable.Cell>
              <IndexTable.Cell>{row.memo}</IndexTable.Cell>
              <IndexTable.Cell>{row.sourceType}</IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
    </Page>
  );
}
