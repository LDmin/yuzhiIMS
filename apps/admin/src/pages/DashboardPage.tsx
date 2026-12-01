import { App, Button, Card, Empty, Space, Statistic, Table, Tag, Typography } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isAdminRole, type MessageVars } from "@yuzhi/shared";
import * as echarts from "echarts";
import { api, currentUser, qty } from "../api";
import { useI18n } from "../i18n";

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

type Translate = (key: string, vars?: MessageVars) => string;

const typeColors = { inbound: "green", outbound: "orange", adjust: "blue" };
const healthColor: Record<string, string> = { ok: "#1f6b4a", low: "#c4a46a", zero: "#c45c26" };

/**
 * 按权限展示库存图表、出入库趋势和实时单据。
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { t, locale } = useI18n();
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
          message.error(error instanceof Error ? error.message : t("common.loadFailed"));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [message, t],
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
        <Empty description={t("admin.dashboard.loadFailed")}>
          <Button onClick={() => void load(false)}>{t("common.retry")}</Button>
        </Empty>
      </Card>
    ) : (
      <Card loading />
    );
  }

  const { scope, stock, movement } = data;
  const showMovement = scope.inbound || scope.outbound || scope.adjust;
  const trendSeries: Series[] = [
    ...(scope.inbound ? [{ key: "inboundQty", name: t("admin.dashboard.series.inbound"), color: "#1f6b4a" }] : []),
    ...(scope.outbound ? [{ key: "outboundQty", name: t("admin.dashboard.series.outbound"), color: "#c47b4a" }] : []),
    ...(scope.adjust ? [{ key: "adjustQty", name: t("admin.dashboard.series.adjust"), color: "#3d6ea8" }] : []),
  ];
  const grants = [
    scope.query ? t("common.permission.query") : null,
    scope.inbound ? t("common.permission.inbound") : null,
    scope.outbound ? t("common.permission.outbound") : null,
    scope.adjust ? t("common.docType.adjust") : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <>
      <div className="mb-4 flex flex-col items-stretch gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="mb-1.5 text-[22px] font-semibold">{hello(user?.displayName ?? t("admin.dashboard.fallbackName"), t)}</h2>
          <p className="m-0 flex items-center gap-2 text-muted">
            <span className="inline-block size-2 shrink-0 animate-[live-pulse_1.8s_infinite] rounded-full bg-moss shadow-[0_0_0_0_rgb(31_107_74/0.55)]" />
            <span>
              {scope.superAdmin ? t("common.role.superAdmin") : scope.admin ? t("common.role.admin") : t("common.role.member")}
              {" · "}
              {grants.join(locale === "en" ? ", " : "、") || t("admin.dashboard.noPermission")}
              {" · "}
              <Since iso={data.generatedAt} t={t} />
            </span>
          </p>
        </div>
        <Space>
          <Button onClick={() => void load(false)} loading={loading}>
            {t("common.refresh")}
          </Button>
          {admin ? (
            <Button
              type="primary"
              onClick={async () => {
                setLoading(true);
                try {
                  await api("/api/planning/run-all", { method: "POST" });
                  message.success(t("admin.dashboard.recalcSuccess"));
                  await load(false);
                } catch (error) {
                  message.error(error instanceof Error ? error.message : t("admin.dashboard.recalcFailed"));
                  setLoading(false);
                }
              }}
            >
              {t("admin.dashboard.recalcAll")}
            </Button>
          ) : null}
        </Space>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stock ? (
          <>
            <Card>
              <Statistic title={t("admin.dashboard.stat.skuCount")} value={stock.skuCount} />
            </Card>
            <Card>
              <Statistic title={t("admin.dashboard.stat.onHandValue")} value={stock.onHandValue} precision={0} prefix="¥" />
            </Card>
            <Card>
              <Statistic
                title={t("common.status.belowReorder")}
                value={stock.belowReorder}
                valueStyle={stock.belowReorder > 0 ? { color: "#c45c26" } : undefined}
              />
            </Card>
            <Card>
              <Statistic title={t("admin.dashboard.stat.inTransitValue")} value={stock.inTransitValue} precision={0} prefix="¥" />
            </Card>
            <Card>
              <Statistic title={t("admin.dashboard.stat.zeroStock")} value={stock.zeroStock} />
            </Card>
          </>
        ) : null}
        {scope.inbound ? (
          <Card>
            <Statistic
              title={t("admin.dashboard.stat.todayInbound")}
              value={movement.todayInbound}
              suffix={t("admin.dashboard.stat.docsSuffix", { n: movement.todayInboundDocs })}
            />
          </Card>
        ) : null}
        {scope.outbound ? (
          <Card>
            <Statistic
              title={t("admin.dashboard.stat.todayOutbound")}
              value={movement.todayOutbound}
              suffix={t("admin.dashboard.stat.docsSuffix", { n: movement.todayOutboundDocs })}
            />
          </Card>
        ) : null}
        {scope.adjust ? (
          <Card>
            <Statistic title={t("admin.dashboard.stat.todayAdjust")} value={movement.todayAdjustDocs} suffix={t("admin.dashboard.stat.docsUnit")} />
          </Card>
        ) : null}
        {scope.inbound ? (
          <Card>
            <Statistic
              title={t("admin.dashboard.stat.periodInbound")}
              value={movement.periodInbound}
              suffix={t("admin.dashboard.stat.docsSuffix", { n: movement.periodInboundDocs })}
            />
          </Card>
        ) : null}
        {scope.outbound ? (
          <Card>
            <Statistic
              title={t("admin.dashboard.stat.periodOutbound")}
              value={movement.periodOutbound}
              suffix={t("admin.dashboard.stat.docsSuffix", { n: movement.periodOutboundDocs })}
            />
          </Card>
        ) : null}
        {data.ai ? (
          <Card>
            <Statistic
              title={t("admin.dashboard.stat.aiConversations")}
              value={data.ai.conversations}
              suffix={t("admin.dashboard.stat.aiDocsSuffix", { n: data.ai.documents })}
            />
          </Card>
        ) : null}
        {data.people ? (
          <Card>
            <Statistic
              title={t("admin.dashboard.stat.enabledPeople")}
              value={data.people.enabled}
              suffix={t("admin.dashboard.stat.peopleSuffix", { n: data.people.total })}
            />
          </Card>
        ) : null}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {showMovement ? (
          <Card title={t("admin.dashboard.chart.movement")}>
            <TrendChart points={movement.trend} series={trendSeries} t={t} />
          </Card>
        ) : null}
        {stock ? (
          <Card title={t("admin.dashboard.chart.health")}>
            <Donut
              rows={stock.health.map((row) => ({
                name: t(`admin.dashboard.health.${row.key}`),
                value: row.count,
                color: healthColor[row.key] ?? "#8aa399",
                text: t("admin.dashboard.chart.countUnit", { n: row.count }),
              }))}
              emptyText={t("admin.dashboard.empty.items")}
            />
          </Card>
        ) : null}
        {stock ? (
          <Card title={t("admin.dashboard.chart.topValue")}>
            <RankBars
              rows={stock.top.map((item) => ({ label: item.sku, hint: item.name, value: item.value, text: money(item.value) }))}
              emptyText={t("admin.dashboard.empty.value")}
            />
          </Card>
        ) : null}
        {stock ? (
          <Card title={t("admin.dashboard.chart.demand")}>
            <TrendChart
              points={stock.demand}
              series={[{ key: "demand", name: t("admin.dashboard.series.demand"), color: "#1f6b4a" }]}
              emptyText={t("admin.dashboard.empty.demand")}
              t={t}
            />
          </Card>
        ) : null}
      </div>

      <div className={stock ? "grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(280px,420px)_minmax(0,1fr)]" : "grid grid-cols-1 items-start gap-3"}>
        <Card title={t("admin.dashboard.feed.title")} extra={<Typography.Text type="secondary">{t("admin.dashboard.feed.extra")}</Typography.Text>}>
          <LiveFeed items={data.feed} fresh={fresh} loading={loading} onOpen={(itemId) => navigate(`/items/${itemId}`)} t={t} />
        </Card>
        {stock ? (
          <Card title={t("admin.dashboard.suggestions.title")}>
            <Table
              rowKey="id"
              loading={loading}
              dataSource={stock.suggestions}
              pagination={false}
              scroll={{ x: "max-content", y: 420 }}
              locale={{ emptyText: t("admin.dashboard.suggestions.empty") }}
              onRow={(row) => ({ onClick: () => navigate(`/items/${row.id}`), style: { cursor: "pointer" } })}
              columns={[
                { title: t("common.col.sku"), dataIndex: "sku" },
                { title: t("common.col.name"), dataIndex: "name" },
                { title: t("common.col.category"), dataIndex: "abcClass", width: 72, render: (value: string) => <Tag>{value}</Tag> },
                { title: t("common.col.onHand"), dataIndex: "onHand", render: (value: number) => qty(value) },
                { title: t("common.col.inTransit"), dataIndex: "inTransit", render: (value: number) => qty(value) },
                { title: t("common.col.reorderPoint"), dataIndex: "reorderPoint", render: (value: number | null) => qty(value) },
                { title: t("common.col.gap"), dataIndex: "gap", render: (value: number) => qty(value) },
                { title: t("common.col.suggestedQty"), dataIndex: "eoq", render: (value: number | null) => qty(value) },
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
function TrendChart(props: { points: Array<Record<string, string | number | undefined>>; series: Series[]; emptyText?: string; t: Translate }) {
  if (!props.points.length || !props.series.length) return <div className="py-7 text-center text-muted">{props.emptyText ?? props.t("common.noData")}</div>;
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
      axisLabel: { color: "#5c675f", fontSize: 11, formatter: (value: number) => compact(value, props.t) },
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
      axisLabel: { color: "#5c675f", fontSize: 11, formatter: (value: number) => String(Math.round(value)) },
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
function LiveFeed(props: { items: FeedItem[]; fresh: Set<string>; loading: boolean; onOpen: (itemId: string) => void; t: Translate }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!props.items.length) {
    return (
      <div className="py-7 text-center text-muted">
        {props.loading ? props.t("common.loading") : props.t("admin.dashboard.feed.empty")}
      </div>
    );
  }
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
          <span>{ago(item.createdAt, now, props.t)}</span>
          <Tag color={typeColors[item.type]}>{props.t(`common.docType.${item.type}`)}</Tag>
          <strong>{item.qty > 0 ? `+${qty(item.qty)}` : qty(item.qty)}</strong>
          <em className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap not-italic text-muted">
            {item.lines.map((line) => `${line.sku} ${line.name}`).join("、")}
          </em>
          <span>{item.source === "ai" ? props.t("common.source.ai") : item.createdBy}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 显示距离上次同步过了多久。
 * @param iso 服务端生成时间
 */
