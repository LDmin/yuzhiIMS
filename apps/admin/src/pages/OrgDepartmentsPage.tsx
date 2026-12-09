import { BlockStack, Button, Card, FormLayout, InlineStack, Modal, Page, Select, Text, TextField } from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { createDepartment, deleteDepartment, listDepartments, updateDepartment, type DepartmentRow } from "../services/company";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";

type DeptNode = DepartmentRow & { children: DeptNode[] };

/**
 * 将扁平部门列表组装为树。
 */
function buildTree(rows: DepartmentRow[]): DeptNode[] {
  const map = new Map<string, DeptNode>();
  for (const row of rows) map.set(row.id, { ...row, children: [] });
  const roots: DeptNode[] = [];
  for (const node of map.values()) {
    if (node.parentId && map.has(node.parentId)) {
      map.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortNodes = (list: DeptNode[]) => {
    list.sort((a, b) => a.code.localeCompare(b.code, "zh"));
    for (const child of list) sortNodes(child.children);
  };
  sortNodes(roots);
  return roots;
}

/**
 * 收集某节点及其全部子孙 id，用于上级选择排除。
 */
function collectDescendantIds(node: DeptNode, out: Set<string>) {
  out.add(node.id);
  for (const child of node.children) collectDescendantIds(child, out);
}

/**
 * 部门树编辑：增删改、挂接上级。
 */
export function OrgDepartmentsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const departmentsQuery = useQuery({ queryKey: queryKeys.departments, queryFn: listDepartments });
  useLoadError(departmentsQuery.error, departmentsQuery.errorUpdatedAt, t("common.loadFailed"));

  const departments = departmentsQuery.data ?? [];
  const tree = useMemo(() => buildTree(departments), [departments]);

  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editId) {
        return updateDepartment(editId, { name, parentId: parentId || null });
      }
      return createDepartment({ code, name, parentId: parentId || null });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
      setOpen(false);
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteDepartment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.departments });
      toast.success(t("common.saved"));
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const parentOptions = useMemo(() => {
    const blocked = new Set<string>();
    if (editId) {
      const editing = treeFind(tree, editId);
      if (editing) collectDescendantIds(editing, blocked);
    }
    const options = [{ value: "", label: t("admin.org.rootDepartment") }];
    const walk = (nodes: DeptNode[], depth: number) => {
      for (const node of nodes) {
        if (!blocked.has(node.id)) {
          options.push({
            value: node.id,
            label: `${"— ".repeat(depth)}${node.code} · ${node.name}`,
          });
        }
        walk(node.children, depth + 1);
      }
    };
    walk(tree, 0);
    return options;
  }, [tree, editId, t]);

  function openCreate(parent?: string) {
    setEditId(null);
    setCode("");
    setName("");
    setParentId(parent ?? "");
    setOpen(true);
  }

  function openEdit(row: DepartmentRow) {
    setEditId(row.id);
    setCode(row.code);
    setName(row.name);
    setParentId(row.parentId ?? "");
    setOpen(true);
  }

  function renderNodes(nodes: DeptNode[], depth: number) {
    return nodes.map((node) => (
      <BlockStack key={node.id} gap="200">
        <InlineStack align="space-between" blockAlign="center" wrap>
          <div style={{ paddingLeft: depth * 20 }}>
            <Text as="span" fontWeight="semibold">
              {node.code} · {node.name}
            </Text>
          </div>
          <InlineStack gap="200">
            <Button variant="plain" onClick={() => openCreate(node.id)}>
              {t("admin.org.addChild")}
            </Button>
            <Button variant="plain" onClick={() => openEdit(node)}>
              {t("common.edit")}
            </Button>
            <Button tone="critical" variant="plain" onClick={() => deleteMutation.mutate(node.id)}>
              {t("common.delete")}
            </Button>
          </InlineStack>
        </InlineStack>
        {node.children.length ? renderNodes(node.children, depth + 1) : null}
      </BlockStack>
    ));
  }

  return (
    <Page
      fullWidth
      title={t("admin.org.departmentsTitle")}
      primaryAction={{ content: t("admin.org.addDepartment"), onAction: () => openCreate() }}
    >
      <Card>
        <BlockStack gap="300">
          {tree.length ? renderNodes(tree, 0) : <Text as="p" tone="subdued">{t("admin.org.emptyDepartments")}</Text>}
        </BlockStack>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editId ? t("admin.org.editDepartment") : t("admin.org.addDepartment")}
        primaryAction={{ content: t("common.save"), onAction: () => saveMutation.mutate(), loading: saveMutation.isPending }}
        secondaryActions={[{ content: t("common.cancel"), onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            {!editId ? (
              <TextField label={t("admin.org.deptCode")} value={code} onChange={setCode} autoComplete="off" />
            ) : (
              <Text as="p">
                {t("admin.org.deptCode")}：{code}
              </Text>
            )}
            <TextField label={t("admin.org.deptName")} value={name} onChange={setName} autoComplete="off" />
            <Select label={t("admin.org.parentDepartment")} options={parentOptions} value={parentId} onChange={setParentId} />
          </FormLayout>
        </Modal.Section>
      </Modal>
    </Page>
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
