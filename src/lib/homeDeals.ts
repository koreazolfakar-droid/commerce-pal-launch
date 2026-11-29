const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function date(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? value : "";
}
export function readDealsConfig(input: unknown) {
  const settings = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const ids = Array.isArray(settings.dealsProductIds) ? settings.dealsProductIds.filter((id): id is string => typeof id === "string" && UUID.test(id)) : [];
  return {
    enabled: settings.dealsEnabled !== false,
    manual: settings.dealsSource === "manual",
    ids: [...new Set(ids)].slice(0, 10),
    layout: settings.dealsLayout === "carousel" ? "carousel" : "grid",
    count: typeof settings.dealsCount === "number" && Number.isFinite(settings.dealsCount) ? Math.max(1, Math.min(10, Math.trunc(settings.dealsCount))) : 10,
    countdown: settings.dealsCountdown !== false,
    startDate: date(settings.dealsStartDate),
    endDate: date(settings.dealsEndDate),
  };
}
export function dealsVisible(config: ReturnType<typeof readDealsConfig>, day: string) {
  return config.enabled && (!config.startDate || day >= config.startDate) && (!config.endDate || day <= config.endDate);
}
