// The same projection drives the preview and the server-side recomputation.
export function scopeRepair<
  T extends {
    groups: { key: string; dependencies: string[]; roots: string[] }[];
    fixes: { duty: string }[];
    impact: { duty: string }[];
    changes: { duty: string }[];
  },
>(row: T, key?: string) {
  if (!key) return row;
  const group = row.groups.find((g) => g.key === key);
  if (!group) return undefined;
  return {
    ...row,
    fixes: row.fixes.filter((x) => group.roots.includes(x.duty)),
    changes: row.changes.filter((x) => group.dependencies.includes(x.duty)),
    impact: row.impact.filter((x) => group.dependencies.includes(x.duty)),
  };
}
