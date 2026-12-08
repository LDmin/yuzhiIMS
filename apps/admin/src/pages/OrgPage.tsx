import {
  Banner,
  BlockStack,
  Button,
  Card,
  Checkbox,
  FormLayout,
  InlineStack,
  Modal,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  createDepartment,
  createMember,
  deleteDepartment,
  listDepartments,
  listMembers,
  updateMember,
  type MemberPerms,
} from "../services/company";
import { queryKeys } from "../services/keys";
import { listWarehouses } from "../services/erp";
import { useToast } from "../toast";

const EMPTY_PERMS: MemberPerms = {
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
};

/**
 * 公司组织：部门与人员细粒度权限、仓库范围。
 */
export function OrgPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const departmentsQuery = useQuery({ queryKey: queryKeys.departments, queryFn: listDepartments });
  const membersQuery = useQuery({ queryKey: queryKeys.members, queryFn: listMembers });
  const warehousesQuery = useQuery({ queryKey: queryKeys.warehouses, queryFn: listWarehouses });
  useLoadError(departmentsQuery.error, departmentsQuery.errorUpdatedAt, t("common.loadFailed"));
  useLoadError(membersQuery.error, membersQuery.errorUpdatedAt, t("common.loadFailed"));

  const departments = departmentsQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];

  const [deptCode, setDeptCode] = useState("");
  const [deptName, setDeptName] = useState("");
  const [memberOpen, setMemberOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [kind, setKind] = useState<"admin" | "member">("member");
  const [departmentId, setDepartmentId] = useState("");
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [perms, setPerms] = useState<MemberPerms>(EMPTY_PERMS);

  const createDeptMutation = useMutation({
    mutationFn: () => createDepartment({ code: deptCode, name: deptName }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
      setDeptCode("");
      setDeptName("");
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteDeptMutation = useMutation({
    mutationFn: (id: string) => deleteDepartment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveMemberMutation = useMutation({
    mutationFn: async () => {
      if (editId) {
        return updateMember(editId, {
          ...perms,
          kind,
          departmentId: departmentId || "",
          warehouseIds,
        });
      }
      return createMember({
        username,
        password,
        displayName,
        kind,
        departmentId: departmentId || undefined,
        warehouseIds,
        ...perms,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.members });
      setMemberOpen(false);
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const departmentOptions = useMemo(
    () => [{ value: "", label: t("admin.org.noDepartment") }, ...departments.map((row) => ({ value: row.id, label: `${row.code} ${row.name}` }))],
    [departments, t],
  );

  const permFields: Array<{ key: keyof MemberPerms; label: string }> = [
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
    { key: "canManageOrg", label: t("admin.org.perm.org") },
  ];

  function openCreate() {
    setEditId(null);
    setUsername("");
    setPassword("");
    setDisplayName("");
    setKind("member");
    setDepartmentId("");
    setWarehouseIds([]);
    setPerms(EMPTY_PERMS);
    setMemberOpen(true);
  }

  function openEdit(id: string) {
    const row = members.find((item) => item.id === id);
    if (!row) return;
    setEditId(id);
    setUsername(row.user.username);
    setPassword("");
    setDisplayName(row.user.displayName);
    setKind(row.kind === "admin" ? "admin" : "member");
    setDepartmentId(row.departmentId ?? "");
    setWarehouseIds(row.warehouseIds);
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
    });
    setMemberOpen(true);
  }

  return (
    <Page
      fullWidth
      title={t("admin.org.title")}
      primaryAction={{ content: t("admin.org.addMember"), onAction: openCreate }}
    >
      <BlockStack gap="400">
        <Banner tone="info">{t("admin.org.hint")}</Banner>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              {t("admin.org.departments")}
            </Text>
            <InlineStack gap="200" wrap>
              <div style={{ minWidth: 140 }}>
                <TextField label={t("admin.org.deptCode")} labelHidden value={deptCode} onChange={setDeptCode} autoComplete="off" placeholder={t("admin.org.deptCode")} />
              </div>
              <div style={{ minWidth: 180 }}>
                <TextField label={t("admin.org.deptName")} labelHidden value={deptName} onChange={setDeptName} autoComplete="off" placeholder={t("admin.org.deptName")} />
              </div>
              <Button onClick={() => createDeptMutation.mutate()} loading={createDeptMutation.isPending}>
                {t("admin.org.addDepartment")}
              </Button>
            </InlineStack>
            {departments.map((row) => (
              <InlineStack key={row.id} align="space-between" blockAlign="center">
                <Text as="span">
                  {row.code} · {row.name}
                </Text>
                <Button tone="critical" variant="plain" onClick={() => deleteDeptMutation.mutate(row.id)}>
                  {t("common.delete")}
                </Button>
              </InlineStack>
            ))}
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              {t("admin.org.members")}
            </Text>
            {members.map((row) => (
              <InlineStack key={row.id} align="space-between" blockAlign="center" wrap>
                <BlockStack gap="100">
                  <Text as="span" fontWeight="semibold">
                    {row.user.displayName}（{row.user.username}）· {row.kind}
                    {row.user.enabled ? "" : ` · ${t("admin.users.tab.disabled")}`}
                  </Text>
                  <Text as="span" tone="subdued">
                    {row.department?.name ?? t("admin.org.noDepartment")}
                    {" · "}
                    {row.warehouseIds.length ? t("admin.org.warehousesLimited", { count: String(row.warehouseIds.length) }) : t("admin.org.warehousesAll")}
                  </Text>
                </BlockStack>
                <InlineStack gap="200">
                  {row.kind !== "owner" ? (
                    <Button
                      onClick={() =>
                        void updateMember(row.id, { enabled: !row.user.enabled }).then(() => {
                          void queryClient.invalidateQueries({ queryKey: queryKeys.members });
                        })
                      }
                    >
                      {row.user.enabled ? t("admin.users.tab.disabled") : t("admin.users.tab.enabled")}
                    </Button>
                  ) : null}
                  <Button onClick={() => openEdit(row.id)}>{t("common.edit")}</Button>
                </InlineStack>
              </InlineStack>
            ))}
          </BlockStack>
        </Card>
      </BlockStack>

      <Modal
        open={memberOpen}
        onClose={() => setMemberOpen(false)}
        title={editId ? t("admin.org.editMember") : t("admin.org.addMember")}
        primaryAction={{ content: t("common.save"), onAction: () => saveMemberMutation.mutate(), loading: saveMemberMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setMemberOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            {!editId ? (
              <>
                <TextField label={t("admin.register.displayName")} value={displayName} onChange={setDisplayName} autoComplete="name" />
                <TextField label={t("common.username")} value={username} onChange={setUsername} autoComplete="off" />
                <TextField label={t("common.password")} type="password" value={password} onChange={setPassword} autoComplete="new-password" />
              </>
            ) : (
              <Text as="p">
                {displayName}（{username}）
              </Text>
            )}
            {editId && members.find((row) => row.id === editId)?.kind === "owner" ? null : (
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
            <Text as="p" tone="subdued">
              {t("admin.org.warehousesHint")}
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
                  onChange={(checked) => setPerms((current) => ({ ...current, [field.key]: checked }))}
                />
              ))}
            </InlineStack>
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
