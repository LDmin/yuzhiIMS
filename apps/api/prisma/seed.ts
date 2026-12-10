import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { AbcClass } from "../src/generated/prisma/client";
import bcrypt from "bcryptjs";
import { planItem } from "@yuzhi/planning";
import { DEFAULT_AI_PROMPTS } from "../src/ai/prompts";
import { CHART } from "../src/erp/ledger.service";
import { shanghaiDay } from "../src/erp/dates";
import { createPrismaClient } from "../src/prisma/create-client";
import { buildRackLocations, buildZoneLocations, WarehousesService } from "../src/erp/warehouses.service";

const prisma = createPrismaClient();

const basic = [270, 235, 286, 270, 301, 295, 280, 310, 260, 290, 305, 275, 288, 312, 298, 284];
const mid = [42, 38, 55, 47, 51, 44, 60, 49, 46, 53, 41, 58];
const slow = [8, 6, 11, 7, 9, 5, 12, 8, 7, 10];

type CatalogEntry = {
  sku: string;
  name: string;
  productCode: string;
  productName: string;
  abc: AbcClass;
  cost: number;
  group: "TOP" | "PANTS" | "HAT" | "SCARF";
  color: string;
  size: string;
  onHand: number;
  demand: number[];
  stockoutAt?: number;
  oneTimeAt?: number;
};

const coreCatalog: CatalogEntry[] = [
  { sku: "TEE-White", name: "木棉社 重磅纯棉短袖 云白", productCode: "TEE", productName: "木棉社 重磅纯棉短袖", abc: "A", cost: 42, group: "TOP", color: "白色", size: "M", onHand: 860, demand: basic },
  { sku: "TEE-Black", name: "木棉社 重磅纯棉短袖 墨黑", productCode: "TEE", productName: "木棉社 重磅纯棉短袖", abc: "A", cost: 42, group: "TOP", color: "黑色", size: "M", onHand: 120, demand: basic.map((v) => Math.round(v * 0.72)) },
  { sku: "SHIRT-Blue", name: "北岛 牛津纺长袖衬衫 静海蓝", productCode: "SHIRT", productName: "北岛 牛津纺长袖衬衫", abc: "B", cost: 96, group: "TOP", color: "蓝色", size: "L", onHand: 180, demand: mid },
  { sku: "KNIT-Gray", name: "北岛 精纺圆领毛衣 雾灰", productCode: "KNIT", productName: "北岛 精纺圆领毛衣", abc: "B", cost: 138, group: "TOP", color: "灰色", size: "M", onHand: 95, demand: mid.slice(0, 8) },
  { sku: "JACKET-Khaki", name: "木棉社 工装夹克 沙卡其", productCode: "JKT", productName: "木棉社 工装夹克", abc: "A", cost: 268, group: "TOP", color: "卡其", size: "L", onHand: 48, demand: mid.slice(0, 10) },
  { sku: "JEAN-Blue", name: "木棉社 直筒牛仔裤 原蓝", productCode: "JEAN", productName: "木棉社 直筒牛仔裤", abc: "A", cost: 168, group: "PANTS", color: "蓝色", size: "32", onHand: 260, demand: basic.slice(0, 12) },
  { sku: "JEAN-Black", name: "木棉社 修身牛仔裤 夜黑", productCode: "JEAN", productName: "木棉社 直筒牛仔裤", abc: "B", cost: 178, group: "PANTS", color: "黑色", size: "31", onHand: 64, demand: basic.slice(0, 10).map((v) => Math.round(v * 0.45)) },
  { sku: "CHINO-Khaki", name: "北岛 斜纹休闲裤 卡其", productCode: "CHINO", productName: "北岛 斜纹休闲裤", abc: "B", cost: 148, group: "PANTS", color: "卡其", size: "32", onHand: 140, demand: mid.slice(0, 10) },
  { sku: "SWEAT-Gray", name: "木棉社 加绒运动卫裤 浅灰", productCode: "SWEAT", productName: "木棉社 加绒运动卫裤", abc: "C", cost: 108, group: "PANTS", color: "灰色", size: "M", onHand: 210, demand: mid.slice(1, 9), oneTimeAt: 4 },
  { sku: "CAP-Black", name: "北岛 刺绣棒球帽 黑色", productCode: "CAP", productName: "北岛 刺绣棒球帽", abc: "B", cost: 52, group: "HAT", color: "黑色", size: "均码", onHand: 90, demand: mid.slice(0, 8) },
  { sku: "CAP-Beige", name: "北岛 刺绣棒球帽 米杏", productCode: "CAP", productName: "北岛 刺绣棒球帽", abc: "C", cost: 52, group: "HAT", color: "米色", size: "均码", onHand: 110, demand: slow },
  { sku: "BEANIE-Navy", name: "木棉社 罗纹针织冷帽 藏青", productCode: "BEANIE", productName: "木棉社 罗纹针织冷帽", abc: "C", cost: 45, group: "HAT", color: "藏青", size: "均码", onHand: 36, demand: slow, stockoutAt: 4 },
  { sku: "SCARF-Camel", name: "北岛 山羊绒围巾 驼色", productCode: "CASH", productName: "北岛 山羊绒围巾", abc: "A", cost: 218, group: "SCARF", color: "驼色", size: "均码", onHand: 42, demand: mid.slice(0, 8) },
  { sku: "SCARF-Gray", name: "北岛 美利奴羊毛围巾 烟灰", productCode: "SCARF", productName: "北岛 美利奴羊毛围巾", abc: "B", cost: 98, group: "SCARF", color: "灰色", size: "均码", onHand: 88, demand: slow },
  { sku: "SCARF-Red", name: "木棉社 苏格兰格纹围巾 酒红", productCode: "Plaid", productName: "木棉社 苏格兰格纹围巾", abc: "C", cost: 76, group: "SCARF", color: "红色", size: "均码", onHand: 55, demand: slow.slice(0, 8) },
];

/**
 * 在核心 15 款上扩到 160 个演示 SKU（颜色/尺码矩阵）。
 */
