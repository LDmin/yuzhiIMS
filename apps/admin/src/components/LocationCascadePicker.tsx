import { BlockStack, Select, Text as PolarisText } from "@shopify/polaris";
import { useEffect, useMemo, useState } from "react";
import type { WarehouseLocationOption } from "../services/erp";

type AreaOption = { value: string; label: string };

/**
 * 按库位所属货架/地堆区分组键。
 */
export function locationAreaKey(loc: WarehouseLocationOption) {
  if (loc.rackId) return `rack:${loc.rackId}`;
  if (loc.zoneId) return `zone:${loc.zoneId}`;
  return `solo:${loc.id}`;
}

/**
 * 库位编码展示名（DEFAULT 走多语言）。
 */
export function locationCodeLabel(code: string, t: (key: string, vars?: Record<string, string>) => string) {
  if (code === "DEFAULT") return t("admin.warehouses.defaultLocation");
  return code;
}

/**
 * 货架/地堆区展示名。
 */
export function locationAreaLabel(loc: WarehouseLocationOption, t: (key: string, vars?: Record<string, string>) => string) {
  if (loc.rackId) return `${t("admin.warehouses.rack")} ${loc.rackCode ?? ""}`.trim();
  if (loc.zoneId) {
    const name = loc.zoneName?.trim();
    return name
      ? `${t("admin.warehouses.zone")} ${loc.zoneCode ?? ""} · ${name}`.trim()
      : `${t("admin.warehouses.zone")} ${loc.zoneCode ?? ""}`.trim();
  }
  return locationCodeLabel(loc.code, t);
}

/**
 * 仓库 → 货架/地堆 → 库位 三级选择（仓库可锁定只读）。
 */
export function LocationCascadePicker(props: {
  t: (key: string, vars?: Record<string, string>) => string;
  locations: WarehouseLocationOption[];
  locationId: string;
  onChange: (locationId: string) => void;
  warehouseLabel?: string;
  disabled?: boolean;
}) {
  const { t, locations, locationId, onChange, warehouseLabel, disabled } = props;

  const areas = useMemo(() => {
    const map = new Map<string, AreaOption>();
    for (const loc of locations) {
      const value = locationAreaKey(loc);
      if (!map.has(value)) map.set(value, { value, label: locationAreaLabel(loc, t) });
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "zh"));
  }, [locations, t]);

  const selected = locations.find((row) => row.id === locationId) ?? null;
  const [areaKey, setAreaKey] = useState(() => (selected ? locationAreaKey(selected) : areas[0]?.value ?? ""));

  useEffect(() => {
    if (selected) {
      setAreaKey(locationAreaKey(selected));
      return;
    }
    if (areaKey && areas.some((row) => row.value === areaKey)) return;
    setAreaKey(areas[0]?.value ?? "");
  }, [selected, areas, areaKey]);

  const slotOptions = useMemo(() => {
    return locations
      .filter((row) => locationAreaKey(row) === areaKey)
      .map((row) => ({ label: locationCodeLabel(row.code, t), value: row.id }));
  }, [locations, areaKey, t]);

  useEffect(() => {
    if (!slotOptions.length) {
      if (locationId) onChange("");
      return;
    }
    if (!slotOptions.some((row) => row.value === locationId)) {
      onChange(slotOptions[0]!.value);
    }
    // onChange 由父组件内联传入，不放入依赖以免循环。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotOptions, locationId]);

  return (
    <BlockStack gap="200">
      {warehouseLabel ? (
        <PolarisText as="p" variant="bodyMd">
          {t("admin.orders.warehouse")}：{warehouseLabel}
        </PolarisText>
      ) : null}
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" }}>
        <Select
          label={t("admin.orders.area")}
          options={areas.length ? areas : [{ label: t("admin.orders.selectArea"), value: "" }]}
          value={areaKey}
          disabled={disabled || !areas.length}
          onChange={(value) => {
            setAreaKey(value);
            const first = locations.find((row) => locationAreaKey(row) === value);
            onChange(first?.id ?? "");
          }}
        />
        <Select
          label={t("admin.orders.location")}
          options={slotOptions.length ? slotOptions : [{ label: t("admin.orders.selectLocation"), value: "" }]}
          value={locationId}
          disabled={disabled || !slotOptions.length}
          onChange={onChange}
        />
      </div>
    </BlockStack>
  );
}
