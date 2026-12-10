import {
  BlockStack,
  Button,
  Card,
  Checkbox,
  FormLayout,
  IndexTable,
  InlineGrid,
  InlineStack,
  Modal,
  Page,
  Select,
  Text,
  TextField,
  UnstyledButton,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { issueAdminSso } from "../services/auth";
import {
  listPlatformCompanies,
  listPlatformCompanyDepartments,
  listPlatformCompanyMembers,
  listPlatformCompanyWarehouses,
  listUnassignedPlatformUsers,
  updatePlatformCompanyMember,
  updateUnassignedPlatformUser,
  type PlatformCompanyMember,
  type PlatformMemberPatch,
  type UnassignedPlatformUser,
} from "../services/company";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

const UNASSIGNED_KEY = "__unassigned__";

type MemberPermKey =
  | "canQuery"
  | "canInbound"
  | "canOutbound"
  | "canAdjust"
  | "canPurchase"
  | "canSales"
  | "canApprovePurchase"
  | "canApproveSales"
  | "canFinance"
  | "canStocktake"
  | "canTransfer"
  | "canManageOrg"
  | "canManageItems";

type MemberPerms = Record<MemberPermKey, boolean>;

/**
 * 平台账号：左侧公司 + 未入公司；右侧对应人员列表。
 */
export function UsersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const companiesQuery = useQuery({ queryKey: queryKeys.platformCompanies, queryFn: listPlatformCompanies });
  useLoadError(companiesQuery.error, companiesQuery.errorUpdatedAt, t("common.loadFailed"));
  const companies = companiesQuery.data ?? [];
  const requestedCompanyId = searchParams.get("companyId")?.trim() || "";
  const [selectedKey, setSelectedKey] = useState("");
  const showUnassigned = selectedKey === UNASSIGNED_KEY;
  const selectedCompanyId = showUnassigned ? "" : selectedKey;

  const [editOpen, setEditOpen] = useState(false);
  const [editMember, setEditMember] = useState<PlatformCompanyMember | null>(null);
  const [editUnassigned, setEditUnassigned] = useState<UnassignedPlatformUser | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [kind, setKind] = useState<"admin" | "member">("member");
  const [departmentId, setDepartmentId] = useState("");
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [perms, setPerms] = useState<MemberPerms>({
    canQuery: true,
    canInbound: false,
    canOutbound: false,
    canAdjust: false,
    canPurchase: false,
    canSales: false,
    canApprovePurchase: false,
    canApproveSales: false,
    canFinance: false,
    canStocktake: false,
    canTransfer: false,
    canManageOrg: false,
    canManageItems: false,
  });

  useEffect(() => {
    if (requestedCompanyId && companies.some((row) => row.id === requestedCompanyId)) {
      setSelectedKey(requestedCompanyId);
      return;
    }
    if (selectedKey === UNASSIGNED_KEY) return;
    if (!companies.length) {
      if (!selectedKey) setSelectedKey(UNASSIGNED_KEY);
      return;
    }
    if (!selectedKey || !companies.some((row) => row.id === selectedKey)) {
      setSelectedKey(companies[0].id);
    }
  }, [companies, selectedKey, requestedCompanyId]);

  const selectedCompany = useMemo(
    () => companies.find((row) => row.id === selectedCompanyId) ?? null,
    [companies, selectedCompanyId],
  );

  const membersQuery = useQuery({
    queryKey: queryKeys.platformCompanyMembers(selectedCompanyId),
    queryFn: () => listPlatformCompanyMembers(selectedCompanyId),
    enabled: Boolean(selectedCompanyId) && !showUnassigned,
  });
  useLoadError(membersQuery.error, membersQuery.errorUpdatedAt, t("common.loadFailed"));
  const members = membersQuery.data ?? [];

  const unassignedQuery = useQuery({
    queryKey: queryKeys.platformUnassignedUsers,
    queryFn: listUnassignedPlatformUsers,
  });
  useLoadError(unassignedQuery.error, unassignedQuery.errorUpdatedAt, t("common.loadFailed"));
  const unassignedUsers = unassignedQuery.data ?? [];

  const departmentsQuery = useQuery({
    queryKey: queryKeys.platformCompanyDepartments(selectedCompanyId),
    queryFn: () => listPlatformCompanyDepartments(selectedCompanyId),
    enabled: Boolean(selectedCompanyId) && editOpen && !showUnassigned,
  });
  const warehousesQuery = useQuery({
    queryKey: queryKeys.platformCompanyWarehouses(selectedCompanyId),
    queryFn: () => listPlatformCompanyWarehouses(selectedCompanyId),
    enabled: Boolean(selectedCompanyId) && editOpen && !showUnassigned,
  });
  const departments = departmentsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];

  const permFields: Array<{ key: MemberPermKey; label: string }> = [
    { key: "canQuery", label: t("admin.users.col.query") },
    { key: "canInbound", label: t("admin.users.col.inbound") },
    { key: "canOutbound", label: t("admin.users.col.outbound") },
    { key: "canAdjust", label: t("admin.org.perm.adjust") },
    { key: "canPurchase", label: t("admin.users.col.purchase") },
    { key: "canSales", label: t("admin.users.col.sales") },
    { key: "canApprovePurchase", label: t("admin.org.perm.approvePurchase") },
    { key: "canApproveSales", label: t("admin.org.perm.approveSales") },
    { key: "canFinance", label: t("admin.users.col.finance") },
    { key: "canStocktake", label: t("admin.org.perm.stocktake") },
    { key: "canTransfer", label: t("admin.org.perm.transfer") },
    { key: "canManageItems", label: t("admin.org.perm.items") },
    { key: "canManageOrg", label: t("admin.org.perm.org") },
  ];

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (showUnassigned) {
        if (!editUnassigned) throw new Error(t("common.saveFailed"));
        await updateUnassignedPlatformUser(editUnassigned.id, {
          displayName,
          phone,
          enabled,
          ...(password.trim() ? { password: password.trim() } : {}),
        });
        return;
      }
      if (!selectedCompanyId || !editMember) throw new Error(t("common.saveFailed"));
      const patch: PlatformMemberPatch = {
        displayName,
        phone,
        enabled,
        departmentId: departmentId || null,
        warehouseIds,
        ...perms,
      };
      if (editMember.kind !== "owner") patch.kind = kind;
      if (password.trim()) patch.password = password.trim();
      await updatePlatformCompanyMember(selectedCompanyId, editMember.id, patch);
    },
    onSuccess: () => {
      if (showUnassigned) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.platformUnassignedUsers });
      } else {
        void queryClient.invalidateQueries({ queryKey: queryKeys.platformCompanyMembers(selectedCompanyId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.platformCompanies });
      }
      setEditOpen(false);
      setEditMember(null);
      setEditUnassigned(null);
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function kindLabel(value: "owner" | "admin" | "member") {
    if (value === "owner") return t("admin.org.kind.owner");
    if (value === "admin") return t("admin.org.kind.admin");
    return t("admin.org.kind.member");
  }

  function openEditMember(row: PlatformCompanyMember) {
    setEditUnassigned(null);
    setEditMember(row);
    setDisplayName(row.user.displayName);
    setPhone(row.user.phone);
    setPassword("");
    setEnabled(row.user.enabled);
    setKind(row.kind === "admin" ? "admin" : "member");
    setDepartmentId(row.departmentId ?? "");
    setWarehouseIds(row.warehouseIds ?? []);
    setPerms({
      canQuery: row.canQuery,
      canInbound: row.canInbound,
      canOutbound: row.canOutbound,
      canAdjust: row.canAdjust,
      canPurchase: row.canPurchase,
      canSales: row.canSales,
      canApprovePurchase: row.canApprovePurchase,
      canApproveSales: row.canApproveSales,
      canFinance: row.canFinance,
      canStocktake: row.canStocktake,
      canTransfer: row.canTransfer,
      canManageOrg: row.canManageOrg,
      canManageItems: row.canManageItems,
    });
    setEditOpen(true);
  }

  function openEditUnassigned(row: UnassignedPlatformUser) {
    setEditMember(null);
    setEditUnassigned(row);
    setDisplayName(row.displayName);
    setPhone(row.phone);
    setPassword("");
    setEnabled(row.enabled);
    setEditOpen(true);
  }

  const loginAsMutation = useMutation({
    mutationFn: (userId: string) => issueAdminSso(userId),
    onSuccess: (result) => {
      window.open(result.adminUrl, "_blank", "noopener,noreferrer");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : t("super.users.oneClickLoginFailed"));
    },
  });

  function loginAs(userId: string, enabled: boolean) {
    if (!enabled || loginAsMutation.isPending) return;
    loginAsMutation.mutate(userId);
  }

  const departmentOptions = [
    { value: "", label: t("admin.org.noDepartment") },
    ...departments.map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` })),
  ];

  function sideItemStyle(active: boolean): React.CSSProperties {
    return {
      display: "block",
      width: "100%",
      textAlign: "left",
      padding: "12px 16px",
      border: "none",
      borderBottom: "1px solid var(--p-color-border-secondary)",
      background: active ? "var(--p-color-bg-surface-selected)" : "transparent",
      cursor: "pointer",
    };
  }

  const rightTitle = showUnassigned
    ? t("super.users.unassignedTitle")
    : selectedCompany
      ? t("super.users.membersOf", { name: selectedCompany.name })
      : t("admin.org.members");

  const rightLoading = showUnassigned ? unassignedQuery.isLoading || unassignedQuery.isFetching : membersQuery.isLoading || membersQuery.isFetching;
  const rightEmpty = showUnassigned ? !unassignedUsers.length : !members.length;

  return (
    <Page fullWidth title={t("super.menu.users")}>
      <InlineGrid columns={{ xs: 1, md: ["oneThird", "twoThirds"] }} gap="400">
        <Card padding="0">
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--p-color-border-secondary)" }}>
            <Text as="h2" variant="headingSm">
              {t("super.users.companies")}
            </Text>
          </div>
          <BlockStack gap="0">
            <UnstyledButton onClick={() => setSelectedKey(UNASSIGNED_KEY)} style={sideItemStyle(showUnassigned)}>
              <BlockStack gap="100">
                <Text as="span" fontWeight="semibold" truncate>
                  {t("super.users.unassigned")}
                </Text>
                <Text as="span" tone="subdued" variant="bodySm">
                  {unassignedQuery.data
                    ? t("super.users.memberCount", { count: String(unassignedQuery.data.length) })
                    : "—"}
                </Text>
              </BlockStack>
            </UnstyledButton>
            {companies.map((row) => {
              const active = row.id === selectedKey;
              return (
                <UnstyledButton key={row.id} onClick={() => setSelectedKey(row.id)} style={sideItemStyle(active)}>
                  <BlockStack gap="100">
                    <Text as="span" fontWeight="semibold" truncate>
                      {row.name}
                    </Text>
                    <Text as="span" tone="subdued" variant="bodySm">
                      {row.code}
                      {typeof row.memberCount === "number"
                        ? ` · ${t("super.users.memberCount", { count: String(row.memberCount) })}`
                        : ""}
                    </Text>
                  </BlockStack>
                </UnstyledButton>
              );
            })}
            {!companies.length && !companiesQuery.isLoading ? (
              <div style={{ padding: 16 }}>
                <Text as="p" tone="subdued">
                  {t("common.noData")}
                </Text>
              </div>
            ) : null}
          </BlockStack>
        </Card>

        <Card padding="0">
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--p-color-border-secondary)" }}>
            <Text as="h2" variant="headingSm">
              {rightTitle}
            </Text>
          </div>
          {!selectedKey || (rightEmpty && !rightLoading) ? (
            <div style={{ padding: 16 }}>
              <Text as="p" tone="subdued">
                {rightLoading
                  ? t("common.loading")
                  : showUnassigned
                    ? t("super.users.unassignedEmpty")
                    : selectedCompanyId
                      ? t("super.users.noMembers")
                      : t("super.users.selectCompany")}
              </Text>
            </div>
          ) : showUnassigned ? (
            <IndexTable
              itemCount={unassignedUsers.length}
              headings={[
                { title: t("common.phone") },
                { title: t("admin.register.displayName") },
                { title: t("admin.users.col.enabled") },
                { title: t("common.actions") },
              ]}
              selectable={false}
              loading={unassignedQuery.isFetching}
            >
              {unassignedUsers.map((row, index) => (
                <IndexTable.Row id={row.id} key={row.id} position={index}>
                  <IndexTable.Cell>{row.phone}</IndexTable.Cell>
                  <IndexTable.Cell>{row.displayName}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span">
                      {row.enabled ? t("admin.users.tab.enabled") : t("admin.users.tab.disabled")}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <InlineStack gap="200" wrap={false}>
                      <Button
                        onClick={() => loginAs(row.id, row.enabled)}
                        disabled={!row.enabled}
                        loading={loginAsMutation.isPending && loginAsMutation.variables === row.id}
                      >
                        {t("super.users.oneClickLogin")}
                      </Button>
                      <Button onClick={() => openEditUnassigned(row)}>{t("common.edit")}</Button>
                    </InlineStack>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          ) : (
            <IndexTable
              itemCount={members.length}
              headings={[
                { title: t("common.phone") },
                { title: t("admin.register.displayName") },
                { title: t("admin.org.kind") },
                { title: t("admin.org.departments") },
                { title: t("admin.users.col.enabled") },
                { title: t("common.actions") },
              ]}
              selectable={false}
              loading={membersQuery.isFetching}
            >
              {members.map((row, index) => (
                <IndexTable.Row id={row.id} key={row.id} position={index}>
                  <IndexTable.Cell>{row.user.phone}</IndexTable.Cell>
                  <IndexTable.Cell>{row.user.displayName}</IndexTable.Cell>
                  <IndexTable.Cell>{kindLabel(row.kind)}</IndexTable.Cell>
                  <IndexTable.Cell>{row.department?.name ?? t("admin.org.noDepartment")}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span">
                      {row.user.enabled ? t("admin.users.tab.enabled") : t("admin.users.tab.disabled")}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <InlineStack gap="200" wrap={false}>
                      <Button
                        onClick={() => loginAs(row.user.id, row.user.enabled)}
                        disabled={!row.user.enabled}
                        loading={loginAsMutation.isPending && loginAsMutation.variables === row.user.id}
                      >
                        {t("super.users.oneClickLogin")}
                      </Button>
                      <Button onClick={() => openEditMember(row)}>{t("common.edit")}</Button>
                    </InlineStack>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
      </InlineGrid>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t("super.users.editMember")}
        primaryAction={{
          content: t("common.save"),
          onAction: () => saveMutation.mutate(),
          loading: saveMutation.isPending,
        }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setEditOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField label={t("admin.register.displayName")} value={displayName} onChange={setDisplayName} autoComplete="name" />
            <TextField label={t("common.phone")} value={phone} onChange={setPhone} autoComplete="tel" />
            <TextField
              label={t("super.users.passwordOptional")}
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
            />
            <Checkbox label={t("admin.users.col.enabled")} checked={enabled} onChange={setEnabled} />
            {!showUnassigned && editMember ? (
              <>
                {editMember.kind === "owner" ? (
                  <Text as="p" tone="subdued">
                    {t("admin.org.kind.owner")}
                  </Text>
                ) : (
                  <Select
                    label={t("admin.org.kind")}
                    options={[
                      { value: "member", label: t("admin.org.kind.member") },
                      { value: "admin", label: t("admin.org.kind.admin") },
                    ]}
                    value={kind}
                    onChange={(value) => setKind(value as "admin" | "member")}
                  />
                )}
                <Select label={t("admin.org.department")} options={departmentOptions} value={departmentId} onChange={setDepartmentId} />
                <Text as="p" variant="bodyMd">
                  {t("admin.org.warehouses")}
                </Text>
                <InlineStack gap="200" wrap>
                  {warehouses.map((wh) => (
                    <Checkbox
                      key={wh.id}
                      label={`${wh.code} ${wh.name}`}
                      checked={warehouseIds.includes(wh.id)}
                      onChange={(checked) =>
                        setWarehouseIds((current) => (checked ? [...current, wh.id] : current.filter((id) => id !== wh.id)))
                      }
                    />
                  ))}
                </InlineStack>
                <Text as="p" variant="bodyMd">
                  {t("admin.org.permissions")}
                </Text>
                <InlineStack gap="200" wrap>
                  {permFields.map((field) => (
                    <Checkbox
                      key={field.key}
                      label={field.label}
                      checked={perms[field.key]}
                      disabled={editMember.kind === "owner"}
                      onChange={(checked) => setPerms((current) => ({ ...current, [field.key]: checked }))}
                    />
                  ))}
                </InlineStack>
              </>
            ) : null}
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
