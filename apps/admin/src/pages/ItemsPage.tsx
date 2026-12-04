import { isAdminRole } from "@yuzhi/shared";
import {
  ActionList,
  Badge,
  BlockStack,
  Box,
  Card,
  ChoiceList,
  EmptySearchResult,
  FormLayout,
  Icon,
  IndexTable,
  InlineStack,
  Modal,
  Page,
  Popover,
  Select,
  Spinner,
  Text,
  TextField,
  Thumbnail,
  useIndexResourceState,
} from "@shopify/polaris";
import { CheckIcon, ChevronDownIcon, ImageIcon, SearchIcon, XIcon } from "@shopify/polaris-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { keepPreviousData, useLoadError } from "../query";
import { listGroups } from "../services/groups";
import { createItem, listItems, type ItemListRow } from "../services/items";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type ProductView = "all" | "active" | "discontinued";
type CategoryOperator = "is" | "isNot";

const UNCATEGORIZED = "none";

/**
 * Shopify 产品列表：视图菜单、搜索筛选和上架状态。
 */
export function ItemsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const admin = isAdminRole(currentUser()?.role ?? "viewer");

  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [view, setView] = useState<ProductView>("all");
  const [viewOpen, setViewOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [categoryOperator, setCategoryOperator] = useState<CategoryOperator>("is");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [menu, setMenu] = useState<"closed" | "suggest" | "category">("closed");
  const searchRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [abcClass, setAbcClass] = useState("B");
  const [unitCost, setUnitCost] = useState("10");
  const [categoryGroupId, setCategoryGroupId] = useState("");
  useEffect(() => {
    const handle = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [query]);

  const itemsQuery = useQuery({
    queryKey: queryKeys.items.list(debounced),
    queryFn: () => listItems(debounced),
    placeholderData: keepPreviousData,
  });
  const groupsQuery = useQuery({
    queryKey: queryKeys.groups("seasonal"),
    queryFn: () => listGroups("seasonal"),
  });
  useLoadError(itemsQuery.error, itemsQuery.errorUpdatedAt, t("common.loadFailed"));
  const rows = itemsQuery.data ?? [];
  const categories = groupsQuery.data ?? [];
  const loading = itemsQuery.isLoading;

  const createMutation = useMutation({
    mutationFn: createItem,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.items.all }),
  });

  const viewLabel =
    view === "active" ? t("admin.items.status.listed") : view === "discontinued" ? t("admin.items.status.unlisted") : t("admin.items.tab.all");

  const categoryChoices = useMemo(() => {
    const keyword = categoryQuery.trim().toLowerCase();
    const choices = [
      { label: t("admin.items.categoryNone"), value: UNCATEGORIZED },
      ...categories.map((row) => ({ label: row.name, value: row.id })),
    ];
    if (!keyword) return choices;
    return choices.filter((choice) => choice.label.toLowerCase().includes(keyword) || categoryFilter.includes(choice.value));
  }, [categories, categoryFilter, categoryQuery, t]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (view === "active" && row.status !== "active") return false;
      if (view === "discontinued" && row.status !== "discontinued") return false;
      if (!categoryFilter.length) return true;
      const value = row.category?.id ?? UNCATEGORIZED;
      const matched = categoryFilter.includes(value);
      return categoryOperator === "is" ? matched : !matched;
    });
  }, [rows, view, categoryFilter, categoryOperator]);

  const { selectedResources, allResourcesSelected, handleSelectionChange, clearSelection } =
    useIndexResourceState(filteredRows as unknown as Array<{ [key: string]: unknown }>, {
      resourceIDResolver: (resource) => String(resource.id),
    });

  function selectView(next: ProductView) {
    setView(next);
    setViewOpen(false);
    clearSelection();
  }

  const categoryLabels = categoryFilter.map((id) =>
    id === UNCATEGORIZED ? t("admin.items.categoryNone") : (categories.find((row) => row.id === id)?.name ?? id),
  );
  const tokenPrefix = t(categoryOperator === "is" ? "admin.items.filter.categoryIs" : "admin.items.filter.categoryIsNot", {
    value: "",
  }).trim();

  function onQueryChange(value: string) {
    setQuery(value);
    if (categoryFilter.length || menu === "category") return;
    const label = t("admin.items.category").toLowerCase();
    const keyword = value.trim().toLowerCase();
    setMenu(!keyword || label.includes(keyword) ? "suggest" : "closed");
  }

  function clearSearch() {
    setQuery("");
    setDebounced("");
    setCategoryFilter([]);
    setCategoryOperator("is");
    setCategoryQuery("");
    setMenu("closed");
    clearSelection();
  }

  const resourceName = {
    singular: t("admin.items.resource.singular"),
    plural: t("admin.items.resource.plural"),
  };

  const emptyState = (
    <EmptySearchResult title={t("admin.items.empty.title")} description={t("admin.items.empty.body")} withIllustration />
  );

  async function submitItem() {
    try {
      const created = await createMutation.mutateAsync({
        sku,
        name,
        abcClass,
        unitCost: Number(unitCost),
        ...(categoryGroupId ? { categoryGroupId } : {}),
      });
      toast.success(t("admin.items.createSuccess"));
      setOpen(false);
      setSku("");
      setName("");
      setAbcClass("B");
      setUnitCost("10");
      setCategoryGroupId("");
      navigate(`/items/${created.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("admin.items.createFailed"));
    }
  }

  const rowMarkup = filteredRows.map((row, index) => (
    <IndexTable.Row
      id={row.id}
      key={row.id}
      position={index}
      selected={selectedResources.includes(row.id)}
      onClick={() => navigate(`/items/${row.id}`)}
    >
      <IndexTable.Cell>
        <ProductCell row={row} />
      </IndexTable.Cell>
      <IndexTable.Cell>
        {row.status === "active" ? (
          <Badge tone="success">{t("admin.items.status.listed")}</Badge>
        ) : (
          <Badge>{t("admin.items.status.unlisted")}</Badge>
        )}
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span" tone={row.onHand <= 0 ? "critical" : undefined}>
          {t("admin.items.inventoryCount", { count: qty(row.onHand, 0), uom: row.uom || "件" })}
        </Text>
      </IndexTable.Cell>
      <IndexTable.Cell>
        <Text as="span">{row.category?.name ?? t("admin.items.categoryNone")}</Text>
      </IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page
      fullWidth
      title={t("admin.menu.items")}
      primaryAction={
        admin
          ? {
              content: t("admin.items.create"),
              onAction: () => {
                void groupsQuery.refetch();
                setOpen(true);
              },
            }
          : undefined
      }
    >
      <div className="product-search">
        <div className="product-search__bar">
          <Popover
            active={viewOpen}
            preferredAlignment="left"
            activator={
              <button
                type="button"
                className="product-search__view"
                aria-expanded={viewOpen}
                onClick={() => setViewOpen((current) => !current)}
              >
                <span>{viewLabel}</span>
                <Icon source={ChevronDownIcon} tone="subdued" />
              </button>
            }
            onClose={() => setViewOpen(false)}
          >
            <ActionList
              actionRole="menuitem"
              items={[
                viewItem("all", t("admin.items.tab.all"), view, selectView),
                viewItem("active", t("admin.items.status.listed"), view, selectView),
                viewItem("discontinued", t("admin.items.status.unlisted"), view, selectView),
              ]}
            />
          </Popover>
          <Popover
            active={menu !== "closed"}
            preferredAlignment="left"
            autofocusTarget={menu === "category" ? "first-node" : "none"}
            preventFocusOnClose
            activator={
              <div
                className="product-search__field"
                onClick={() => {
                  if (!categoryFilter.length) setMenu("suggest");
                }}
              >
                <Icon source={SearchIcon} tone="subdued" />
                {categoryLabels.length > 0 ? (
                  <button
                    type="button"
                    className="product-search__token"
                    onClick={(event) => {
                      event.stopPropagation();
                      setMenu("category");
                    }}
                  >
                    <span>{tokenPrefix}</span>
                    <span className="product-search__token-value">{categoryLabels.join(", ")}</span>
                  </button>
                ) : null}
                <input
                  ref={searchRef}
                  className="product-search__input"
                  value={query}
                  placeholder={categoryLabels.length ? "" : t("admin.items.searchPlaceholder")}
                  aria-label={t("admin.items.searchPlaceholder")}
                  onChange={(event) => onQueryChange(event.target.value)}
                />
                {itemsQuery.isFetching ? <Spinner size="small" /> : null}
                {query || categoryLabels.length ? (
                  <button
                    type="button"
                    className="product-search__clear"
                    aria-label={t("admin.items.filter.clear")}
                    onClick={(event) => {
                      event.stopPropagation();
                      clearSearch();
                    }}
                  >
                    <Icon source={XIcon} />
                  </button>
                ) : null}
              </div>
            }
            onClose={() => setMenu("closed")}
          >
            {menu === "category" ? (
              <Box padding="300" minWidth="240px">
                <BlockStack gap="300">
                  <TextField
                    label={t("admin.items.filter.search")}
                    labelHidden
                    value={categoryQuery}
                    onChange={setCategoryQuery}
                    autoComplete="off"
                    placeholder={t("admin.items.filter.search")}
                    prefix={<Icon source={SearchIcon} />}
                  />
                  {categoryChoices.length ? (
                    <ChoiceList
                      title={t("admin.items.category")}
                      titleHidden
                      choices={categoryChoices}
                      selected={categoryFilter}
                      onChange={setCategoryFilter}
                      allowMultiple
                    />
                  ) : (
                    <Text as="p" tone="subdued">
                      {t("admin.items.empty.title")}
                    </Text>
                  )}
                  <ChoiceList
                    title={t("admin.items.filter.is")}
                    titleHidden
                    choices={[
                      { label: t("admin.items.filter.is"), value: "is" },
                      { label: t("admin.items.filter.isNot"), value: "isNot" },
                    ]}
                    selected={[categoryOperator]}
                    onChange={([value]) => setCategoryOperator(value === "isNot" ? "isNot" : "is")}
                  />
                </BlockStack>
              </Box>
            ) : (
              <ActionList
                actionRole="menuitem"
                items={[
                  {
                    content: t("admin.items.category"),
                    onAction: () => setMenu("category"),
                  },
                ]}
              />
            )}
          </Popover>
        </div>
      </div>
      <Card padding="0">
        <IndexTable
          resourceName={resourceName}
          itemCount={filteredRows.length}
          selectedItemsCount={allResourcesSelected ? "All" : selectedResources.length}
          onSelectionChange={handleSelectionChange}
          headings={[
            { title: t("admin.items.col.product") },
            { title: t("common.col.status") },
            { title: t("admin.items.col.inventory") },
            { title: t("admin.items.category") },
          ]}
          loading={loading}
          emptyState={emptyState}
          promotedBulkActions={
            selectedResources.length
              ? [
                  {
                    content: t("admin.items.bulk.open"),
                    onAction: () => {
                      const first = selectedResources[0];
                      if (first) navigate(`/items/${first}`);
                    },
                  },
                ]
              : undefined
          }
        >
          {rowMarkup}
        </IndexTable>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.items.createTitle")}
        primaryAction={{ content: t("common.save"), onAction: () => void submitItem(), loading: createMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField label={t("common.col.sku")} value={sku} onChange={setSku} autoComplete="off" />
            <TextField label={t("common.col.name")} value={name} onChange={setName} autoComplete="off" />
            <Select
              label={t("admin.items.category")}
              options={[
                { label: t("admin.items.categoryNone"), value: "" },
                ...categories.map((row) => ({ label: `${row.name} (${row.code})`, value: row.id })),
              ]}
              value={categoryGroupId}
              onChange={setCategoryGroupId}
            />
            <Select
              label={t("common.col.abc")}
              options={["A", "B", "C"].map((value) => ({ value, label: value }))}
              value={abcClass}
              onChange={setAbcClass}
            />
            <TextField
              label={t("admin.items.unitCost")}
              type="number"
              value={unitCost}
              onChange={setUnitCost}
              autoComplete="off"
            />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
  );
}

function viewItem(id: ProductView, label: string, current: ProductView, onSelect: (id: ProductView) => void) {
  const selected = current === id;
  return {
    content: label,
    active: selected,
    prefix: selected ? <Icon source={CheckIcon} /> : <span style={{ display: "inline-block", width: 20 }} />,
    onAction: () => onSelect(id),
  };
}

function ProductCell(props: { row: ItemListRow }) {
  const thumb = props.row.images[0]?.url;
  return (
    <InlineStack gap="300" blockAlign="center" wrap={false}>
      <Thumbnail source={thumb || ImageIcon} alt={props.row.name} size="small" />
      <Text as="span" variant="bodyMd" fontWeight="semibold">
        {props.row.name}
      </Text>
    </InlineStack>
  );
}
