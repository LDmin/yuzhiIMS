import { Banner, BlockStack, Button, Card, Checkbox, IndexTable, InlineStack, Page, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listPlatformCompanies, updatePlatformCompany, type CompanyInfo } from "../services/company";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

/**
 * 平台管理员维护公司启用状态和到期时间。
 */
export function CompaniesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const companiesQuery = useQuery({ queryKey: queryKeys.platformCompanies, queryFn: listPlatformCompanies });
  useLoadError(companiesQuery.error, companiesQuery.errorUpdatedAt, t("common.loadFailed"));
  const rows = companiesQuery.data ?? [];
  const [drafts, setDrafts] = useState<Record<string, { enabled: boolean; expiresAt: string }>>({});

  const saveMutation = useMutation({
    mutationFn: (input: { id: string; enabled: boolean; expiresAt: string }) =>
      updatePlatformCompany(input.id, { enabled: input.enabled, expiresAt: input.expiresAt }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.platformCompanies });
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function draftFor(row: CompanyInfo) {
    return (
      drafts[row.id] ?? {
        enabled: row.enabled,
        expiresAt: row.expiresAt.slice(0, 10),
      }
    );
  }

  return (
    <Page fullWidth title={t("admin.companies.title")}>
      <BlockStack gap="400">
        <Banner tone="info">{t("admin.companies.hint")}</Banner>
        <Card padding="0">
          <IndexTable
            itemCount={rows.length}
            headings={[
              { title: t("admin.companies.col.code") },
              { title: t("admin.companies.col.name") },
              { title: t("admin.companies.col.members") },
              { title: t("admin.companies.col.enabled") },
              { title: t("admin.companies.col.expiresAt") },
              { title: t("admin.companies.col.grace") },
              { title: t("common.actions") },
            ]}
            selectable={false}
          >
            {rows.map((row, index) => {
              const draft = draftFor(row);
              return (
                <IndexTable.Row id={row.id} key={row.id} position={index}>
                  <IndexTable.Cell>{row.code}</IndexTable.Cell>
                  <IndexTable.Cell>{row.name}</IndexTable.Cell>
                  <IndexTable.Cell>{row.memberCount ?? 0}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Checkbox
                      label={t("admin.companies.col.enabled")}
                      labelHidden
                      checked={draft.enabled}
                      onChange={(checked) =>
                        setDrafts((current) => ({ ...current, [row.id]: { ...draft, enabled: checked } }))
                      }
                    />
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <TextField
                      label={t("admin.companies.col.expiresAt")}
                      labelHidden
                      type="date"
                      value={draft.expiresAt}
                      onChange={(value) => setDrafts((current) => ({ ...current, [row.id]: { ...draft, expiresAt: value } }))}
                      autoComplete="off"
                    />
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone={row.grace ? "caution" : undefined}>
                      {row.graceEndsAt.slice(0, 10)}
                      {row.grace ? ` · ${t("admin.companies.inGrace")}` : ""}
                      {!row.usable ? ` · ${t("admin.companies.unusable")}` : ""}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <InlineStack gap="200">
                      <Button
                        onClick={() =>
                          saveMutation.mutate({
                            id: row.id,
                            enabled: draft.enabled,
                            expiresAt: new Date(`${draft.expiresAt}T23:59:59.000Z`).toISOString(),
                          })
                        }
                        loading={saveMutation.isPending}
                      >
                        {t("common.save")}
                      </Button>
                    </InlineStack>
                  </IndexTable.Cell>
                </IndexTable.Row>
              );
            })}
          </IndexTable>
        </Card>
      </BlockStack>
    </Page>
  );
}