function buildCatalog(target = 160): CatalogEntry[] {
  const families: Array<{
    code: string;
    brand: string;
    title: string;
    group: CatalogEntry["group"];
    abc: AbcClass;
    cost: number;
    colors: Array<{ key: string; label: string }>;
    sizes: string[];
    demand: number[];
  }> = [
    {
      code: "TEE",
      brand: "木棉社",
      title: "重磅纯棉短袖",
      group: "TOP",
      abc: "A",
      cost: 42,
      colors: [
        { key: "Ivory", label: "米白" },
        { key: "Navy", label: "藏青" },
        { key: "Olive", label: "橄榄绿" },
        { key: "Sand", label: "沙色" },
        { key: "Wine", label: "酒红" },
      ],
      sizes: ["S", "M", "L", "XL"],
      demand: basic,
    },
    {
      code: "POLO",
      brand: "北岛",
      title: "珠地网眼 Polo",
      group: "TOP",
      abc: "B",
      cost: 68,
      colors: [
        { key: "White", label: "白色" },
        { key: "Black", label: "黑色" },
        { key: "Blue", label: "蓝色" },
        { key: "Gray", label: "灰色" },
      ],
      sizes: ["M", "L", "XL"],
      demand: mid,
    },
    {
      code: "HOOD",
      brand: "木棉社",
      title: "加绒连帽卫衣",
      group: "TOP",
      abc: "A",
      cost: 128,
      colors: [
        { key: "Black", label: "黑色" },
        { key: "Gray", label: "灰色" },
        { key: "Cream", label: "米色" },
        { key: "Green", label: "橄榄绿" },
      ],
      sizes: ["M", "L", "XL"],
      demand: mid,
    },
    {
      code: "SHIRT",
      brand: "北岛",
      title: "牛津纺长袖衬衫",
      group: "TOP",
      abc: "B",
      cost: 96,
      colors: [
        { key: "White", label: "白色" },
        { key: "Sky", label: "蓝色" },
        { key: "Pink", label: "酒红" },
      ],
      sizes: ["M", "L", "XL"],
      demand: mid,
    },
    {
      code: "KNIT",
      brand: "北岛",
      title: "精纺圆领毛衣",
      group: "TOP",
      abc: "B",
      cost: 138,
      colors: [
        { key: "Gray", label: "灰色" },
        { key: "Camel", label: "驼色" },
        { key: "Navy", label: "藏青" },
      ],
      sizes: ["M", "L"],
      demand: mid.slice(0, 8),
    },
    {
      code: "JKT",
      brand: "木棉社",
      title: "工装夹克",
      group: "TOP",
      abc: "A",
      cost: 268,
      colors: [
        { key: "Khaki", label: "卡其" },
        { key: "Black", label: "黑色" },
        { key: "Olive", label: "橄榄绿" },
      ],
      sizes: ["M", "L", "XL"],
      demand: mid.slice(0, 10),
    },
    {
      code: "JEAN",
      brand: "木棉社",
      title: "直筒牛仔裤",
      group: "PANTS",
      abc: "A",
      cost: 168,
      colors: [
        { key: "Indigo", label: "蓝色" },
        { key: "Black", label: "黑色" },
        { key: "Light", label: "灰色" },
      ],
      sizes: ["30", "31", "32", "33", "34"],
      demand: basic.slice(0, 12),
    },
    {
      code: "CHINO",
      brand: "北岛",
      title: "斜纹休闲裤",
      group: "PANTS",
      abc: "B",
      cost: 148,
      colors: [
        { key: "Khaki", label: "卡其" },
        { key: "Navy", label: "藏青" },
        { key: "Olive", label: "橄榄绿" },
        { key: "Beige", label: "米色" },
      ],
      sizes: ["30", "32", "34"],
      demand: mid.slice(0, 10),
    },
    {
      code: "SWEAT",
      brand: "木棉社",
      title: "加绒运动卫裤",
      group: "PANTS",
      abc: "C",
      cost: 108,
      colors: [
        { key: "Gray", label: "灰色" },
        { key: "Black", label: "黑色" },
        { key: "Navy", label: "藏青" },
      ],
      sizes: ["S", "M", "L", "XL"],
      demand: mid.slice(1, 9),
    },
    {
      code: "SHORT",
      brand: "北岛",
      title: "棉质休闲短裤",
      group: "PANTS",
      abc: "C",
      cost: 88,
      colors: [
        { key: "Khaki", label: "卡其" },
        { key: "Navy", label: "藏青" },
        { key: "Gray", label: "灰色" },
      ],
      sizes: ["M", "L", "XL"],
      demand: slow,
    },
    {
      code: "CAP",
      brand: "北岛",
      title: "刺绣棒球帽",
      group: "HAT",
      abc: "B",
      cost: 52,
      colors: [
        { key: "Black", label: "黑色" },
        { key: "White", label: "白色" },
        { key: "Navy", label: "藏青" },
        { key: "Olive", label: "橄榄绿" },
        { key: "Wine", label: "酒红" },
      ],
      sizes: ["均码"],
      demand: mid.slice(0, 8),
    },
    {
      code: "BEANIE",
      brand: "木棉社",
      title: "罗纹针织冷帽",
      group: "HAT",
      abc: "C",
      cost: 45,
      colors: [
        { key: "Navy", label: "藏青" },
        { key: "Gray", label: "灰色" },
        { key: "Camel", label: "驼色" },
        { key: "Black", label: "黑色" },
      ],
      sizes: ["均码"],
      demand: slow,
    },
    {
      code: "BUCKET",
      brand: "北岛",
      title: "防水渔夫帽",
      group: "HAT",
      abc: "C",
      cost: 58,
      colors: [
        { key: "Beige", label: "米色" },
        { key: "Khaki", label: "卡其" },
        { key: "Black", label: "黑色" },
      ],
      sizes: ["均码"],
      demand: slow,
    },
    {
      code: "SCARF",
      brand: "北岛",
      title: "美利奴羊毛围巾",
      group: "SCARF",
      abc: "B",
      cost: 98,
      colors: [
        { key: "Gray", label: "灰色" },
        { key: "Camel", label: "驼色" },
        { key: "Navy", label: "藏青" },
        { key: "Wine", label: "酒红" },
        { key: "Ivory", label: "米白" },
      ],
      sizes: ["均码"],
      demand: slow,
    },
    {
      code: "CASH",
      brand: "木棉社",
      title: "山羊绒围巾",
      group: "SCARF",
      abc: "A",
      cost: 218,
      colors: [
        { key: "Camel", label: "驼色" },
        { key: "Gray", label: "灰色" },
        { key: "Black", label: "黑色" },
      ],
      sizes: ["均码"],
      demand: mid.slice(0, 8),
    },
    {
      code: "Plaid",
      brand: "木棉社",
      title: "苏格兰格纹围巾",
      group: "SCARF",
      abc: "C",
      cost: 76,
      colors: [
        { key: "Red", label: "红色" },
        { key: "Green", label: "橄榄绿" },
        { key: "Navy", label: "藏青" },
      ],
      sizes: ["均码"],
      demand: slow.slice(0, 8),
    },
  ];

  const out = [...coreCatalog];
  const used = new Set(out.map((row) => row.sku));
  let seq = 0;
  for (const family of families) {
    for (const color of family.colors) {
      for (const size of family.sizes) {
        if (out.length >= target) return out;
        const sku = `${family.code}-${color.key}-${size}`.replace(/\s+/g, "");
        if (used.has(sku)) continue;
        used.add(sku);
        seq += 1;
        const scale = 0.55 + ((seq % 7) + 1) * 0.08;
        const demand = family.demand.map((value) => Math.max(1, Math.round(value * scale)));
        const onHand = Math.max(0, Math.round((20 + (seq % 40) * 7) * (family.abc === "A" ? 1.2 : family.abc === "B" ? 1 : 0.75)));
        out.push({
          sku,
          name: `${family.brand} ${family.title} ${color.label}`,
          productCode: family.code,
          productName: `${family.brand} ${family.title}`,
          abc: family.abc,
          cost: family.cost + (seq % 5) * 2,
          group: family.group,
          color: color.label,
          size,
          onHand,
          demand,
          ...(seq % 29 === 0 ? { stockoutAt: 3 } : {}),
          ...(seq % 31 === 0 ? { oneTimeAt: 5 } : {}),
        });
      }
    }
  }
  // 若矩阵不够 160，用序号补齐
  while (out.length < target) {
    const n = out.length + 1;
    const sku = `DEMO-TOP-${String(n).padStart(3, "0")}`;
    if (used.has(sku)) {
      out.push({
        sku: `${sku}-X`,
        name: `木棉社 演示短袖 ${n}`,
        productCode: "DEMO",
        productName: "木棉社 演示短袖",
        abc: "C",
        cost: 40,
        group: "TOP",
        color: "灰色",
        size: "M",
        onHand: 50,
        demand: slow,
      });
      continue;
    }
    used.add(sku);
    out.push({
      sku,
      name: `木棉社 演示短袖 ${n}`,
      productCode: "DEMO",
      productName: "木棉社 演示短袖",
      abc: n % 3 === 0 ? "A" : n % 3 === 1 ? "B" : "C",
      cost: 40 + (n % 20),
      group: "TOP",
      color: "灰色",
      size: ["S", "M", "L", "XL"][n % 4]!,
      onHand: 30 + (n % 80),
      demand: mid,
    });
  }
  return out.slice(0, target);
}

