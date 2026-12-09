import { type MessageVars } from "@yuzhi/shared";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  EmptySearchResult,
  IndexTable,
  InlineStack,
  Page,
  Spinner,
  Text,
} from "@shopify/polaris";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import * as echarts from "echarts";
import { currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import { getDashboard, type FeedItem } from "../services/inventory";
import { queryKeys } from "../services/keys";
import { runAllPlanning } from "../services/planning";
import { useToast } from "../toast";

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

const typeTone: Record<FeedItem["type"], "success" | "warning" | "info"> = {
  inbound: "success",
  outbound: "warning",
  adjust: "info",
};
const healthColor: Record<string, string> = { ok: "#1f6b4a", low: "#c4a46a", zero: "#c45c26" };

/**
 * 按权限展示库存图表、出入库趋势和实时单据。
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { t, locale } = useI18n();
  const user = currentUser();
  const queryClient = useQueryClient();
  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: getDashboard,
    refetchInterval: () => (document.hidden ? false : 8_000),
  });
  const data = dashboardQuery.data ?? null;
  useLoadError(data ? null : dashboardQuery.error, dashboardQuery.errorUpdatedAt, t("common.loadFailed"));
  const [refreshing, setRefreshing] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string> | null>(null);
  const freshTimer = useRef<number | null>(null);
  const admin = Boolean(user?.canManageOrg);
  const canSeeStockValue = admin || Boolean(user?.canFinance);
  const recalc = useMutation({
    mutationFn: runAllPlanning,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.dashboard }),
  });

  useEffect(() => {
    if (!data) return;
    const ids = data.feed.map((item) => item.id);
    if (seen.current) {
      const added = ids.filter((id) => !seen.current?.has(id));
      if (added.length) {
        setFresh(new Set(added));
        if (freshTimer.current) window.clearTimeout(freshTimer.current);
        freshTimer.current = window.setTimeout(() => setFresh(new Set()), 2600);
      }
    }
    seen.current = new Set(ids);
  }, [data]);

  useEffect(
    () => () => {
      if (freshTimer.current) window.clearTimeout(freshTimer.current);
    },
    [],
  );

  async function refresh() {
    setRefreshing(true);
    try {
      await dashboardQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  }

  if (!data) {
    return (
      <Page title={t("admin.menu.dashboard")}>
        <Card>
          {dashboardQuery.isError ? (
            <BlockStack gap="300" inlineAlign="center">
              <Banner tone="critical">{t("admin.dashboard.loadFailed")}</Banner>
              <Button onClick={() => void dashboardQuery.refetch()}>{t("common.retry")}</Button>
            </BlockStack>
          ) : (
            <InlineStack align="center" blockAlign="center">
              <Spinner accessibilityLabel={t("common.loading")} />
            </InlineStack>
          )}
        </Card>
      </Page>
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

  const showStockValue = Boolean(data.scope.showStockValue ?? canSeeStockValue);
  const stats: Array<{ key: string; title: string; value: string; to: string; tone?: "critical" }> = [];
  if (stock) {
    stats.push({ key: "skuCount", title: t("admin.dashboard.stat.skuCount"), value: String(stock.skuCount), to: "/items" });
    if (showStockValue && stock.onHandValue != null) {
      stats.push({
        key: "onHandValue",
        title: t("admin.dashboard.stat.onHandValue"),
        value: money(stock.onHandValue),
        to: "/items",
      });
    }
    stats.push({
      key: "belowReorder",
      title: t("common.status.belowReorder"),
      value: String(stock.belowReorder),
      to: "/items?stock=low",
      tone: stock.belowReorder > 0 ? "critical" : undefined,
    });
    if (showStockValue && stock.inTransitValue != null) {
      stats.push({
        key: "inTransitValue",
        title: t("admin.dashboard.stat.inTransitValue"),
        value: money(stock.inTransitValue),
        to: "/items",
      });
    }
    stats.push({
      key: "zeroStock",
      title: t("admin.dashboard.stat.zeroStock"),
      value: String(stock.zeroStock),
      to: "/items?stock=zero",
    });
  }
  if (scope.inbound) {
    stats.push({
      key: "todayInbound",
      title: t("admin.dashboard.stat.todayInbound"),
      value: `${qty(movement.todayInbound)} ${t("admin.dashboard.stat.docsSuffix", { n: movement.todayInboundDocs })}`,
      to: "/documents?type=inbound",
    });
  }
  if (scope.outbound) {
    stats.push({
      key: "todayOutbound",
      title: t("admin.dashboard.stat.todayOutbound"),
      value: `${qty(movement.todayOutbound)} ${t("admin.dashboard.stat.docsSuffix", { n: movement.todayOutboundDocs })}`,
      to: "/documents?type=outbound",
    });
  }
  if (scope.adjust) {
    stats.push({
      key: "todayAdjust",
      title: t("admin.dashboard.stat.todayAdjust"),
      value: `${movement.todayAdjustDocs} ${t("admin.dashboard.stat.docsUnit")}`,
      to: "/documents?type=adjust",
    });
  }
  if (scope.inbound) {
    stats.push({
      key: "periodInbound",
      title: t("admin.dashboard.stat.periodInbound"),
      value: `${qty(movement.periodInbound)} ${t("admin.dashboard.stat.docsSuffix", { n: movement.periodInboundDocs })}`,
      to: "/documents?type=inbound",
    });
  }
  if (scope.outbound) {
    stats.push({
      key: "periodOutbound",
      title: t("admin.dashboard.stat.periodOutbound"),
      value: `${qty(movement.periodOutbound)} ${t("admin.dashboard.stat.docsSuffix", { n: movement.periodOutboundDocs })}`,
      to: "/documents?type=outbound",
    });
  }
  if (data.ai) {
    stats.push({
      key: "ai",
      title: t("admin.dashboard.stat.aiConversations"),
      value: `${data.ai.conversations} ${t("admin.dashboard.stat.aiDocsSuffix", { n: data.ai.documents })}`,
      to: "/ai",
    });
  }
  if (data.people) {
    stats.push({
      key: "people",
      title: t("admin.dashboard.stat.enabledPeople"),
      value: `${data.people.enabled} ${t("admin.dashboard.stat.peopleSuffix", { n: data.people.total })}`,
      to: "/org/members",
    });
  }

  const chartCards: Array<{ key: string; node: ReactNode }> = [];
  if (showMovement) {
    chartCards.push({
      key: "movement",
      node: (
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingSm">
              {t("admin.dashboard.chart.movement")}
            </Text>
            <TrendChart points={movement.trend} series={trendSeries} t={t} />
          </BlockStack>
        </Card>
      ),
    });
  }
  if (stock) {
    chartCards.push(
      {
        key: "health",
        node: (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">
                {t("admin.dashboard.chart.health")}
              </Text>
              <Donut
                rows={stock.health.map((row) => ({
                  name: t(`admin.dashboard.health.${row.key}`),
                  value: row.count,
                  color: healthColor[row.key] ?? "#8aa399",
                  text: t("admin.dashboard.chart.countUnit", { n: row.count }),
                }))}
                emptyText={t("admin.dashboard.empty.items")}
              />
            </BlockStack>
          </Card>
        ),
      },
    );
    if (showStockValue && stock.top.length) {
      chartCards.push({
        key: "topValue",
        node: (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">
                {t("admin.dashboard.chart.topValue")}
              </Text>
              <RankBars
                rows={stock.top.map((item) => ({ label: item.sku, hint: item.name, value: item.value, text: money(item.value) }))}
                emptyText={t("admin.dashboard.empty.value")}
              />
            </BlockStack>
          </Card>
        ),
      });
    }
    chartCards.push({
      key: "demand",
      node: (
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingSm">
              {t("admin.dashboard.chart.demand")}
            </Text>
            <TrendChart
              points={stock.demand}
              series={[{ key: "demand", name: t("admin.dashboard.series.demand"), color: "#1f6b4a" }]}
              emptyText={t("admin.dashboard.empty.demand")}
              t={t}
            />
          </BlockStack>
        </Card>
      ),
    });
  }

  return (
    <Page
      fullWidth
      title={hello(user?.displayName ?? t("admin.dashboard.fallbackName"), t)}
      subtitle={`${scope.superAdmin ? t("common.role.superAdmin") : scope.admin ? t("common.role.admin") : t("common.role.member")} · ${
        grants.join(locale === "en" ? ", " : "、") || t("admin.dashboard.noPermission")
      } · ${t("admin.dashboard.syncedAgo", { t: ago(data.generatedAt, Date.now(), t) })}`}
      primaryAction={
        admin
          ? {
              content: t("admin.dashboard.recalcAll"),
              loading: recalc.isPending,
              onAction: () => {
                void recalc.mutateAsync().then(
                  () => toast.success(t("admin.dashboard.recalcSuccess")),
                  (error: unknown) => toast.error(error instanceof Error ? error.message : t("admin.dashboard.recalcFailed")),
                );
              },
            }
          : undefined
      }
      secondaryActions={[{ content: t("common.refresh"), loading: refreshing, onAction: () => void refresh() }]}
    >
      <BlockStack gap="400">
        {stats.length ? (
          <div className="dashboard-stats">
            {stats.map((stat) => (
              <button
                key={stat.key}
                type="button"
                className="dashboard-stat-card"
                onClick={() => navigate(stat.to)}
              >
                <Card>
                  <BlockStack gap="100">
                    <Text as="p" tone="subdued" variant="bodySm">
                      {stat.title}
                    </Text>
                    <Text as="p" variant="headingLg" tone={stat.tone}>
                      {stat.value}
                    </Text>
                  </BlockStack>
                </Card>
              </button>
            ))}
          </div>
        ) : null}

        {chartCards.length ? (
          <div className="dashboard-charts">
            {chartCards.map((card, index) => {
              const orphan = chartCards.length % 2 === 1 && index === chartCards.length - 1;
              return (
                <div key={card.key} className={orphan ? "dashboard-charts__item dashboard-charts__item--full" : "dashboard-charts__item"}>
                  {card.node}
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="dashboard-bottom">
          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingSm">
                  {t("admin.dashboard.feed.title")}
                </Text>
                <Text as="span" tone="subdued" variant="bodySm">
                  {t("admin.dashboard.feed.extra")}
                </Text>
              </InlineStack>
              <LiveFeed items={data.feed} fresh={fresh} loading={recalc.isPending} onOpen={(itemId) => navigate(`/items/${itemId}`)} t={t} />
            </BlockStack>
          </Card>
          {stock ? (
            <Card padding="0">
              <div style={{ padding: "16px" }}>
                <Text as="h2" variant="headingSm">
                  {t("admin.dashboard.suggestions.title")}
                </Text>
              </div>
              <div className="dashboard-suggestions-scroll">
                <IndexTable
                  resourceName={{
                    singular: t("admin.items.resource.singular"),
                    plural: t("admin.items.resource.plural"),
                  }}
                  itemCount={stock.suggestions?.length ?? 0}
                  selectable={false}
                  headings={[
                    { title: t("common.col.sku") },
                    { title: t("common.col.name") },
                    { title: t("common.col.abc") },
                    { title: t("common.col.onHand"), alignment: "end" },
                    { title: t("common.col.inTransit"), alignment: "end" },
                    { title: t("common.col.reorderPoint"), alignment: "end" },
                    { title: t("common.col.gap"), alignment: "end" },
                    { title: t("common.col.suggestedQty"), alignment: "end" },
                  ]}
                  emptyState={<EmptySearchResult title={t("admin.dashboard.suggestions.empty")} withIllustration />}
                >
                  {(stock.suggestions ?? []).map((row, index) => (
                    <IndexTable.Row
                      id={row.id}
                      key={row.id}
                      position={index}
                      onClick={() => navigate(`/items/${row.id}`)}
                    >
                      <IndexTable.Cell>
                        <Text as="span" fontWeight="semibold">
                          {row.sku}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>{row.name}</IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge>{row.abcClass}</Badge>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text as="span" alignment="end" numeric>
                          {qty(row.onHand)}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text as="span" alignment="end" numeric>
                          {qty(row.inTransit)}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text as="span" alignment="end" numeric>
                          {qty(row.reorderPoint)}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text as="span" alignment="end" numeric>
                          {qty(row.gap)}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Text as="span" alignment="end" numeric>
                          {qty(row.eoq)}
                        </Text>
                      </IndexTable.Cell>
                    </IndexTable.Row>
                  ))}
                </IndexTable>
              </div>
            </Card>
          ) : null}
        </div>
      </BlockStack>
    </Page>
  );
}

/**
 * 环形图，旁边列出各项数值。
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
 * 折线面积图。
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
 * 横向比例条。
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
 * 挂载一个 ECharts 实例。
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
 * 最近单据。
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
          <Badge tone={typeTone[item.type]}>{props.t(`common.docType.${item.type}`)}</Badge>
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

function compact(value: number, t: Translate) {
  if (Math.abs(value) >= 10000) return t("common.compact.wan", { n: Math.round(value / 1000) / 10 });
  return `${Math.round(value)}`;
}

function money(value: number) {
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}

function asNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
