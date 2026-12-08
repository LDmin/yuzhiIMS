import { Card, IndexTable, Page } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listAuditLogs } from "../services/erp";
import { queryKeys } from "../services/keys";

/**
 * 最近的采购、销售等关键操作记录。
 */
export function AuditLogPage() {
  const { t } = useI18n();
  const query = useQuery({ queryKey: queryKeys.auditLogs, queryFn: listAuditLogs });
  useLoadError(query.error, query.errorUpdatedAt, t("common.loadFailed"));
  const rows = query.data ?? [];

  return (
    <Page fullWidth title={t("admin.menu.audit")}>
      <Card padding="0">
        <IndexTable
          itemCount={rows.length}
          selectable={false}
          loading={query.isLoading}
          headings={[
            { title: t("admin.audit.when") },
            { title: t("admin.audit.actor") },
            { title: t("admin.audit.action") },
            { title: t("admin.audit.entity") },
          ]}
        >
          {rows.map((row, index) => (
            <IndexTable.Row id={row.id} key={row.id} position={index}>
              <IndexTable.Cell>{row.createdAt.replace("T", " ").slice(0, 19)}</IndexTable.Cell>
              <IndexTable.Cell>{row.actor?.displayName ?? t("common.emDash")}</IndexTable.Cell>
              <IndexTable.Cell>{row.action}</IndexTable.Cell>
              <IndexTable.Cell>
                {row.entityType} {row.entityId.slice(0, 8)}
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
    </Page>
  );
}