function Since(props: { iso: string; t: Translate }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <>{props.t("admin.dashboard.syncedAgo", { t: ago(props.iso, now, props.t) })}</>;
}

/**
 * 按当前小时取问候语。
 * @param name 显示名
 * @returns 问候
 */
function hello(name: string, t: Translate) {
  const hour = new Date().getHours();
  const prefix =
    hour < 11
      ? t("admin.dashboard.hello.morning")
      : hour < 14
        ? t("admin.dashboard.hello.noon")
        : hour < 18
          ? t("admin.dashboard.hello.afternoon")
          : t("admin.dashboard.hello.evening");
  return t("admin.dashboard.hello.template", { prefix, name });
}

/**
 * 把时间收成相对说法。
 * @param iso ISO 时间
 * @param now 当前毫秒
 * @returns 刚刚、几秒前或几天前
 */
function ago(iso: string, now: number, t: Translate) {
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 10) return t("common.relative.justNow");
  if (seconds < 60) return t("common.relative.seconds", { n: seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("common.relative.minutes", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("common.relative.hours", { n: hours });
  return t("common.relative.days", { n: Math.floor(hours / 24) });
}

/**
 * 把坐标轴上的大数收成万。
 * @param value 数值
 * @returns 短文本
 */
function compact(value: number, t: Translate) {
  if (Math.abs(value) >= 10000) return t("common.compact.wan", { n: Math.round(value / 1000) / 10 });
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
