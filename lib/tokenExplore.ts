import { Prisma } from "@prisma/client";

export const TOKEN_SOURCE_FILTERS = ["ALL", "PLATFORM_CREATED", "IMPORTED"] as const;
export const TOKEN_SORT_OPTIONS = ["newest", "oldest", "name_asc", "name_desc"] as const;

export type TokenSourceFilter = (typeof TOKEN_SOURCE_FILTERS)[number];
export type TokenSortOption = (typeof TOKEN_SORT_OPTIONS)[number];

export type TokenListQuery = {
  page: number;
  limit: number;
  search: string;
  source: TokenSourceFilter;
  sort: TokenSortOption;
  skip: number;
  orderBy: Prisma.TokenOrderByWithRelationInput[];
};

function parseIntegerParam(value: string | null, fallback: number, fieldName: string) {
  if (value === null || value === "") {
    return fallback;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error(`${fieldName} must be a positive integer`);
  }

  return Number(value);
}

function parseSource(value: string | null): TokenSourceFilter {
  const source = value || "ALL";

  if (!TOKEN_SOURCE_FILTERS.includes(source as TokenSourceFilter)) {
    throw new Error("source must be ALL, PLATFORM_CREATED, or IMPORTED");
  }

  return source as TokenSourceFilter;
}

function parseSort(value: string | null): TokenSortOption {
  const sort = value || "newest";

  if (!TOKEN_SORT_OPTIONS.includes(sort as TokenSortOption)) {
    throw new Error("sort must be newest, oldest, name_asc, or name_desc");
  }

  return sort as TokenSortOption;
}

function getOrderBy(sort: TokenSortOption): Prisma.TokenOrderByWithRelationInput[] {
  if (sort === "oldest") {
    return [{ createdAt: "asc" }, { id: "asc" }];
  }

  if (sort === "name_asc") {
    return [{ name: "asc" }, { id: "asc" }];
  }

  if (sort === "name_desc") {
    return [{ name: "desc" }, { id: "asc" }];
  }

  return [{ createdAt: "desc" }, { id: "asc" }];
}

export function parseTokenListQuery(searchParams: URLSearchParams): TokenListQuery {
  const page = parseIntegerParam(searchParams.get("page"), 1, "page");
  const limit = parseIntegerParam(searchParams.get("limit"), 20, "limit");
  const search = (searchParams.get("search") || "").trim();
  const source = parseSource(searchParams.get("source"));
  const sort = parseSort(searchParams.get("sort"));

  if (page < 1) {
    throw new Error("page must be greater than or equal to 1");
  }

  if (limit < 1 || limit > 100) {
    throw new Error("limit must be between 1 and 100");
  }

  if (search.length > 120) {
    throw new Error("search must be 120 characters or less");
  }

  return {
    page,
    limit,
    search,
    source,
    sort,
    skip: (page - 1) * limit,
    orderBy: getOrderBy(sort)
  };
}