const catalog = buildCatalog(160);

/**
 * 从起始周起，按 7 天一步生成需求期间。
 */
function weeks(start: string, values: number[]) {
  const [year, month, day] = start.split("-").map(Number);
  return values.map((demand, index) => {
    const date = new Date(Date.UTC(year, month - 1, day + index * 7));
    return { periodStart: date.toISOString().slice(0, 10), demand };
  });
}

const SWATCH: Record<string, string> = {
  白色: "#f4f1ea",
  黑色: "#2c3136",
  蓝色: "#3d6ea8",
  灰色: "#9aa0a6",
  卡其: "#c4a46a",
  藏青: "#243e66",
  米色: "#e4d2b0",
  驼色: "#b08a62",
  红色: "#9a3e3e",
  米白: "#f7f2e8",
  橄榄绿: "#6b7c4a",
  沙色: "#d2b48c",
  酒红: "#7a2f3b",
};

/**
 * 画出一件示意服装，并写成两张可访问的 SVG。
 */
function productPhotos(sku: string, name: string, group: "TOP" | "PANTS" | "HAT" | "SCARF", color: string) {
  const fill = SWATCH[color] ?? "#8d9399";
  const shapes: Record<typeof group, string> = {
    TOP: `<path d="M250 210 340 150h120l90 60 70 50-46 70-54-28v430H280V302l-54 28z" fill="${fill}"/>`,
    PANTS: `<path d="M300 160h200l24 250-40 430h-90l-24-250-24 250h-90l-40-430z" fill="${fill}"/>`,
    HAT: `<path d="M300 430h200l-24-70h-40l-20-90h-56l-20 90h-40z" fill="${fill}"/><ellipse cx="400" cy="450" rx="190" ry="28" fill="${fill}"/>`,
    SCARF: `<path d="M330 150h150v520l70 80-46 36-70-78V150z" fill="${fill}"/>`,
  };
  const dir = join(__dirname, "..", "uploads");
  mkdirSync(dir, { recursive: true });
  return [0, 1].map((index) => {
    const file = `${sku}-${index + 1}.svg`;
    const background = index === 0 ? "#f7f5f0" : "#efe8dc";
    const caption = index === 0 ? name : `${name} · 细节`;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000">
  <rect width="1600" height="1000" fill="${background}"/>
  <g transform="translate(400 0)">${shapes[group]}</g>
  <text x="800" y="930" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="28" fill="#5c675f">${caption}</text>
</svg>`;
    writeFileSync(join(dir, file), svg);
    return `/api/uploads/${file}`;
  });
}

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(12, 0, 0, 0);
  return d;
}

/**
 * 清空业务表后写入真实感演示数据：账号、仓库布局、商品、供需、采购销售、退货与财务。
 */
async function main() {
  await prisma.journalLine.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.fiscalPeriod.deleteMany();
  await prisma.glAccount.deleteMany();
  await prisma.paymentAllocation.deleteMany();
  await prisma.receiptAllocation.deleteMany();
  await prisma.supplierPayment.deleteMany();
  await prisma.customerReceipt.deleteMany();
  await prisma.purchaseInvoiceLine.deleteMany();
  await prisma.salesInvoiceLine.deleteMany();
  await prisma.purchaseInvoice.deleteMany();
  await prisma.salesInvoice.deleteMany();
  await prisma.stockReturnLine.deleteMany();
  await prisma.stockReturn.deleteMany();
  await prisma.transferOrderLine.deleteMany();
  await prisma.transferOrder.deleteMany();
  await prisma.purchaseOrderLine.deleteMany();
  await prisma.salesOrderLine.deleteMany();
  await prisma.purchaseOrder.deleteMany();
  await prisma.salesOrder.deleteMany();
  await prisma.docSequence.deleteMany();
  await prisma.aiToolCall.deleteMany();
  await prisma.aiPrompt.deleteMany();
  await prisma.aiFile.deleteMany();
  await prisma.aiMessage.deleteMany();
  await prisma.aiConversation.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.pickListLine.deleteMany();
  await prisma.pickList.deleteMany();
  await prisma.stocktakeLine.deleteMany();
  await prisma.stocktake.deleteMany();
  await prisma.inventoryTransaction.deleteMany();
  await prisma.stockDocumentLine.deleteMany();
  await prisma.stockDocument.deleteMany();
  await prisma.inventoryLocationBalance.deleteMany();
  await prisma.inventoryBalance.deleteMany();
  await prisma.forecastPoint.deleteMany();
  await prisma.planningSnapshot.deleteMany();
  await prisma.forecastRun.deleteMany();
  await prisma.demandPeriod.deleteMany();
  await prisma.eventIndex.deleteMany();
  await prisma.seasonalIndex.deleteMany();
  await prisma.planningPolicy.deleteMany();
  await prisma.itemGroupMember.deleteMany();
  await prisma.itemSupplier.deleteMany();
  await prisma.metadataValue.deleteMany();
  await prisma.itemImage.deleteMany();
  await prisma.item.deleteMany();
  await prisma.product.deleteMany();
  await prisma.itemGroup.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.warehouseLocation.deleteMany();
  await prisma.warehouseRack.deleteMany();
  await prisma.warehouseZone.deleteMany();
  await prisma.warehouseLayout.deleteMany();
  await prisma.memberWarehouse.deleteMany();
  await prisma.companyMember.deleteMany();
  await prisma.department.deleteMany();
  await prisma.warehouse.deleteMany();
  await prisma.company.deleteMany();
  await prisma.metadataField.deleteMany();
  await prisma.ssoTicket.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();

  await prisma.aiPrompt.createMany({ data: DEFAULT_AI_PROMPTS.map((item) => ({ ...item })) });
  for (const account of CHART) {
    await prisma.glAccount.create({
      data: { code: account.code, name: account.name, category: account.category },
    });
  }
  const now = new Date();
  const day = shanghaiDay(now);
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  // 会计期间在创建演示公司后按公司写入（见下方 periodPrev / period）。

  type SeedStaff = {
    phone: string;
    password: string;
    displayName: string;
    role: "viewer" | "super_admin";
    kind?: "admin" | "member";
    canQuery: boolean;
    canInbound: boolean;
    canOutbound: boolean;
    canAdjust?: boolean;
    canPurchase: boolean;
    canSales: boolean;
    canFinance: boolean;
    canApprovePurchase?: boolean;
    canApproveSales?: boolean;
    canStocktake?: boolean;
    canTransfer?: boolean;
    canManageOrg?: boolean;
    canManageItems?: boolean;
  };

  const seedUsers: SeedStaff[] = [
    {
      phone: "13900000000",
      password: "123QWEasd,./",
      displayName: "超级管理员",
      role: "super_admin",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: false,
    },
    {
      phone: "13800000001",
      password: "owner123",
      displayName: "公司管理员·陈羽织",
      role: "viewer",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canAdjust: true,
      canPurchase: true,
      canSales: true,
      canFinance: true,
      canApprovePurchase: true,
      canApproveSales: true,
      canStocktake: true,
      canTransfer: true,
      canManageOrg: true,
      canManageItems: true,
    },
    {
      phone: "13800000002",
      password: "purchase123",
      displayName: "采购员·李婉清",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: true,
      canSales: false,
      canFinance: false,
    },
    {
      phone: "13800000003",
      password: "sales123",
      displayName: "销售员·王晨阳",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: true,
      canFinance: false,
    },
    {
      phone: "13800000004",
      password: "warehouse123",
      displayName: "仓管·赵立峰",
      role: "viewer",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canPurchase: false,
      canSales: false,
      canFinance: false,
      canStocktake: true,
      canTransfer: true,
    },
    {
      phone: "13800000005",
      password: "finance123",
      displayName: "会计·钱思涵",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: true,
    },
    {
      phone: "13800000006",
      password: "viewer123",
      displayName: "查询员·周宁",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: false,
    },
    {
      phone: "13800000007",
      password: "poapprove123",
      displayName: "采购审批·孙启明",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: false,
      canApprovePurchase: true,
    },
    {
      phone: "13800000008",
      password: "soapprove123",
      displayName: "销售审批·吴佳宁",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: false,
      canApproveSales: true,
    },
    {
      phone: "13800000009",
      password: "admin123",
      displayName: "公司管理员·郑晓彤",
      role: "viewer",
      kind: "admin",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canAdjust: true,
      canPurchase: true,
      canSales: true,
      canFinance: true,
      canApprovePurchase: true,
      canApproveSales: true,
      canStocktake: true,
      canTransfer: true,
      canManageOrg: true,
      canManageItems: true,
    },
    {
      phone: "13800000010",
      password: "stocktake123",
      displayName: "盘点员·何俊杰",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: false,
      canStocktake: true,
    },
  ];
  const seedStaffByPhone = new Map(seedUsers.filter((row) => row.role === "viewer").map((row) => [row.phone, row]));
  for (const item of seedUsers) {
    await prisma.user.create({
      data: {
        phone: item.phone,
        displayName: item.displayName,
        role: item.role,
        canQuery: item.canQuery,
        canInbound: item.canInbound,
        canOutbound: item.canOutbound,
        canPurchase: item.canPurchase,
        canSales: item.canSales,
        canFinance: item.canFinance,
        canApprove: Boolean(item.canApprovePurchase || item.canApproveSales),
        accounts: {
          create: {
            provider: "credentials",
            providerAccountId: item.phone,
            passwordHash: await bcrypt.hash(item.password, 10),
          },
        },
      },
    });
  }

  await prisma.metadataField.createMany({
    data: [
      { target: "item", code: "color", label: "颜色", fieldType: "text", sortOrder: 10 },
      {
        target: "item",
        code: "size",
        label: "尺码",
        fieldType: "select",
        sortOrder: 20,
        options: ["S", "M", "L", "XL", "31", "32", "均码"],
      },
      { target: "item", code: "brand", label: "品牌", fieldType: "text", sortOrder: 30 },
    ],
  });

  const owner = await prisma.user.findUniqueOrThrow({ where: { phone: "13800000001" } });
  const admin = owner;
  const whService = new WarehousesService(prisma as never);

  const demoExpires = new Date();
  demoExpires.setUTCDate(demoExpires.getUTCDate() + 365);
  const demoCompany = await prisma.company.create({
    data: {
      id: "cmp_yuzhi_default",
      code: "YUZHI",
      name: "羽织演示",
      enabled: true,
      plan: "standard",
      expiresAt: demoExpires,
    },
  });
  const periodPrev = await prisma.fiscalPeriod.create({
    data: { companyId: demoCompany.id, year: prevYear, month: prevMonth, status: "open" },
  });
  const period = await prisma.fiscalPeriod.create({
    data: { companyId: demoCompany.id, year, month, status: "open" },
  });
  function periodFor(date: Date) {
    const key = shanghaiDay(date);
    const y = Number(key.slice(0, 4));
    const m = Number(key.slice(5, 7));
    if (y === prevYear && m === prevMonth) return periodPrev.id;
    return period.id;
  }
  const deptGm = await prisma.department.create({
    data: { companyId: demoCompany.id, code: "001", name: "总经理" },
  });
  const deptSales = await prisma.department.create({
    data: { companyId: demoCompany.id, code: "012", name: "销售部", parentId: deptGm.id },
  });
  const deptPurchase = await prisma.department.create({
    data: { companyId: demoCompany.id, code: "013", name: "采购部", parentId: deptGm.id },
  });
  const deptWh = await prisma.department.create({
    data: { companyId: demoCompany.id, code: "014", name: "仓储部", parentId: deptGm.id },
  });
  const deptFin = await prisma.department.create({
    data: { companyId: demoCompany.id, code: "015", name: "财务部", parentId: deptGm.id },
  });
  const deptByPhone: Record<string, string> = {
    "13800000001": deptGm.id,
    "13800000002": deptPurchase.id,
    "13800000003": deptSales.id,
    "13800000004": deptWh.id,
    "13800000005": deptFin.id,
    "13800000007": deptPurchase.id,
    "13800000008": deptSales.id,
    "13800000009": deptGm.id,
    "13800000010": deptWh.id,
  };

  const viewerUsers = await prisma.user.findMany({ where: { role: "viewer" }, orderBy: { phone: "asc" } });
  for (const user of viewerUsers) {
    const isOwner = user.phone === "13800000001";
    const seed = seedStaffByPhone.get(user.phone);
    await prisma.companyMember.create({
      data: {
        id: `mem_${user.id}`,
        companyId: demoCompany.id,
        userId: user.id,
        kind: isOwner ? "owner" : seed?.kind === "admin" ? "admin" : "member",
        departmentId: deptByPhone[user.phone] ?? null,
        canQuery: true,
        canInbound: Boolean(seed?.canInbound),
        canOutbound: Boolean(seed?.canOutbound),
        canAdjust: Boolean(seed?.canAdjust),
        canPurchase: Boolean(seed?.canPurchase),
        canSales: Boolean(seed?.canSales),
        canApprovePurchase: Boolean(seed?.canApprovePurchase),
        canApproveSales: Boolean(seed?.canApproveSales),
        canFinance: Boolean(seed?.canFinance),
        canStocktake: Boolean(seed?.canStocktake),
        canTransfer: Boolean(seed?.canTransfer),
        canManageOrg: Boolean(seed?.canManageOrg),
        canManageItems: Boolean(seed?.canManageItems) || isOwner || seed?.kind === "admin",
      },
    });
  }

  const whMain = await prisma.warehouse.create({
    data: {
      code: "WH-MAIN",
      name: "上海浦东中央仓",
      companyId: demoCompany.id,
      layout: { create: { width: 1200, height: 800, gridSize: 20 } },
    },
  });
  const whJd = await prisma.warehouse.create({
    data: {
      code: "WH-JD",
      name: "上海嘉定备货仓",
      companyId: demoCompany.id,
      layout: { create: { width: 1000, height: 700, gridSize: 20 } },
    },
  });
  const whHz = await prisma.warehouse.create({
    data: {
      code: "WH-HZ",
      name: "杭州萧山电商仓",
      companyId: demoCompany.id,
      layout: { create: { width: 900, height: 640, gridSize: 20 } },
    },
  });
  const demoMembers = await prisma.companyMember.findMany({
    where: { companyId: demoCompany.id },
    select: { id: true },
  });
  await prisma.memberWarehouse.createMany({
    data: demoMembers.flatMap((member) =>
      [whMain.id, whJd.id, whHz.id].map((warehouseId) => ({ memberId: member.id, warehouseId })),
    ),
  });
  const companyScope = { companyId: demoCompany.id, warehouseIds: [] as string[] };
  await whService.seedDemoLayout(whMain.id, companyScope);

  const jdRacks = [
    { code: "R01", x: 40, y: 40, width: 220, height: 90, bayCount: 3, levelCount: 3 },
    { code: "R02", x: 40, y: 160, width: 220, height: 90, bayCount: 3, levelCount: 3 },
  ];
  const jdZones = [{ code: "A", name: "整托暂存区", color: "#58d68d", x: 320, y: 40, width: 240, height: 180, cols: 3, rows: 3 }];
  await whService.saveLayout(whJd.id, {
    width: 1000,
    height: 700,
    gridSize: 20,
    racks: jdRacks,
    zones: jdZones,
    locations: [
      ...jdRacks.flatMap((rack) =>
        buildRackLocations(rack).map((loc) => ({
          code: loc.code,
          kind: "rack_slot" as const,
          rackCode: rack.code,
          bay: loc.bay,
          level: loc.level,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        })),
      ),
      ...jdZones.flatMap((zone) =>
        buildZoneLocations(zone).map((loc) => ({
          code: loc.code,
          kind: "floor_pallet" as const,
          zoneCode: zone.code,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        })),
      ),
    ],
  }, companyScope);

  const hzRacks = [{ code: "R01", x: 40, y: 40, width: 200, height: 90, bayCount: 2, levelCount: 4 }];
  const hzZones = [{ code: "A", name: "直播闪发区", color: "#af7ac5", x: 280, y: 40, width: 200, height: 160, cols: 2, rows: 2 }];
  await whService.saveLayout(whHz.id, {
    width: 900,
    height: 640,
    gridSize: 20,
    racks: hzRacks,
    zones: hzZones,
    locations: [
      ...hzRacks.flatMap((rack) =>
        buildRackLocations(rack).map((loc) => ({
          code: loc.code,
          kind: "rack_slot" as const,
          rackCode: rack.code,
          bay: loc.bay,
          level: loc.level,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        })),
      ),
      ...hzZones.flatMap((zone) =>
        buildZoneLocations(zone).map((loc) => ({
          code: loc.code,
          kind: "floor_pallet" as const,
          zoneCode: zone.code,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        })),
      ),
    ],
  }, companyScope);

  const companyId = demoCompany.id;
  const supplierSu = await prisma.supplier.create({
    data: {
      companyId,
      code: "SUP-SUFANG",
      name: "苏州苏纺服饰有限公司",
      contact: "陈晓梅",
      paymentTermDays: 30,
    },
  });
  const supplierNb = await prisma.supplier.create({
    data: {
      companyId,
      code: "SUP-NINGBO",
      name: "宁波甬海针织制品厂",
      contact: "周建国",
      paymentTermDays: 45,
    },
  });
  const supplierGz = await prisma.supplier.create({
    data: {
      companyId,
      code: "SUP-GUANGZ",
      name: "广州番禺辅料商行",
      contact: "何丽萍",
      paymentTermDays: 15,
    },
  });

  const cusCash = await prisma.customer.create({
    data: { companyId, code: "CUS-DOUYIN", name: "杭州星河直播供应链（现结）", contact: "前台·小林", paymentTermDays: 0 },
  });
  const cusCredit = await prisma.customer.create({
    data: { companyId, code: "CUS-YOUCANG", name: "杭州优衣仓连锁有限公司", contact: "采购·张若楠", paymentTermDays: 30 },
  });
  const cusDept = await prisma.customer.create({
    data: { companyId, code: "CUS-JADEPT", name: "上海静安第一百货专柜", contact: "柜长·刘芳", paymentTermDays: 45 },
  });
  const cusNj = await prisma.customer.create({
    data: { companyId, code: "CUS-NJXK", name: "南京新街口奥莱集合店", contact: "店长·孙凯", paymentTermDays: 30 },
  });

  const fields = {
    color: await prisma.metadataField.findUniqueOrThrow({ where: { target_code: { target: "item", code: "color" } } }),
    size: await prisma.metadataField.findUniqueOrThrow({ where: { target_code: { target: "item", code: "size" } } }),
    brand: await prisma.metadataField.findUniqueOrThrow({ where: { target_code: { target: "item", code: "brand" } } }),
  };
  const groups = {
    TOP: await prisma.itemGroup.create({ data: { companyId, code: "TOP", name: "上衣", type: "seasonal" } }),
    PANTS: await prisma.itemGroup.create({ data: { companyId, code: "PANTS", name: "裤装", type: "seasonal" } }),
    HAT: await prisma.itemGroup.create({ data: { companyId, code: "HAT", name: "帽饰", type: "seasonal" } }),
    SCARF: await prisma.itemGroup.create({ data: { companyId, code: "SCARF", name: "围巾配饰", type: "seasonal" } }),
  };
  const configGroup = await prisma.itemGroup.create({
    data: { companyId, code: "WEEKLY", name: "常规周预测", type: "forecast_config" },
  });
  for (const group of Object.values(groups)) {
    await prisma.seasonalIndex.createMany({
      data: Array.from({ length: 53 }, (_, index) => ({
        groupId: group.id,
        seasonKey: index + 1,
        indexValue: 1,
      })),
    });
  }

  const productByCode = new Map<string, string>();
  for (const entry of catalog) {
    if (productByCode.has(entry.productCode)) continue;
    const product = await prisma.product.create({
      data: {
        companyId,
        code: entry.productCode,
        name: entry.productName,
        status: "active",
      },
    });
    productByCode.set(entry.productCode, product.id);
  }

  const itemBySku = new Map<string, { id: string; cost: number; onHand: number }>();

  for (const entry of catalog) {
    const serviceLevel = entry.abc === "A" ? 0.99 : entry.abc === "B" ? 0.95 : 0.9;
    const history = weeks("2026-06-01", entry.demand);
    const primarySupplier = entry.group === "HAT" || entry.group === "SCARF" ? supplierNb : supplierSu;
    const brand = entry.name.startsWith("北岛") ? "北岛" : "木棉社";
    const productId = productByCode.get(entry.productCode);
    if (!productId) throw new Error(`缺少产品 ${entry.productCode}`);
    const item = await prisma.item.create({
      data: {
        companyId,
        productId,
        sku: entry.sku,
        name: entry.name,
        abcClass: entry.abc,
        unitCost: entry.cost,
        listPrice: Math.round(entry.cost * 1.85),
        policy: {
          create: {
            serviceLevel,
            orderCycleDays: 28,
            leadTimeDays: 7,
            forecastInterval: "week",
            forecastMethod: "eight_step",
            alpha: 0.3,
            beta: 0.4,
            movingWindow: 3,
            orderCost: 50,
            carryingCostRate: 0.2,
          },
        },
        suppliers: {
          create: [
            {
              supplierId: primarySupplier.id,
              leadTimeDays: primarySupplier.id === supplierNb.id ? 21 : 14,
              moq: 50,
              price: entry.cost,
              isPrimary: true,
            },
            {
              supplierId: supplierGz.id,
              leadTimeDays: 10,
              moq: 20,
              price: Math.round(entry.cost * 1.08),
              isPrimary: false,
            },
          ],
        },
        groups: { create: [{ groupId: groups[entry.group].id }, { groupId: configGroup.id }] },
        demands: {
          create: history.map((row, index) => ({
            periodStart: new Date(`${row.periodStart}T00:00:00.000Z`),
            actualDemand: row.demand,
            salesQty: row.demand,
            stockoutFlag: entry.stockoutAt === index,
            oneTimeFlag: entry.oneTimeAt === index,
          })),
        },
      },
    });
    itemBySku.set(entry.sku, { id: item.id, cost: entry.cost, onHand: entry.onHand });

    await prisma.stockDocument.create({
      data: {
        docNo: `IN-QC-${entry.sku}`,
        type: "inbound",
        source: "manual",
        warehouseId: whMain.id,
        note: "2026 秋冬期初盘点入库",
        createdById: admin.id,
        createdAt: daysAgo(40),
        lines: { create: { itemId: item.id, qty: entry.onHand, price: entry.cost, unitCost: entry.cost } },
        transactions: {
          create: { itemId: item.id, warehouseId: whMain.id, qtyDelta: entry.onHand, onHandAfter: entry.onHand },
        },
      },
    });
    await prisma.inventoryBalance.create({
      data: { warehouseId: whMain.id, itemId: item.id, onHand: entry.onHand },
    });
    await prisma.metadataValue.createMany({
      data: [
        { fieldId: fields.color.id, itemId: item.id, value: entry.color },
        { fieldId: fields.size.id, itemId: item.id, value: entry.size },
        { fieldId: fields.brand.id, itemId: item.id, value: brand },
      ],
    });
    const photos = productPhotos(entry.sku, entry.name, entry.group, entry.color);
    await prisma.itemImage.createMany({
      data: photos.map((url, index) => ({ itemId: item.id, url, sortOrder: index })),
    });

    const usable = history.filter((_, index) => entry.stockoutAt !== index && entry.oneTimeAt !== index);
    const seasonal: Record<number, number> = {};
    for (let week = 1; week <= 53; week += 1) seasonal[week] = 1;
    const result = planItem({
      history: usable,
      horizon: 8,
      interval: "week",
      method: "eight_step",
      alpha: 0.3,
      beta: 0.4,
      movingWindow: 3,
      seasonal,
      events: {},
      serviceLevel,
      leadTimeDays: 7,
      orderCycleDays: 28,
      orderCost: 50,
      unitCost: entry.cost,
      carryingCostRate: 0.2,
    });
    await prisma.forecastRun.create({
      data: {
        itemId: item.id,
        method: "eight_step",
        points: {
          create: result.points.map((row) => ({
            periodStart: new Date(`${row.periodStart}T00:00:00.000Z`),
            isFuture: row.isFuture,
            actualD: row.actualD,
            n: row.n,
            b: row.b,
            g: row.g,
            t: row.t,
            a: row.a,
            s: row.s,
            e: row.e,
            f: row.f,
            errorPct: row.errorPct,
          })),
        },
        snapshot: {
          create: {
            itemId: item.id,
            sigma: result.sigma,
            serviceLevel: result.serviceLevel,
            asl: result.asl,
            z: result.z,
            safetyStock: result.safetyStock,
            leadTimeDemand: result.leadTimeDemand,
            reorderPoint: result.reorderPoint,
            annualDemand: result.annualDemand,
            orderCost: result.orderCost,
            carryingCost: result.carryingCost,
            eoq: result.eoq,
          },
        },
      },
    });
  }

  const tee = itemBySku.get("TEE-White")!;
  const teeBlack = itemBySku.get("TEE-Black")!;
  const shirt = itemBySku.get("SHIRT-Blue")!;
  const jean = itemBySku.get("JEAN-Blue")!;
  const scarf = itemBySku.get("SCARF-Camel")!;
  const cap = itemBySku.get("CAP-Black")!;

  const demoLocations = await prisma.warehouseLocation.findMany({
    where: { warehouseId: whMain.id, code: { not: "DEFAULT" } },
    orderBy: { code: "asc" },
    take: 18,
  });
  const defaultLoc = await prisma.warehouseLocation.findUnique({
    where: { warehouseId_code: { warehouseId: whMain.id, code: "DEFAULT" } },
  });
  const openingBalances = await prisma.inventoryBalance.findMany({ where: { warehouseId: whMain.id } });
  let locIndex = 0;
  for (const bal of openingBalances) {
    const loc = demoLocations[locIndex % Math.max(demoLocations.length, 1)] ?? defaultLoc;
    locIndex += 1;
    if (!loc) continue;
    await prisma.inventoryLocationBalance.create({
      data: {
        warehouseId: whMain.id,
        locationId: loc.id,
        itemId: bal.itemId,
        onHand: bal.onHand,
      },
    });
  }

  // 调拨：浦东 → 嘉定
  const transferQty = 40;
  await prisma.transferOrder.create({
    data: {
      docNo: "TO-20261128-001",
      fromWarehouseId: whMain.id,
      toWarehouseId: whJd.id,
      status: "posted",
      note: "嘉定门店补货：重磅短袖云白",
      createdAt: daysAgo(12),
      lines: { create: [{ itemId: tee.id, qty: transferQty }] },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: tee.id } },
    data: { onHand: { decrement: transferQty } },
  });
  const teeMainLoc = await prisma.inventoryLocationBalance.findFirst({
    where: { warehouseId: whMain.id, itemId: tee.id },
  });
  if (teeMainLoc) {
    await prisma.inventoryLocationBalance.update({
      where: { id: teeMainLoc.id },
      data: { onHand: { decrement: transferQty } },
    });
  }
  await prisma.inventoryBalance.create({
    data: { warehouseId: whJd.id, itemId: tee.id, onHand: transferQty },
  });
  const jdDefault = await prisma.warehouseLocation.findUnique({
    where: { warehouseId_code: { warehouseId: whJd.id, code: "DEFAULT" } },
  });
  if (jdDefault) {
    await prisma.inventoryLocationBalance.create({
      data: { warehouseId: whJd.id, locationId: jdDefault.id, itemId: tee.id, onHand: transferQty },
    });
  }
  await prisma.inventoryBalance.create({
    data: { warehouseId: whHz.id, itemId: cap.id, onHand: 20 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: cap.id } },
    data: { onHand: { decrement: 20 } },
  });
  const capMainLoc = await prisma.inventoryLocationBalance.findFirst({
    where: { warehouseId: whMain.id, itemId: cap.id },
  });
  if (capMainLoc) {
    await prisma.inventoryLocationBalance.update({
      where: { id: capMainLoc.id },
      data: { onHand: { decrement: 20 } },
    });
  }
  const hzDefault = await prisma.warehouseLocation.findUnique({
    where: { warehouseId_code: { warehouseId: whHz.id, code: "DEFAULT" } },
  });
  if (hzDefault) {
    await prisma.inventoryLocationBalance.create({
      data: { warehouseId: whHz.id, locationId: hzDefault.id, itemId: cap.id, onHand: 20 },
    });
  }

  // 采购单
  await prisma.purchaseOrder.create({
    data: {
      docNo: "PO-20261201-001",
      supplierId: supplierSu.id,
      warehouseId: whMain.id,
      status: "partial",
      note: "秋冬补货：短袖与衬衫，已部分到货",
      createdById: admin.id,
      createdAt: daysAgo(6),
      lines: {
        create: [
          { itemId: tee.id, qty: 200, receivedQty: 80, price: tee.cost, taxRate: 0.13 },
          { itemId: shirt.id, qty: 80, receivedQty: 0, price: shirt.cost, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: tee.id } },
    data: { inTransit: 120 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: shirt.id } },
    data: { inTransit: 80 },
  });

  await prisma.purchaseOrder.create({
    data: {
      docNo: "PO-20261203-002",
      supplierId: supplierNb.id,
      warehouseId: whMain.id,
      status: "confirmed",
      note: "围巾帽饰备货，待收货",
      createdById: admin.id,
      createdAt: daysAgo(4),
      lines: {
        create: [
          { itemId: scarf.id, qty: 60, receivedQty: 0, price: scarf.cost, taxRate: 0.13 },
          { itemId: cap.id, qty: 120, receivedQty: 0, price: cap.cost, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: scarf.id } },
    data: { inTransit: 60 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: cap.id } },
    data: { inTransit: 120 },
  });

  await prisma.purchaseOrder.create({
    data: {
      docNo: "PO-20261205-003",
      supplierId: supplierGz.id,
      warehouseId: whHz.id,
      status: "draft",
      note: "电商仓辅料加急草稿，未确认",
      createdById: admin.id,
      createdAt: daysAgo(1),
      lines: {
        create: [{ itemId: teeBlack.id, qty: 50, receivedQty: 0, price: Math.round(teeBlack.cost * 1.08), taxRate: 0.13 }],
      },
    },
  });

  // 销售单
  await prisma.salesOrder.create({
    data: {
      docNo: "SO-20261202-001",
      customerId: cusCredit.id,
      warehouseId: whMain.id,
      status: "partial",
      note: "优衣仓连锁冬季铺货，已部分发运",
      createdById: admin.id,
      createdAt: daysAgo(5),
      lines: {
        create: [
          { itemId: tee.id, qty: 60, shippedQty: 20, price: 79, taxRate: 0.13 },
          { itemId: jean.id, qty: 40, shippedQty: 0, price: 299, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: tee.id } },
    data: { allocated: 40 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: jean.id } },
    data: { allocated: 40 },
  });

  await prisma.salesOrder.create({
    data: {
      docNo: "SO-20261204-002",
      customerId: cusDept.id,
      warehouseId: whMain.id,
      status: "confirmed",
      note: "静安百货专柜补单，待拣货出库",
      createdById: admin.id,
      createdAt: daysAgo(3),
      lines: {
        create: [
          { itemId: scarf.id, qty: 15, shippedQty: 0, price: 399, taxRate: 0.13 },
          { itemId: shirt.id, qty: 25, shippedQty: 0, price: 189, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: scarf.id } },
    data: { allocated: 15 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: shirt.id } },
    data: { allocated: 25 },
  });

  await prisma.salesOrder.create({
    data: {
      docNo: "SO-20261206-003",
      customerId: cusCash.id,
      warehouseId: whHz.id,
      status: "draft",
      note: "直播场次备货草稿",
      createdById: admin.id,
      createdAt: daysAgo(0),
      lines: {
        create: [{ itemId: cap.id, qty: 30, shippedQty: 0, price: 99, taxRate: 0.13 }],
      },
    },
  });

  await prisma.salesOrder.create({
    data: {
      docNo: "SO-20261120-004",
      customerId: cusNj.id,
      warehouseId: whMain.id,
      status: "shipped",
      note: "南京奥莱周末大促，已全部发货",
      createdById: admin.id,
      createdAt: daysAgo(17),
      lines: {
        create: [
          { itemId: teeBlack.id, qty: 30, shippedQty: 30, price: 79, taxRate: 0.13 },
          { itemId: jean.id, qty: 20, shippedQty: 20, price: 299, taxRate: 0.13 },
        ],
      },
    },
  });

  // 采购收货单据（用于发票 / 采购退货）
  const receiptDoc = await prisma.stockDocument.create({
    data: {
      docNo: "IN-PO-20261125-001",
      type: "inbound",
      source: "manual",
      sourceType: "purchase_receipt",
      warehouseId: whMain.id,
      note: "苏纺到货：云白短袖首批",
      createdById: admin.id,
      createdAt: daysAgo(14),
      lines: {
        create: {
          itemId: tee.id,
          qty: 80,
          price: tee.cost,
          unitCost: tee.cost,
          taxRate: 0.13,
          invoicedQty: 80,
          returnedQty: 8,
        },
      },
      transactions: {
        create: {
          itemId: tee.id,
          warehouseId: whMain.id,
          qtyDelta: 80,
          onHandAfter: tee.onHand - transferQty + 80,
        },
      },
    },
    include: { lines: true },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: tee.id } },
    data: { onHand: { increment: 80 } },
  });

  const receiptLine = receiptDoc.lines[0];
  await prisma.stockReturn.create({
    data: {
      docNo: "PR-20261127-001",
      kind: "purchase",
      stockDocumentId: receiptDoc.id,
      note: "色差次品退回苏纺，已扣减库存",
      createdAt: daysAgo(12),
      lines: { create: [{ stockLineId: receiptLine.id, qty: 8, price: tee.cost }] },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: tee.id } },
    data: { onHand: { decrement: 8 } },
  });

  const purchaseInvoice = await prisma.purchaseInvoice.create({
    data: {
      docNo: "PI-20261126-001",
      supplierId: supplierSu.id,
      invoiceDate: daysAgo(13),
      dueDate: daysAgo(-17),
      subtotal: 80 * tee.cost,
      tax: Math.round(80 * tee.cost * 0.13 * 100) / 100,
      total: Math.round(80 * tee.cost * 1.13 * 100) / 100,
      paid: 2000,
      status: "partial",
      lines: {
        create: [{ stockLineId: receiptLine.id, qty: 80, price: tee.cost, taxRate: 0.13 }],
      },
    },
  });
  await prisma.supplierPayment.create({
    data: {
      docNo: "SP-20261201-001",
      supplierId: supplierSu.id,
      payDate: daysAgo(6),
      amount: 2000,
      note: "苏纺货款首笔电汇",
      allocations: { create: [{ invoiceId: purchaseInvoice.id, amount: 2000 }] },
    },
  });

  // 销售出库单据（用于发票 / 销售退货）
  const shipDoc = await prisma.stockDocument.create({
    data: {
      docNo: "OUT-SO-20261120-001",
      type: "outbound",
      source: "manual",
      sourceType: "sales_delivery",
      warehouseId: whMain.id,
      note: "南京奥莱大促出库",
      createdById: admin.id,
      createdAt: daysAgo(17),
      lines: {
        create: [
          {
            itemId: teeBlack.id,
            qty: 30,
            price: 79,
            unitCost: teeBlack.cost,
            taxRate: 0.13,
            invoicedQty: 30,
            returnedQty: 4,
          },
          {
            itemId: jean.id,
            qty: 20,
            price: 299,
            unitCost: jean.cost,
            taxRate: 0.13,
            invoicedQty: 20,
            returnedQty: 0,
          },
        ],
      },
      transactions: {
        create: [
          {
            itemId: teeBlack.id,
            warehouseId: whMain.id,
            qtyDelta: -30,
            onHandAfter: teeBlack.onHand - 30,
          },
          {
            itemId: jean.id,
            warehouseId: whMain.id,
            qtyDelta: -20,
            onHandAfter: jean.onHand - 20,
          },
        ],
      },
    },
    include: { lines: true },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: teeBlack.id } },
    data: { onHand: { decrement: 30 } },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: jean.id } },
    data: { onHand: { decrement: 20 } },
  });

  const shipTeeLine = shipDoc.lines.find((l) => l.itemId === teeBlack.id)!;
  const shipJeanLine = shipDoc.lines.find((l) => l.itemId === jean.id)!;

  await prisma.stockReturn.create({
    data: {
      docNo: "SR-20261122-001",
      kind: "sales",
      stockDocumentId: shipDoc.id,
      note: "顾客尺码不合退回 4 件短袖，已重新入库",
      createdAt: daysAgo(15),
      lines: { create: [{ stockLineId: shipTeeLine.id, qty: 4, price: 79 }] },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: whMain.id, itemId: teeBlack.id } },
    data: { onHand: { increment: 4 } },
  });

  const salesSubtotal = 30 * 79 + 20 * 299;
  const salesTax = Math.round(salesSubtotal * 0.13 * 100) / 100;
  const salesTotal = Math.round((salesSubtotal + salesTax) * 100) / 100;
  const salesInvoice = await prisma.salesInvoice.create({
    data: {
      docNo: "SI-20261121-001",
      customerId: cusNj.id,
      invoiceDate: daysAgo(16),
      dueDate: daysAgo(-14),
      subtotal: salesSubtotal,
      tax: salesTax,
      total: salesTotal,
      paid: 3000,
      status: "partial",
      lines: {
        create: [
          { stockLineId: shipTeeLine.id, qty: 30, price: 79, taxRate: 0.13 },
          { stockLineId: shipJeanLine.id, qty: 20, price: 299, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.customerReceipt.create({
    data: {
      docNo: "CR-20261128-001",
      customerId: cusNj.id,
      receiptDate: daysAgo(9),
      amount: 3000,
      note: "南京奥莱回款（银行转账）",
      allocations: { create: [{ invoiceId: salesInvoice.id, amount: 3000 }] },
    },
  });

  const cash = await prisma.glAccount.findUniqueOrThrow({ where: { code: "1002" } });
  const ap = await prisma.glAccount.findUniqueOrThrow({ where: { code: "2202" } });
  const ar = await prisma.glAccount.findUniqueOrThrow({ where: { code: "1122" } });
  const inv = await prisma.glAccount.findUniqueOrThrow({ where: { code: "1405" } });
  const income = await prisma.glAccount.findUniqueOrThrow({ where: { code: "6001" } });
  const cogs = await prisma.glAccount.findUniqueOrThrow({ where: { code: "6401" } });
  const taxAcc = await prisma.glAccount.findUniqueOrThrow({ where: { code: "2221" } });

  const dPurchaseInv = daysAgo(13);
  const dPay = daysAgo(6);
  const dSalesInv = daysAgo(16);
  const dReceipt = daysAgo(9);

  await prisma.journalEntry.create({
    data: {
      docNo: "JV-20261126-001",
      entryDate: dPurchaseInv,
      sourceType: "purchase_invoice",
      sourceId: purchaseInvoice.id,
      memo: "采购发票：苏纺云白短袖首批",
      periodId: periodFor(dPurchaseInv),
      lines: {
        create: [
          { accountId: inv.id, debit: Number(purchaseInvoice.subtotal), credit: 0 },
          { accountId: taxAcc.id, debit: Number(purchaseInvoice.tax), credit: 0 },
          { accountId: ap.id, debit: 0, credit: Number(purchaseInvoice.total) },
        ],
      },
    },
  });
  await prisma.journalEntry.create({
    data: {
      docNo: "JV-20261201-002",
      entryDate: dPay,
      sourceType: "supplier_payment",
      sourceId: "SP-20261201-001",
      memo: "支付苏纺货款 2000 元",
      periodId: periodFor(dPay),
      lines: {
        create: [
          { accountId: ap.id, debit: 2000, credit: 0 },
          { accountId: cash.id, debit: 0, credit: 2000 },
        ],
      },
    },
  });
  await prisma.journalEntry.create({
    data: {
      docNo: "JV-20261121-003",
      entryDate: dSalesInv,
      sourceType: "sales_invoice",
      sourceId: salesInvoice.id,
      memo: "销售发票：南京奥莱大促",
      periodId: periodFor(dSalesInv),
      lines: {
        create: [
          { accountId: ar.id, debit: salesTotal, credit: 0 },
          { accountId: income.id, debit: 0, credit: salesSubtotal },
          { accountId: taxAcc.id, debit: 0, credit: salesTax },
        ],
      },
    },
  });
  const cogsAmt = 30 * teeBlack.cost + 20 * jean.cost;
  await prisma.journalEntry.create({
    data: {
      docNo: "JV-20261121-004",
      entryDate: dSalesInv,
      sourceType: "sales_cogs",
      sourceId: `${salesInvoice.id}-cogs`,
      memo: "结转南京奥莱出库成本",
      periodId: periodFor(dSalesInv),
      lines: {
        create: [
          { accountId: cogs.id, debit: cogsAmt, credit: 0 },
          { accountId: inv.id, debit: 0, credit: cogsAmt },
        ],
      },
    },
  });
  await prisma.journalEntry.create({
    data: {
      docNo: "JV-20261128-005",
      entryDate: dReceipt,
      sourceType: "customer_receipt",
      sourceId: "CR-20261128-001",
      memo: "收到南京奥莱回款 3000 元",
      periodId: periodFor(dReceipt),
      lines: {
        create: [
          { accountId: cash.id, debit: 3000, credit: 0 },
          { accountId: ar.id, debit: 0, credit: 3000 },
        ],
      },
    },
  });

  console.log(
    JSON.stringify(
      {
        warehouses: [whMain.code, whJd.code, whHz.code],
        products: productByCode.size,
        items: catalog.length,
        suppliers: 3,
        customers: 4,
      },
      null,
      2,
    ),
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
