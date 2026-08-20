export function formatUsd(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return "N/A";
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "N/A";
  }

  const absolute = Math.abs(numeric);
  if (absolute === 0) {
    return "$0";
  }

  if (absolute >= 1_000_000_000) {
    return `$${trimFixed(numeric / 1_000_000_000, 2)}B`;
  }

  if (absolute >= 1_000_000) {
    return `$${trimFixed(numeric / 1_000_000, 2)}M`;
  }

  if (absolute >= 1_000) {
    return `$${trimFixed(numeric / 1_000, 2)}K`;
  }

  if (absolute >= 1) {
    return `$${trimFixed(numeric, 4)}`;
  }

  if (absolute >= 0.000001) {
    return `$${trimFixed(numeric, 8)}`;
  }

  return "$<0.000001";
}

export function formatPercent(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return "N/A";
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "N/A";
  }

  const prefix = numeric > 0 ? "+" : "";
  return `${prefix}${trimFixed(numeric, 2)}%`;
}

export function formatOptionalUsd(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "-" : formatUsd(value);
}

export function formatOptionalPercent(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "-" : formatPercent(value);
}

function trimFixed(value: number, digits: number) {
  return value.toFixed(digits).replace(/\.?0+$/, "");
}
