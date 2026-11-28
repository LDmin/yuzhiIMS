import { App, Button, Card, Empty, Space, Statistic, Table, Tag, Typography } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isAdminRole } from "@yuzhi/shared";
import * as echarts from "echarts";
import { api, currentUser, qty } from "../api";

interface Suggestion {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  onHand: number;
  inTransit: number;
  reorderPoint: number | null;
  eoq: number | null;
  gap: number;
}

interface Dashboard {
  generatedAt: string;
  scope: {
    query: boolean;
    inbound: boolean;
    outbound: boolean;
    adjust: boolean;
    admin: boolean;
    superAdmin: boolean;
  };
  stock: {
    skuCount: number;
    onHandValue: number;
    inTransitValue: number;
    belowReorder: number;
    zeroStock: number;
    unplanned: number;
    health: Array<{ key: string; label: string; count: number }>;
    abc: Array<{ abcClass: string; count: number; value: number }>;
    top: Array<{ sku: string; name: string; value: number }>;
    methods: Array<{ method: string; label: string; count: number }>;
    demand: Array<{ label: string; demand: number }>;
    suggestions: Suggestion[];
  } | null;
  movement: {
    todayInbound: number;
    todayOutbound: number;
    todayInboundDocs: number;
    todayOutboundDocs: number;
    todayAdjustDocs: number;
    periodInbound: number;
    periodOutbound: number;
    periodInboundDocs: number;
    periodOutboundDocs: number;
    trend: Array<{ label: string; inboundQty?: number; outboundQty?: number; adjustQty?: number }>;
    sources: Array<{ source: string; label: string; count: number }>;
    operators: Array<{ name: string; count: number }>;
  };
  ai: { conversations: number; documents: number } | null;
  people: { total: number; enabled: number; bars: Array<{ name: string; count: number }> } | null;
  feed: FeedItem[];
}

interface FeedItem {
  id: string;
  docNo: string;
  type: "inbound" | "outbound" | "adjust";
  source: "manual" | "ai";
  createdAt: string;
  createdBy: string;
  qty: number;
  lines: Array<{ itemId: string; sku: string; name: string; qty: number }>;
}

interface Slice {
  name: string;
  value: number;
  color: string;
  text?: string;
}

interface Series {
  key: string;
  name: string;
  color: string;
}

const typeLabels = { inbound: "入库", outbound: "出库", adjust: "调整" };
const typeColors = { inbound: "green", outbound: "orange", adjust: "blue" };
const healthColor: Record<string, string> = { ok: "#1f6b4a", low: "#c4a46a", zero: "#c45c26" };

