import { BlockStack, Card, InlineGrid, Page, Text } from "@shopify/polaris";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { listPlatformCompanies } from "../services/company";
import { queryKeys } from "../services/keys";

/**
 * 平台总览：租户数量、试用/宽限/停用概况。
 */
export function DashboardPage() {
  const { t } = useI18n();
  const companiesQuery = useQuery({ queryKey: queryKeys.platformCompanies, queryFn: listPlatformCompanies });
  useLoadError(companiesQuery.error, companiesQuery.errorUpdatedAt, t("common.loadFailed"));
  const rows = companiesQuery.data ?? [];

  const stats = useMemo(() => {
    const enabled = rows.filter((row) => row.enabled && row.usable && !row.grace).length;
    const grace = rows.filter((row) => row.grace && row.usable).length;
    const disabled = rows.filter((row) => !row.usable || !row.enabled).length;
    const members = rows.reduce((sum, row) => sum + (row.memberCount ?? 0), 0);
    return { total: rows.length, enabled, grace, disabled, members };
  }, [rows]);

  return (
    <Page title={t("super.dashboard.title")}>
      <BlockStack gap="400">
        <InlineGrid columns={{ xs: 1, sm: 2, md: 5 }} gap="400">
          <Card>
            <Text as="p" tone="subdued">
              {t("super.dashboard.stat.total")}
            </Text>
            <Text as="h2" variant="headingXl">
              {stats.total}
            </Text>
          </Card>
          <Card>
            <Text as="p" tone="subdued">
              {t("super.dashboard.stat.active")}
            </Text>
            <Text as="h2" variant="headingXl">
              {stats.enabled}
            </Text>
          </Card>
          <Card>
            <Text as="p" tone="subdued">
              {t("super.dashboard.stat.grace")}
            </Text>
            <Text as="h2" variant="headingXl">
              {stats.grace}
            </Text>
          </Card>
          <Card>
            <Text as="p" tone="subdued">
              {t("super.dashboard.stat.disabled")}
            </Text>
            <Text as="h2" variant="headingXl">
              {stats.disabled}
            </Text>
          </Card>
          <Card>
            <Text as="p" tone="subdued">
              {t("super.dashboard.stat.members")}
            </Text>
            <Text as="h2" variant="headingXl">
              {stats.members}
            </Text>
          </Card>
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}
