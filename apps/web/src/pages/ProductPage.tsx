import { App, Button, Card, Descriptions, Image, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, qty } from "../api";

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
  const [item, setItem] = useState<ProductDetail | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    setActive(0);
    void api<ProductDetail>(`/api/items/${id}`)
      .then(setItem)
      .catch((error) => message.error(error instanceof Error ? error.message : "加载失败"));
  }, [id]);

  if (!item) return null;
  const category = item.groups.find((group) => group.type === "seasonal")?.name;
  const current = item.images[active] ?? item.images[0];

  return (
    <Card>
      <div className="product-detail">
        <div>
          {current ? (
            <Image.PreviewGroup items={item.images.map((image) => image.url)}>
              <Image className="product-hero" src={current.url} alt={item.name} />
            </Image.PreviewGroup>
          ) : (
            <div className="product-cover product-cover-empty">{item.name}</div>
          )}
          {item.images.length > 1 ? (
            <div className="product-thumbs">
              {item.images.map((image, index) => (
                <button
                  key={image.id}
                  type="button"
                  className={index === active ? "is-active" : undefined}
                  onClick={() => setActive(index)}
                >
                  <img src={image.url} alt="" />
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
          <div className="product-price">¥{qty(item.unitCost)}</div>
          <div style={{ margin: "12px 0 20px" }}>
            <Tag color={item.available > 0 ? "green" : "default"}>{item.available > 0 ? `可售 ${qty(item.available)} ${item.uom}` : "暂无库存"}</Tag>
            <Tag>{item.sku}</Tag>
          </div>
          <Descriptions column={1} size="small">
            {item.metadata.map((field) => (
              <Descriptions.Item key={field.code} label={field.label}>
                {field.value == null ? "—" : field.fieldType === "boolean" ? (field.value === "true" ? "是" : "否") : field.value}
              </Descriptions.Item>
            ))}
          </Descriptions>
          <Button style={{ marginTop: 20 }} onClick={() => navigate("/products")}>
            返回商品列表
          </Button>
        </div>
      </div>
    </Card>
  );
}
