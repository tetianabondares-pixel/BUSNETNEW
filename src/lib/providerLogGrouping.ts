export type ProviderLogGroupRow = {
  id: string;
  provider: string;
  operation: string;
  status: string;
  response_code: number | null;
  cache_hit: boolean;
  error_code: string | null;
  requested_at: string;
  request_fingerprint: string | null;
  response_fingerprint: string | null;
};

export type ProviderLogGroup<T extends ProviderLogGroupRow> = {
  key: string;
  latest: T;
  logs: T[];
  count: number;
};

export const PROVIDER_LOG_GROUP_WINDOW_MS = 10_000;

export function groupProviderLogs<T extends ProviderLogGroupRow>(
  rows: readonly T[],
  windowMs = PROVIDER_LOG_GROUP_WINDOW_MS,
): ProviderLogGroup<T>[] {
  const sortedRows = [...rows].sort((a, b) =>
    Date.parse(b.requested_at) - Date.parse(a.requested_at) ||
    b.id.localeCompare(a.id)
  );
  const groups: ProviderLogGroup<T>[] = [];
  const groupsBySignature = new Map<string, ProviderLogGroup<T>[]>();

  for (const row of sortedRows) {
    const requestedAt = Date.parse(row.requested_at);
    if (!row.request_fingerprint || !row.response_fingerprint || !Number.isFinite(requestedAt)) {
      groups.push({ key: row.id, latest: row, logs: [row], count: 1 });
      continue;
    }

    const signature = JSON.stringify([
      row.provider,
      row.operation,
      row.request_fingerprint,
      row.response_fingerprint,
      row.status,
      row.response_code,
      row.error_code,
      row.cache_hit,
    ]);
    const matchingGroups = groupsBySignature.get(signature) ?? [];
    const latestMatchingGroup = matchingGroups[matchingGroups.length - 1];
    const latestRequestedAt = latestMatchingGroup
      ? Date.parse(latestMatchingGroup.latest.requested_at)
      : Number.NaN;

    if (
      latestMatchingGroup &&
      Number.isFinite(latestRequestedAt) &&
      latestRequestedAt >= requestedAt &&
      latestRequestedAt - requestedAt <= windowMs
    ) {
      latestMatchingGroup.logs.push(row);
      latestMatchingGroup.count += 1;
      continue;
    }

    const group = { key: row.id, latest: row, logs: [row], count: 1 };
    groups.push(group);
    matchingGroups.push(group);
    groupsBySignature.set(signature, matchingGroups);
  }

  return groups;
}
