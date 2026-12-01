import { App, Button, Card, Descriptions, Image, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, qty } from "../api";
import { useI18n } from "../i18n";

interface ProductDetail {
  sku: string;
  name: string;
  unitCost: number;
  uom: string;
  available: number;
  images: Array<{ id: string; url: string }>;
  groups: Array<{ name: string; type: string }>;
  metadata: Array<{ code: string; label: string; fieldType: string; value: string | null }>;
}

/**
 * 展示一件商品的图集、价格和已填写的元数据。
 */
export function ProductPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { t } = useI18n();
  const [item, setItem] = useState<ProductDetail | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    setActive(0);
    void api<ProductDetail>(`/api/items/${id}`)
      .then(setItem)
      .catch((error) => message.error(error instanceof Error ? error.message : t("common.loadFailed")));
  }, [id]);

  if (!item) return null;
  const category = item.groups.find((group) => group.type === "seasonal")?.name;
  const current = item.images[active] ?? item.images[0];

  return (
    <Card>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(260px,0.9fr)] lg:gap-7">
        <div>
          {current ? (
            <Image.PreviewGroup items={item.images.map((image) => image.url)}>
              <Image className="aspect-[16/10] w-full rounded-lg bg-paper object-cover" src={current.url} alt={item.name} />
            </Image.PreviewGroup>
          ) : (
            <div className="grid aspect-[16/10] w-full place-items-center rounded-lg bg-paper p-4 text-center text-muted">{item.name}</div>
          )}
          {item.images.length > 1 ? (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {item.images.map((image, index) => (
                <button
                  key={image.id}
                  type="button"
                  className={`h-[60px] w-24 shrink-0 cursor-pointer overflow-hidden rounded-md border bg-paper p-0 ${index === active ? "border-moss" : "border-transparent"}`}
                  onClick={() => setActive(index)}
                >
                  <img className="h-full w-full object-cover" src={image.url} alt="" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div>
          <Typography.Text type="secondary">{category}</Typography.Text>
          <Typography.Title level={3} style={{ marginTop: 4 }}>
            {item.name}
          </Typography.Title>
          <div className="mt-1.5 font-semibold text-moss">¥{qty(item.unitCost)}</div>
          <div style={{ margin: "12px 0 20px" }}>
            <Tag color={item.available > 0 ? "green" : "default"}>
              {item.available > 0 ? t("web.product.forSale", { qty: qty(item.available), uom: item.uom }) : t("web.product.outOfStock")}
            </Tag>
            <Tag>{item.sku}</Tag>
          </div>
          <Descriptions column={1} size="small">
            {item.metadata.map((field) => (
              <Descriptions.Item key={field.code} label={field.label}>
                {field.value == null
                  ? t("common.emDash")
                  : field.fieldType === "boolean"
                    ? field.value === "true"
                      ? t("common.yes")
                      : t("common.no")
                    : field.value}
              </Descriptions.Item>
            ))}
          </Descriptions>
          <Button style={{ marginTop: 20 }} onClick={() => navigate("/products")}>
            {t("web.product.back")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
