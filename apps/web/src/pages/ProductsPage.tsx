import { App, Card, Empty, Input, Typography } from "antd";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qty } from "../api";
import { useI18n } from "../i18n";

interface Product {
  id: string;
  sku: string;
  name: string;
  unitCost: number;
  images: Array<{ id: string; url: string }>;
  groups: Array<{ name: string; type: string }>;
}

/**
 * 按名称或 SKU 搜索商品，并用封面图展示。
 */
export function ProductsPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { t } = useI18n();
  const [rows, setRows] = useState<Product[]>([]);
  const [keyword, setKeyword] = useState("");

  /**
   * 按关键字拉取商品。为空时列出全部。
   * @param q SKU 或名称
   */
  async function load(q = "") {
    try {
      setKeyword(q);
      setRows(await api<Product[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`));
    } catch (error) {
      message.error(error instanceof Error ? error.message : t("web.products.queryFailed"));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <Input.Search
        size="large"
        placeholder={t("web.products.placeholder")}
        allowClear
        onSearch={(value) => void load(value)}
        style={{ marginBottom: 20 }}
      />
      {rows.length === 0 ? (
        <Empty description={keyword ? t("web.products.emptySearch", { keyword }) : t("web.products.empty")} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((item) => {
            const cover = item.images[0];
            const category = item.groups.find((group) => group.type === "seasonal")?.name;
            return (
              <Card
                key={item.id}
                hoverable
                cover={
                  cover ? (
                    <img className="aspect-[16/10] w-full bg-paper object-cover" src={cover.url} alt={item.name} />
                  ) : (
                    <div className="grid aspect-[16/10] w-full place-items-center bg-paper p-4 text-center text-muted">{item.name}</div>
                  )
                }
                onClick={() => navigate(`/products/${item.id}`)}
              >
                <Card.Meta
                  title={item.name}
                  description={
                    <>
                      <Typography.Text type="secondary">{[item.sku, category].filter(Boolean).join(" · ")}</Typography.Text>
                      <div className="mt-1.5 font-semibold text-moss">¥{qty(item.unitCost)}</div>
                    </>
                  }
                />
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