/**
 * 按权限展示库存图表、出入库趋势和实时单据。
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const user = currentUser();
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string> | null>(null);
  const freshTimer = useRef<number | null>(null);
  const admin = isAdminRole(user?.role ?? "viewer");

  /**
   * 拉取总览。轮询时不打开整页加载状态。
   * @param silent 为 true 时不切换 loading
   */
  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const next = await api<Dashboard>("/api/inventory/dashboard");
        const ids = next.feed.map((item) => item.id);
        if (seen.current) {
          const added = ids.filter((id) => !seen.current?.has(id));
          if (added.length) {
            setFresh(new Set(added));
            if (freshTimer.current) window.clearTimeout(freshTimer.current);
            freshTimer.current = window.setTimeout(() => setFresh(new Set()), 2600);
          }
        }
        seen.current = new Set(ids);
        setData(next);
        setFailed(false);
      } catch (error) {
        if (!silent) {
          setFailed(true);
          message.error(error instanceof Error ? error.message : "加载失败");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [message],
  );

  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(true);
    }, 8000);
    return () => {
      window.clearInterval(timer);
      if (freshTimer.current) window.clearTimeout(freshTimer.current);
    };
  }, [load]);

  if (!data) {
    return failed ? (
      <Card>
        <Empty description="总览加载失败">
          <Button onClick={() => void load(false)}>重试</Button>
        </Empty>
      </Card>
    ) : (
      <Card loading />
    );
  }

  const { scope, stock, movement } = data;
  const showMovement = scope.inbound || scope.outbound || scope.adjust;
  const trendSeries: Series[] = [
    ...(scope.inbound ? [{ key: "inboundQty", name: "入库", color: "#1f6b4a" }] : []),
    ...(scope.outbound ? [{ key: "outboundQty", name: "出库", color: "#c47b4a" }] : []),
    ...(scope.adjust ? [{ key: "adjustQty", name: "调整", color: "#3d6ea8" }] : []),
  ];
  const grants = [
    scope.query ? "查询" : null,
    scope.inbound ? "入库" : null,
    scope.outbound ? "出库" : null,
    scope.adjust ? "调整" : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <>
      <div className="mb-4 flex flex-col items-stretch gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="mb-1.5 text-[22px] font-semibold">{hello(user?.displayName ?? "同事")}</h2>
          <p className="m-0 flex items-center gap-2 text-muted">
            <span className="inline-block size-2 shrink-0 animate-[live-pulse_1.8s_infinite] rounded-full bg-moss shadow-[0_0_0_0_rgb(31_107_74/0.55)]" />
            <span>
              {scope.superAdmin ? "超级管理员" : scope.admin ? "管理员" : "成员"}
              {" · "}
              {grants.join("、") || "暂无业务权限"}
              {" · "}
              <Since iso={data.generatedAt} />
            </span>
          </p>
        </div>
        <Space>
          <Button onClick={() => void load(false)} loading={loading}>
            刷新
          </Button>
          {admin ? (
            <Button
              type="primary"
              onClick={async () => {
                setLoading(true);
                try {
                  await api("/api/planning/run-all", { method: "POST" });
                  message.success("已按当前策略重算全部物料");
                  await load(false);
                } catch (error) {
                  message.error(error instanceof Error ? error.message : "重算失败");
                  setLoading(false);
                }
              }}
            >
              全部重算
            </Button>
          ) : null}
        </Space>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stock ? (
          <>
            <Card>
              <Statistic title="物料数" value={stock.skuCount} />
            </Card>
            <Card>
              <Statistic title="库存金额" value={stock.onHandValue} precision={0} prefix="¥" />
            </Card>
            <Card>
              <Statistic
                title="低于再订货点"
                value={stock.belowReorder}
                valueStyle={stock.belowReorder > 0 ? { color: "#c45c26" } : undefined}
              />
            </Card>
            <Card>
              <Statistic title="在途金额" value={stock.inTransitValue} precision={0} prefix="¥" />
            </Card>
            <Card>
              <Statistic title="零库存" value={stock.zeroStock} />
            </Card>
          </>
        ) : null}
        {scope.inbound ? (
          <Card>
            <Statistic title="今日入库" value={movement.todayInbound} suffix={`/ ${movement.todayInboundDocs} 单`} />
          </Card>
        ) : null}
        {scope.outbound ? (
          <Card>
            <Statistic title="今日出库" value={movement.todayOutbound} suffix={`/ ${movement.todayOutboundDocs} 单`} />
          </Card>
        ) : null}
        {scope.adjust ? (
          <Card>
            <Statistic title="今日调整" value={movement.todayAdjustDocs} suffix="单" />
          </Card>
        ) : null}
        {scope.inbound ? (
          <Card>
            <Statistic title="近 14 日入库" value={movement.periodInbound} suffix={`/ ${movement.periodInboundDocs} 单`} />
          </Card>
        ) : null}
        {scope.outbound ? (
          <Card>
            <Statistic title="近 14 日出库" value={movement.periodOutbound} suffix={`/ ${movement.periodOutboundDocs} 单`} />
          </Card>
        ) : null}
        {data.ai ? (
          <Card>
            <Statistic title="近 7 日 AI 对话" value={data.ai.conversations} suffix={`/ ${data.ai.documents} 张单据`} />
          </Card>
        ) : null}
        {data.people ? (
          <Card>
            <Statistic title="在岗成员" value={data.people.enabled} suffix={`/ ${data.people.total} 人`} />
          </Card>
        ) : null}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {showMovement ? (
          <Card title="近 14 日出入库">
            <TrendChart points={movement.trend} series={trendSeries} />
          </Card>
        ) : null}
        {stock ? (
          <Card title="库存健康">
            <Donut
              rows={stock.health.map((row) => ({
                name: row.label,
                value: row.count,
                color: healthColor[row.key] ?? "#8aa399",
                text: `${row.count} 个`,
              }))}
              emptyText="还没有物料"
            />
          </Card>
        ) : null}
        {stock ? (
          <Card title="库存金额最高">
            <RankBars
              rows={stock.top.map((item) => ({ label: item.sku, hint: item.name, value: item.value, text: money(item.value) }))}
              emptyText="还没有库存金额"
            />
          </Card>
        ) : null}
        {stock ? (
          <Card title="近 12 期需求">
            <TrendChart points={stock.demand} series={[{ key: "demand", name: "需求", color: "#1f6b4a" }]} emptyText="还没有需求记录" />
          </Card>
        ) : null}
        {data.people ? (
          <Card title="成员权限">
            <Columns rows={data.people.bars.map((row) => ({ label: row.name, value: row.count }))} />
          </Card>
        ) : null}
      </div>

      <div className={stock ? "grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(280px,420px)_minmax(0,1fr)]" : "grid grid-cols-1 items-start gap-3"}>
        <Card title="实时动态" extra={<Typography.Text type="secondary">每 8 秒刷新</Typography.Text>}>
          <LiveFeed items={data.feed} fresh={fresh} loading={loading} onOpen={(itemId) => navigate(`/items/${itemId}`)} />
        </Card>
        {stock ? (
          <Card title="需要补货">
            <Table
              rowKey="id"
              loading={loading}
              dataSource={stock.suggestions}
              pagination={false}
              scroll={{ x: "max-content", y: 420 }}
              locale={{ emptyText: "没有低于再订货点的物料" }}
              onRow={(row) => ({ onClick: () => navigate(`/items/${row.id}`), style: { cursor: "pointer" } })}
              columns={[
                { title: "SKU", dataIndex: "sku" },
                { title: "名称", dataIndex: "name" },
                { title: "分类", dataIndex: "abcClass", width: 72, render: (value: string) => <Tag>{value}</Tag> },
                { title: "现存", dataIndex: "onHand", render: (value: number) => qty(value) },
                { title: "在途", dataIndex: "inTransit", render: (value: number) => qty(value) },
                { title: "再订货点", dataIndex: "reorderPoint", render: (value: number | null) => qty(value) },
                { title: "缺口", dataIndex: "gap", render: (value: number) => qty(value) },
                { title: "建议订货量", dataIndex: "eoq", render: (value: number | null) => qty(value) },
              ]}
            />
          </Card>
        ) : null}
      </div>
    </>
  );
}

