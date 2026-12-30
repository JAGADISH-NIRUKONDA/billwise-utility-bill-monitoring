export type AnalyticsGroup = {
  utility: string;
  unit: string;
  totals: Map<number, number>;
  bills: Map<number, { span: number; value: number }[]>;
};

export const round = (value: number) => Number(value.toPrecision(15));

// Select only whole, non-overlapping records within the requested day offsets.
export function coverage(group: AnalyticsGroup, start: number, offsets: number[]) {
  const covered: number[] = [];
  let sum = 0;
  for (const day of offsets) {
    if (covered.includes(day)) continue;
    const index = start + day;
    const bill = group.bills.get(index)?.find(({ span }) =>
      offsets.filter(d => d >= day && d < day + span).length === span);
    const value = bill?.value ?? group.totals.get(index);
    if (value === undefined) continue;
    sum += value;
    for (let i = 0; i < (bill?.span ?? 1); i++) covered.push(day + i);
  }
  return { covered, total: covered.length ? round(sum) : null };
}

export function weeklySeries(group: AnalyticsGroup, start: Date, days: number) {
  const date = (index: number) => new Date(start.getTime() + index * 86400000).toISOString().slice(0, 10);
  const weekdays = [0, 1, 2, 3, 4, 5, 6];
  const points = [];
  type Peak = { weekStart: string; total: number };
  let highestWeek: Peak | null = null;
  let lowestWeek: Peak | null = null;
  for (const bills of group.bills.values()) bills.sort((a, b) => b.span - a.span);

  for (let monday = -((start.getUTCDay() + 6) % 7); monday < days; monday += 7) {
    const weekStart = date(monday);
    const selected = weekdays.filter(d => monday + d >= 0 && monday + d < days);
    const { covered, total } = coverage(group, monday, selected);
    const complete = covered.length === 7;
    if (complete && total !== null) {
      if (!highestWeek || total > highestWeek.total) highestWeek = { weekStart, total };
      if (!lowestWeek || total < lowestWeek.total) lowestWeek = { weekStart, total };
    }

    const prior = coverage(group, monday - 7, covered);
    const previous = prior.covered.length === covered.length ? prior.total : null;
    const change = total === null || previous === null ? null : total - previous;
    const dailyStats = (weekend: boolean) => {
      const readings = selected.filter(d => (d >= 5) === weekend)
        .map(d => group.totals.get(monday + d)).filter(value => value !== undefined);
      const sum = readings.reduce((a, b) => a + b, 0);
      return {
        recordedDays: readings.length,
        total: readings.length ? round(sum) : null,
        averageDaily: readings.length ? round(sum / readings.length) : null,
      };
    };
    points.push({
      weekStart, weekEnd: date(monday + 6), complete, coveredDays: covered.length, total,
      averageDaily: total === null ? null : round(total / covered.length),
      weekday: dailyStats(false), weekend: dailyStats(true), previousComparableTotal: previous,
      percentageChange: change === null || !previous ? null : Number((change / previous * 100).toFixed(2)),
      trend: change === null ? null : change > 0 ? 'increase' : change < 0 ? 'decrease' : 'unchanged',
    });
  }
  if (!points.some(point => point.total !== null)) return null;
  return { utility: group.utility, unit: group.unit, points, highestWeek, lowestWeek };
}
