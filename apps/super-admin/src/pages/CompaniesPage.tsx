import {
  BlockStack,
  Button,
  Card,
  Checkbox,
  IndexTable,
  InlineStack,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listPlatformCompanies, updatePlatformCompany, type CompanyInfo } from "../services/company";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type Draft = {
  enabled: boolean;
  expiresAt: string;
  plan: string;
  feeRemark: string;
};

/**
 * 平台租户：启用状态、套餐费用备注与到期时间。
 */
export function CompaniesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const companiesQuery = useQuery({ queryKey: queryKeys.platformCompanies, queryFn: listPlatformCompanies });
  useLoadError(companiesQuery.error, companiesQuery.errorUpdatedAt, t("common.loadFailed"));
  const rows = companiesQuery.data ?? [];
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const saveMutation = useMutation({
    mutationFn: (input: { id: string } & Draft) =>
      updatePlatformCompany(input.id, {
        enabled: input.enabled,
        expiresAt: input.expiresAt,
        plan: input.plan,
        feeRemark: input.feeRemark,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.platformCompanies });
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function draftFor(row: CompanyInfo): Draft {
    return (
      drafts[row.id] ?? {
        enabled: row.enabled,
        expiresAt: row.expiresAt.slice(0, 10),
        plan: row.plan || "trial",
        feeRemark: row.feeRemark ?? "",
      }
    );
  }

  const planOptions = [
    { value: "trial", label: t("super.companies.plan.trial") },
    { value: "standard", label: t("super.companies.plan.standard") },
    { value: "pro", label: t("super.companies.plan.pro") },
  ];

  return (
    <Page fullWidth title={t("super.companies.title")}>
      <BlockStack gap="400">
        <Card padding="0">
          <IndexTable
            itemCount={rows.length}
            headings={[
              { title: t("admin.companies.col.code") },
              { title: t("admin.companies.col.name") },
              { title: t("admin.companies.col.members") },
              { title: t("super.companies.col.plan") },
              { title: t("admin.companies.col.enabled") },
              { title: t("admin.companies.col.expiresAt") },
              { title: t("super.companies.col.feeRemark") },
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
                    <Select
                      label={t("super.companies.col.plan")}
                      labelHidden
                      options={planOptions}
                      value={draft.plan}
                      onChange={(value) => setDrafts((current) => ({ ...current, [row.id]: { ...draft, plan: value } }))}
                    />
                  </IndexTable.Cell>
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
                    <TextField
                      label={t("super.companies.col.feeRemark")}
                      labelHidden
                      value={draft.feeRemark}
                      onChange={(value) => setDrafts((current) => ({ ...current, [row.id]: { ...draft, feeRemark: value } }))}
                      autoComplete="off"
                      placeholder={t("super.companies.feeRemarkPh")}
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
                      <Button onClick={() => navigate(`/companies/users?companyId=${encodeURIComponent(row.id)}`)}>
                        {t("super.companies.people")}
                      </Button>
                      <Button
                        onClick={() =>
                          saveMutation.mutate({
                            id: row.id,
                            enabled: draft.enabled,
                            plan: draft.plan,
                            feeRemark: draft.feeRemark,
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