/**
 * 环形图，旁边列出各项数值。
 * @param rows 名称、数值和颜色
 * @param emptyText 没有数值时的说明
 */
function Donut(props: { rows: Slice[]; emptyText: string }) {
  const total = props.rows.reduce((sum, row) => sum + row.value, 0);
  if (total <= 0) return <div className="py-7 text-center text-muted">{props.emptyText}</div>;
  const option: echarts.EChartsOption = {
    tooltip: {
      trigger: "item",
      ...tip,
      formatter: (raw) => {
        const item = raw as { name?: string };
        const row = props.rows.find((entry) => entry.name === item.name);
        return `${item.name ?? ""}<br/>${row?.text ?? qty(row?.value, 0)}`;
      },
    },
    series: [
      {
        type: "pie",
        radius: ["58%", "78%"],
        center: ["50%", "50%"],
        label: { show: false },
        data: props.rows.map((row) => ({ name: row.name, value: row.value, itemStyle: { color: row.color } })),
      },
    ],
  };
  return (
    <div className="grid grid-cols-1 items-center sm:grid-cols-[minmax(0,1fr)_148px]">
      <EChart className="relative h-[220px]" option={option} />
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {props.rows.map((row) => (
          <li key={row.name} className="grid grid-cols-[10px_1fr_auto] items-center gap-2 text-[13px] text-muted">
            <i className="size-2.5 rounded-sm" style={{ background: row.color }} />
            <span>{row.name}</span>
            <strong className="font-semibold text-ink">{row.text ?? qty(row.value, 0)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 折线面积图。鼠标移到某一天时显示当天各项数量。
 * @param points 横轴和各序列数值
 * @param series 要画的线
 * @param emptyText 没有点时的说明
 */
function TrendChart(props: { points: Array<Record<string, string | number | undefined>>; series: Series[]; emptyText?: string }) {
  if (!props.points.length || !props.series.length) return <div className="py-7 text-center text-muted">{props.emptyText ?? "暂无数据"}</div>;
  const option: echarts.EChartsOption = {
    color: props.series.map((item) => item.color),
    tooltip: { trigger: "axis", ...tip, valueFormatter: (value) => qty(asNumber(value)) },
    legend: { bottom: 0, icon: "roundRect", textStyle: { color: "#5c675f", fontSize: 12 } },
    grid: { left: 48, right: 16, top: 16, bottom: 48 },
    xAxis: {
      type: "category",
      data: props.points.map((point) => String(point.label ?? "")),
      axisLabel: { color: "#5c675f", fontSize: 11 },
      axisLine: { lineStyle: { color: "#efeae2" } },
      axisTick: { show: false },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#5c675f", fontSize: 11, formatter: (value: number) => compact(value) },
      splitLine: { lineStyle: { color: "#efeae2" } },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: props.series.map((item) => ({
      name: item.name,
      type: "line",
      smooth: true,
      showSymbol: false,
      data: props.points.map((point) => asNumber(point[item.key])),
      areaStyle: { opacity: 0.16 },
      lineStyle: { width: 2 },
    })),
  };
  return <EChart option={option} />;
}

/**
 * 横向比例条，用来比较金额。
 * @param rows 标签和数值
 * @param emptyText 没有数据时的说明
 */
function RankBars(props: { rows: Array<{ label: string; hint: string; value: number; text: string }>; emptyText: string }) {
  const max = Math.max(0, ...props.rows.map((row) => row.value));
  if (max <= 0) return <div className="py-7 text-center text-muted">{props.emptyText}</div>;
  const option: echarts.EChartsOption = {
    tooltip: {
      trigger: "axis",
      ...tip,
      formatter: (raw) => {
        const item = (Array.isArray(raw) ? raw[0] : raw) as { name?: string; value?: number };
        const row = props.rows.find((entry) => entry.label === item.name);
        return `${row?.hint ?? item.name}<br/>${row?.text ?? money(asNumber(item.value))}`;
      },
    },
    grid: { left: 88, right: 16, top: 8, bottom: 24 },
    xAxis: {
      type: "value",
      axisLabel: { color: "#5c675f", fontSize: 11, formatter: (value: number) => compact(value) },
      splitLine: { lineStyle: { color: "#efeae2" } },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: props.rows.map((row) => row.label),
      axisLabel: { color: "#5c675f", fontSize: 11 },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        type: "bar",
        data: props.rows.map((row) => row.value),
        barWidth: 14,
        itemStyle: { color: "#1f6b4a", borderRadius: [0, 6, 6, 0] },
      },
    ],
  };
  return <EChart option={option} />;
}

/**
 * 纵向柱，用来比较人数或单据数。
 * @param rows 标签和数值
 */
function Columns(props: { rows: Array<{ label: string; value: number }> }) {
  const option: echarts.EChartsOption = {
    tooltip: { trigger: "axis", ...tip, valueFormatter: (value) => qty(asNumber(value), 0) },
    grid: { left: 36, right: 12, top: 16, bottom: 28 },
    xAxis: {
      type: "category",
      data: props.rows.map((row) => row.label),
      axisLabel: { color: "#5c675f", fontSize: 11 },
      axisLine: { lineStyle: { color: "#efeae2" } },
      axisTick: { show: false },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: { color: "#5c675f", fontSize: 11 },
      splitLine: { lineStyle: { color: "#efeae2" } },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        type: "bar",
        data: props.rows.map((row) => row.value),
        barWidth: 28,
        itemStyle: { color: "#1f6b4a", borderRadius: [6, 6, 0, 0] },
      },
    ],
  };
  return <EChart option={option} />;
}

const tip = {
  backgroundColor: "#fff",
  borderWidth: 0,
  extraCssText: "border-radius:8px;box-shadow:0 8px 24px rgba(28,36,48,0.12)",
};

/**
 * 挂载一个 ECharts 实例，容器尺寸变化时自动重绘。
 * @param option 图表配置
 */
function EChart(props: { option: echarts.EChartsOption; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const instance = echarts.init(node);
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(node);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    chart.current?.setOption(props.option, true);
  }, [props.option]);
  return <div ref={host} className={props.className ?? "relative h-60"} />;
}

/**
 * 最近单据。时间每秒刷新，新单据会闪一下。
 * @param items 单据
 * @param fresh 本轮新出现的单据
 * @param onOpen 打开物料
 */
function LiveFeed(props: { items: FeedItem[]; fresh: Set<string>; loading: boolean; onOpen: (itemId: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!props.items.length) return <div className="py-7 text-center text-muted">{props.loading ? "正在加载…" : "还没有你能查看的单据"}</div>;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {props.items.map((item) => (
        <li
          key={item.id}
          className={`grid cursor-pointer grid-cols-1 items-center gap-2 rounded-lg bg-cream px-2.5 py-2 sm:grid-cols-[88px_auto_auto_minmax(0,1fr)_auto] sm:gap-2.5 ${props.fresh.has(item.id) ? "animate-[live-flash_1.4s_ease]" : ""}`}
          onClick={() => {
            const itemId = item.lines[0]?.itemId;
            if (itemId) props.onOpen(itemId);
          }}
        >
          <span>{ago(item.createdAt, now)}</span>
          <Tag color={typeColors[item.type]}>{typeLabels[item.type]}</Tag>
          <strong>{item.qty > 0 ? `+${qty(item.qty)}` : qty(item.qty)}</strong>
          <em className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap not-italic text-muted">{item.lines.map((line) => `${line.sku} ${line.name}`).join("、")}</em>
          <span>{item.source === "ai" ? "AI" : item.createdBy}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 显示距离上次同步过了多久。
 * @param iso 服务端生成时间
 */
function Since(props: { iso: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <>{ago(props.iso, now)}同步</>;
}

/**
 * 按当前小时取问候语。
 * @param name 显示名
 * @returns 问候
 */
function hello(name: string) {
  const hour = new Date().getHours();
  const prefix = hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好";
  return `${prefix}，${name}`;
}

/**
 * 把时间收成相对说法。
 * @param iso ISO 时间
 * @param now 当前毫秒
 * @returns 刚刚、几秒前或几天前
 */
function ago(iso: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 10) return "刚刚";
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

/**
 * 把坐标轴上的大数收成万。
 * @param value 数值
 * @returns 短文本
 */
function compact(value: number) {
  if (Math.abs(value) >= 10000) return `${Math.round(value / 1000) / 10}万`;
  return `${Math.round(value)}`;
}

/**
 * 把金额格式化成人民币整数。
 * @param value 金额
 * @returns 带人民币符号的文本
 */
function money(value: number) {
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}

/**
 * 把图表里的值收成有限数字。
 * @param value 原始值
 * @returns 数字
 */
function asNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
