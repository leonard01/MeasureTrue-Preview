// A later tick can replace a queued schedule while the owner reviews live access.
// Only skip ticks that never started a job. Interrupted evaluations need inspection.
export function predecessor(runs, number, jobs) {
  const earlier = runs
    .filter((x) => x.run_number < number && x.event !== "pull_request")
    .sort((a, b) => b.run_number - a.run_number);
  return earlier.find(
    (r) =>
      r.event !== "schedule" ||
      r.conclusion !== "cancelled" ||
      jobs(r.id).total_count !== 0,
  );
}
