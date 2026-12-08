import { json } from '@sveltejs/kit';
import { todayInTimezone } from '#lib/domain/dates';
import { evaluateAffordability } from '#lib/domain/planning';
import { getDbHandle } from '#lib/server/db';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) => {
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const overview = getOwnerFinancialOverview(getDbHandle(), ownerId, today, {
    horizonMonths: 3,
    locale: locals.settings.locale
  });

  const rawPrice = url.searchParams.get('priceCents');
  const priceCents = rawPrice !== null ? Number.parseInt(rawPrice, 10) : null;

  const evaluation =
    priceCents !== null && Number.isInteger(priceCents) && priceCents > 0
      ? evaluateAffordability({
          priceCents,
          safeToSpendCents: overview.safeToSpend.safeToSpendCents,
          minBeforePaydayCents: overview.lowPoint.minBeforePaydayCents,
          minBeforePaydayDate: overview.lowPoint.minBeforePaydayDate,
          comfortCents: overview.comfortCents,
          nextPaydayDate: overview.safeToSpend.payday.nextPaydayDate
        })
      : null;

  return json({
    safeToSpendCents: overview.safeToSpend.safeToSpendCents,
    minBeforePaydayCents: overview.lowPoint.minBeforePaydayCents,
    minBeforePaydayDate: overview.lowPoint.minBeforePaydayDate,
    comfortCents: overview.comfortCents,
    nextPaydayDate: overview.safeToSpend.payday.nextPaydayDate,
    evaluation
  });
};
