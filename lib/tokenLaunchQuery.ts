import { RUNTIME_CONFIG_STATUSES } from "./tokenLaunchConfigValidation";

export type LaunchConfigListQuery = {
  page: number;
  limit: number;
  skip: number;
  search: string;
  status: (typeof RUNTIME_CONFIG_STATUSES)[number] | "ALL";
};

export function parseLaunchConfigListQuery(searchParams: URLSearchParams): LaunchConfigListQuery {
  const page = parseInteger(searchParams.get("page") || "1", "page");
  const limit = parseInteger(searchParams.get("limit") || "20", "limit");
  const search = (searchParams.get("search") || "").trim();
  const rawStatus = (searchParams.get("status") || "ALL").trim().toUpperCase();

  if (page < 1) {
    throw new Error("page must be greater than or equal to 1");
  }

  if (limit < 1 || limit > 100) {
    throw new Error("limit must be between 1 and 100");
  }

  if (search.length > 120) {
    throw new Error("search must be 120 characters or fewer");
  }

  if (rawStatus !== "ALL" && !RUNTIME_CONFIG_STATUSES.includes(rawStatus as (typeof RUNTIME_CONFIG_STATUSES)[number])) {
    throw new Error("status must be ALL, DRAFT, READY, CREATING, EXECUTED, or FAILED");
  }

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    search,
    status: rawStatus as LaunchConfigListQuery["status"]
  };
}

function parseInteger(value: string, field: string) {
  if (!/^[0-9]+$/.test(value)) {
    throw new Error(`${field} must be a positive integer`);
  }

  return Number(value);
}
