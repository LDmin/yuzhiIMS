import {
  Card,
  Checkbox,
  EmptySearchResult,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Text,
  TextField,
  useSetIndexFiltersMode,
  type IndexFiltersProps,
  type TabProps,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { queryKeys } from "../services/keys";
import { createUser as createUserRequest, listUsers, updateUser, type StaffMember } from "../services/users";
import { useToast } from "../toast";

type UserSort = "displayName asc" | "displayName desc" | "username asc" | "username desc";

/**
 * 管理查询员，并用开关控制查询、入库、出库和是否启用。
 */
export function UsersPage() {
  const toast = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const usersQuery = useQuery({ queryKey: queryKeys.users, queryFn: listUsers });
  useLoadError(usersQuery.error, usersQuery.errorUpdatedAt, t("common.loadFailed"));
  const rows = usersQuery.data ?? [];
  const loading = usersQuery.isLoading;
  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [sortSelected, setSortSelected] = useState<UserSort[]>(["displayName asc"]);
  const { mode, setMode } = useSetIndexFiltersMode(IndexFiltersMode.Default);
  const [open, setOpen] = useState(false);
  const updateMutation = useMutation({
    mutationFn: (input: { id: string; patch: Partial<StaffMember> }) => updateUser(input.id, input.patch),
    onSuccess: (updated) => {
      queryClient.setQueryData<StaffMember[]>(queryKeys.users, (current) =>
        current?.map((row) => (row.id === updated.id ? updated : row)),
      );
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    },
  });
  const createMutation = useMutation({
    mutationFn: createUserRequest,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.users }),
  });
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [canQuery, setCanQuery] = useState(true);
  const [canInbound, setCanInbound] = useState(false);
  const [canOutbound, setCanOutbound] = useState(false);
  const [canPurchase, setCanPurchase] = useState(false);
  const [canSales, setCanSales] = useState(false);
  const [canFinance, setCanFinance] = useState(false);
  const [canApprove, setCanApprove] = useState(false);

  /**
   * 保存一个权限或启用开关。
   * @param id 查询员主键
   * @param patch 要改的开关
   */
  async function toggle(id: string, patch: Partial<StaffMember>) {
    try {
      await updateMutation.mutateAsync({ id, patch });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.saveFailed"));
    }
  }

  const tabs: TabProps[] = useMemo(
    () => [
      { id: "all", content: t("admin.list.tab.all"), badge: String(rows.length) },
      {
        id: "enabled",
        content: t("admin.users.tab.enabled"),
        badge: String(rows.filter((row) => row.enabled).length),
      },
      {
        id: "disabled",
        content: t("admin.users.tab.disabled"),
        badge: String(rows.filter((row) => !row.enabled).length),
      },
    ],
    [rows, t],
  );

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    let next = rows;
    if (selectedTab === 1) next = next.filter((row) => row.enabled);
    if (selectedTab === 2) next = next.filter((row) => !row.enabled);
    if (keyword) {
      next = next.filter((row) => `${row.displayName} ${row.username}`.toLowerCase().includes(keyword));
    }
    const [sort] = sortSelected;
    const [field, direction] = (sort ?? "displayName asc").split(" ") as ["displayName" | "username", "asc" | "desc"];
    const factor = direction === "desc" ? -1 : 1;
    return [...next].sort(
      (left, right) => left[field].localeCompare(right[field], undefined, { sensitivity: "base" }) * factor,
    );
  }, [rows, query, selectedTab, sortSelected]);

  const sortOptions: IndexFiltersProps["sortOptions"] = useMemo(
    () => [
      { label: t("admin.users.col.displayName"), value: "displayName asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.users.col.displayName"), value: "displayName desc", directionLabel: t("admin.items.sort.desc") },
      { label: t("admin.users.col.username"), value: "username asc", directionLabel: t("admin.items.sort.asc") },
      { label: t("admin.users.col.username"), value: "username desc", directionLabel: t("admin.items.sort.desc") },
    ],
    [t],
  );

  function resetForm() {
    setDisplayName("");
    setUsername("");
    setPassword("");
    setCanQuery(true);
    setCanInbound(false);
    setCanOutbound(false);
    setCanPurchase(false);
    setCanSales(false);
    setCanFinance(false);
    setCanApprove(false);
  }

  async function createUser() {
    if (!displayName.trim()) {
      toast.error(t("admin.users.validation.displayName"));
      return;
    }
    if (!username.trim()) {
      toast.error(t("admin.users.validation.username"));
      return;
    }
    if (password.length < 6) {
      toast.error(t("admin.users.validation.password"));
      return;
    }
    try {
      await createMutation.mutateAsync({
        username: username.trim(),
        password,
        displayName: displayName.trim(),
        canQuery,
        canInbound,
        canOutbound,
        canPurchase,
        canSales,
        canFinance,
        canApprove,
      });
      setOpen(false);
      resetForm();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.users.addFailed"));
    }
  }

  const rowMarkup = filteredRows.map((row, index) => (
    <IndexTable.Row id={row.id} key={row.id} position={index}>
      <IndexTable.Cell>
        <Text as="span" variant="bodyMd" fontWeight="semibold">
          {row.displayName}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" variant="bodyMd" tone="subdued">
          {row.username}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.query")}
          labelHidden
          checked={row.canQuery}
          onChange={(checked) => void toggle(row.id, { canQuery: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.inbound")}
          labelHidden
          checked={row.canInbound}
          onChange={(checked) => void toggle(row.id, { canInbound: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.outbound")}
          labelHidden
          checked={row.canOutbound}
          onChange={(checked) => void toggle(row.id, { canOutbound: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.purchase")}
          labelHidden
          checked={row.canPurchase}
          onChange={(checked) => void toggle(row.id, { canPurchase: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.sales")}
          labelHidden
          checked={row.canSales}
          onChange={(checked) => void toggle(row.id, { canSales: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.finance")}
          labelHidden
          checked={row.canFinance}
          onChange={(checked) => void toggle(row.id, { canFinance: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.approve")}
          labelHidden
          checked={row.canApprove}
          onChange={(checked) => void toggle(row.id, { canApprove: checked })}
        />
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Checkbox
          label={t("admin.users.col.enabled")}
          labelHidden
          checked={row.enabled}
          onChange={(checked) => void toggle(row.id, { enabled: checked })}
        />
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page
      fullWidth
      title={t("admin.menu.users")}
      primaryAction={{ content: t("admin.users.add"), onAction: () => setOpen(true) }}
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder={t("admin.users.searchPlaceholder")}
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          cancelAction={{
            onAction: () => {
              setQuery("");
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
          tabs={tabs}
          selected={selectedTab}
          onSelect={setSelectedTab}
          canCreateNewView={false}
          filters={[]}
          onClearAll={() => setQuery("")}
          mode={mode}
          setMode={setMode}
          sortOptions={sortOptions}
          sortSelected={sortSelected}
          onSort={(value) => setSortSelected(value as UserSort[])}
          loading={loading}
        />
        <IndexTable
          resourceName={{
            singular: t("admin.users.resource.singular"),
            plural: t("admin.users.resource.plural"),
          }}
          itemCount={filteredRows.length}
          selectable={false}
          headings={[
            { title: t("admin.users.col.displayName") },
            { title: t("admin.users.col.username") },
            { title: t("admin.users.col.query") },
            { title: t("admin.users.col.inbound") },
            { title: t("admin.users.col.outbound") },
            { title: t("admin.users.col.purchase") },
            { title: t("admin.users.col.sales") },
            { title: t("admin.users.col.finance") },
            { title: t("admin.users.col.approve") },
            { title: t("admin.users.col.enabled") },
          ]}
          loading={loading}
          emptyState={
            <EmptySearchResult title={t("admin.list.empty.title")} description={t("admin.list.empty.body")} withIllustration />
          }
        >
          {rowMarkup}
        </IndexTable>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.users.add")}
        primaryAction={{ content: t("common.save"), onAction: () => void createUser(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField
              label={t("admin.users.col.displayName")}
              value={displayName}
              onChange={setDisplayName}
              autoComplete="off"
            />
            <TextField
              label={t("admin.users.col.username")}
              value={username}
              onChange={setUsername}
              autoComplete="off"
            />
            <TextField
              label={t("common.password")}
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
            />
            <InlineStack gap="400">
              <Checkbox label={t("admin.users.col.query")} checked={canQuery} onChange={setCanQuery} />
              <Checkbox label={t("admin.users.col.inbound")} checked={canInbound} onChange={setCanInbound} />
              <Checkbox label={t("admin.users.col.outbound")} checked={canOutbound} onChange={setCanOutbound} />
              <Checkbox label={t("admin.users.col.purchase")} checked={canPurchase} onChange={setCanPurchase} />
              <Checkbox label={t("admin.users.col.sales")} checked={canSales} onChange={setCanSales} />
              <Checkbox label={t("admin.users.col.finance")} checked={canFinance} onChange={setCanFinance} />
              <Checkbox label={t("admin.users.col.approve")} checked={canApprove} onChange={setCanApprove} />
            </InlineStack>
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
