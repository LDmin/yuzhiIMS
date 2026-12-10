import {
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
  createMember,
  listDepartments,
  listMembers,
  updateMember,
  type DepartmentRow,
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
  canManageItems: false,
};

type DeptNode = DepartmentRow & { children: DeptNode[] };

function buildTree(rows: DepartmentRow[]): DeptNode[] {
  const map = new Map<string, DeptNode>();
  for (const row of rows) map.set(row.id, { ...row, children: [] });
  const roots: DeptNode[] = [];
  for (const node of map.values()) {
    if (node.parentId && map.has(node.parentId)) map.get(node.parentId)!.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (list: DeptNode[]) => {
    list.sort((a, b) => a.code.localeCompare(b.code, "zh"));
    for (const child of list) sortNodes(child.children);
  };
  sortNodes(roots);
  return roots;
}

function collectSubtreeIds(node: DeptNode, out: Set<string>) {
  out.add(node.id);
  for (const child of node.children) collectSubtreeIds(child, out);
}

/**
 * 人员管理：左侧按部门树筛选，右侧维护成员与权限。
 */
export function OrgMembersPage() {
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
  const tree = useMemo(() => buildTree(departments), [departments]);

  const [filter, setFilter] = useState<"all" | "unassigned" | string>("all");
  const [memberOpen, setMemberOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [kind, setKind] = useState<"admin" | "member">("member");
  const [departmentId, setDepartmentId] = useState("");
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [perms, setPerms] = useState<MemberPerms>(EMPTY_PERMS);

  const filteredMembers = useMemo(() => {
    if (filter === "all") return members;
    if (filter === "unassigned") return members.filter((row) => !row.departmentId);
    const node = treeFind(tree, filter);
    if (!node) return members.filter((row) => row.departmentId === filter);
    const ids = new Set<string>();
    collectSubtreeIds(node, ids);
    return members.filter((row) => row.departmentId && ids.has(row.departmentId));
  }, [members, filter, tree]);

  const saveMemberMutation = useMutation({
    mutationFn: async () => {
      if (editId) {
        const editing = members.find((row) => row.id === editId);
        return updateMember(editId, {
          ...perms,
          ...(editing?.kind === "owner" ? {} : { kind }),
          departmentId: departmentId || "",
          warehouseIds,
        });
      }
      return createMember({
        phone,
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

  const departmentOptions = useMemo(() => {
    const options = [{ value: "", label: t("admin.org.noDepartment") }];
    const walk = (nodes: DeptNode[], depth: number) => {
      for (const node of nodes) {
        options.push({ value: node.id, label: `${"— ".repeat(depth)}${node.code} ${node.name}` });
        walk(node.children, depth + 1);
      }
    };
    walk(tree, 0);
    return options;
  }, [tree, t]);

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
    { key: "canManageItems", label: t("admin.org.perm.items") },
    { key: "canManageOrg", label: t("admin.org.perm.org") },
  ];

  function openCreate() {
    setEditId(null);
    setPhone("");
    setPassword("");
    setDisplayName("");
    setKind("member");
    setDepartmentId(filter !== "all" && filter !== "unassigned" ? filter : "");
    setWarehouseIds([]);
    setPerms(EMPTY_PERMS);
    setMemberOpen(true);
  }

  function openEdit(id: string) {
    const row = members.find((item) => item.id === id);
    if (!row) return;
    setEditId(id);
    setPhone(row.user.phone);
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
      canManageItems: row.canManageItems,
    });
    setMemberOpen(true);
  }

  function renderFilterNodes(nodes: DeptNode[], depth: number) {
    return nodes.map((node) => (
      <BlockStack key={node.id} gap="100">
        <button
          type="button"
          onClick={() => setFilter(node.id)}
          style={{
            textAlign: "left",
            padding: "6px 8px 6px " + (8 + depth * 16) + "px",
            border: "none",
            borderRadius: 6,
            background: filter === node.id ? "var(--p-color-bg-surface-selected)" : "transparent",
            cursor: "pointer",
            width: "100%",
          }}
        >
          <Text as="span" fontWeight={filter === node.id ? "semibold" : "regular"}>
            {node.code} · {node.name}
          </Text>
        </button>
        {node.children.length ? renderFilterNodes(node.children, depth + 1) : null}
      </BlockStack>
    ));
  }

  return (
    <Page
      fullWidth
      title={t("admin.org.membersTitle")}
      primaryAction={{ content: t("admin.org.addMember"), onAction: openCreate }}
    >
      <div className="org-members-layout">
        <Card>
          <BlockStack gap="200">
            <Text as="h2" variant="headingSm">
              {t("admin.org.departments")}
            </Text>
            <FilterButton active={filter === "all"} onClick={() => setFilter("all")} label={t("admin.org.filterAll")} />
            <FilterButton
              active={filter === "unassigned"}
              onClick={() => setFilter("unassigned")}
              label={t("admin.org.filterUnassigned")}
            />
            {renderFilterNodes(tree, 0)}
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            {filteredMembers.map((row) => (
              <InlineStack key={row.id} align="space-between" blockAlign="center" wrap>
                <BlockStack gap="100">
                  <Text as="span" fontWeight="semibold">
                    {row.user.displayName}（{row.user.phone}）· {row.kind}
                    {row.user.enabled ? "" : ` · ${t("admin.users.tab.disabled")}`}
                  </Text>
                  <Text as="span" tone="subdued">
                    {row.department?.name ?? t("admin.org.noDepartment")}
                    {" · "}
                    {row.warehouseIds.length
                      ? t("admin.org.warehousesLimited", { count: String(row.warehouseIds.length) })
                      : t("admin.org.warehousesNone")}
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
            {!filteredMembers.length ? (
              <Text as="p" tone="subdued">
                {t("common.noData")}
              </Text>
            ) : null}
          </BlockStack>
        </Card>
      </div>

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
                <TextField label={t("common.phone")} value={phone} onChange={setPhone} autoComplete="off" />
                <TextField label={t("common.password")} type="password" value={password} onChange={setPassword} autoComplete="new-password" />
              </>
            ) : (
              <Text as="p">
                {displayName}（{phone}）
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

function FilterButton(props: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      style={{
        textAlign: "left",
        padding: "6px 8px",
        border: "none",
        borderRadius: 6,
        background: props.active ? "var(--p-color-bg-surface-selected)" : "transparent",
        cursor: "pointer",
        width: "100%",
      }}
    >
      <Text as="span" fontWeight={props.active ? "semibold" : "regular"}>
        {props.label}
      </Text>
    </button>
  );
}

function treeFind(nodes: DeptNode[], id: string): DeptNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = treeFind(node.children, id);
    if (found) return found;
  }
  return null;
}
