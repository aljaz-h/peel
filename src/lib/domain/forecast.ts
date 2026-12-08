import { addDays, addMonthsAnchored, formatShortDate, parseIsoDate } from './dates';
import {
  generateRuleOccurrences,
  type OccurrenceOverride,
  type RecurringRuleSpec
} from './recurrence';

export interface ForecastGoalInput {
  targetCents: number;
  savedCents: number;
  monthlyContributionCents: number;
}

export interface ForecastPoint {
  date: string;
  label: string;
  balanceCents: number;
  isForecast: boolean;
}

/**
 * Builds a 1–12 month projected spendable balance series.
 * Checkpoint 0 is "Now" (solid lime); all subsequent points are striped forecasts.
 * Includes expected recurring income, unpaid recurring bills/subscriptions,
 * and planned monthly goal contributions (capped when a goal reaches its target).
 */
export function buildForecastSeries(input: {
  today: string;
  startingAvailableCents: number;
  horizonMonths: number; // clamped 1..12
  rules: readonly RecurringRuleSpec[];
  overrides: readonly OccurrenceOverride[];
  paidMap: ReadonlyMap<string, string>;
  goals: readonly ForecastGoalInput[];
  locale?: string;
}): ForecastPoint[] {
  const months = Math.max(1, Math.min(12, Math.round(input.horizonMonths)));
  const locale = input.locale ?? 'en-IE';
  const endDate = addMonthsAnchored(input.today, months);

  // Collect unpaid recurring events on or after each rule's trackFromDate through endDate.
  // If a rule's trackFromDate is earlier than today (an owed bill), unpaid overdue occurrences
  // from [trackFromDate, today) are included in the forecast; past payments before trackFromDate never count.
  const eventsByDate = new Map<string, number>();
  for (const rule of input.rules) {
    const ruleFrom = rule.trackFromDate < input.today ? rule.trackFromDate : input.today;
    if (rule.trackFromDate > endDate) continue;
    const occs = generateRuleOccurrences(
      rule,
      ruleFrom,
      endDate,
      input.today,
      input.overrides,
      input.paidMap
    );
    for (const occ of occs) {
      if (occ.isPaid) continue;
      const delta = occ.kind === 'income' ? occ.amountCents : -occ.amountCents;
      eventsByDate.set(
        occ.effectiveDueDate,
        (eventsByDate.get(occ.effectiveDueDate) ?? 0) + delta
      );
    }
  }

  // Project planned goal contributions on the 1st of each upcoming month (stopping once target reached)
  const simGoals = input.goals.map((g) => ({
    remaining: Math.max(0, g.targetCents - g.savedCents),
    monthly: Math.max(0, g.monthlyContributionCents)
  }));

  for (let m = 1; m <= months; m++) {
    const targetMonthDate = addMonthsAnchored(input.today, m);
    const { year, month } = parseIsoDate(targetMonthDate);
    const contribDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
    if (contribDate <= input.today || contribDate > endDate) continue;

    let totalContrib = 0;
    for (const sg of simGoals) {
      if (sg.remaining <= 0 || sg.monthly <= 0) continue;
      const take = Math.min(sg.monthly, sg.remaining);
      sg.remaining -= take;
      totalContrib += take;
    }
    if (totalContrib > 0) {
      eventsByDate.set(contribDate, (eventsByDate.get(contribDate) ?? 0) - totalContrib);
    }
  }

  // Choose clean checkpoints: ~7 bars for 1–3m (matching Home mockup), monthly for 4–12m
  const checkpoints: string[] = [];
  if (months <= 3) {
    const stepDays = Math.max(7, Math.floor((months * 30) / 7));
    let cursor = addDays(input.today, stepDays);
    while (cursor < endDate && checkpoints.length < 6) {
      checkpoints.push(cursor);
      cursor = addDays(cursor, stepDays);
    }
    checkpoints.push(endDate);
  } else {
    for (let m = 1; m <= months; m++) {
      checkpoints.push(addMonthsAnchored(input.today, m));
    }
  }

  const sortedEvents = Array.from(eventsByDate.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  const series: ForecastPoint[] = [
    {
      date: input.today,
      label: 'Now',
      balanceCents: input.startingAvailableCents,
      isForecast: false
    }
  ];

  let running = input.startingAvailableCents;
  let eventIdx = 0;

  for (const cpDate of checkpoints) {
    while (eventIdx < sortedEvents.length && sortedEvents[eventIdx]![0] <= cpDate) {
      running += sortedEvents[eventIdx]![1];
      eventIdx += 1;
    }

    const label =
      months <= 3
        ? formatShortDate(cpDate, locale)
        : new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
            new Date(`${cpDate}T12:00:00Z`)
          );

    series.push({
      date: cpDate,
      label,
      balanceCents: running,
      isForecast: true
    });
  }

  return series;
}
