/** Single source of truth for pricing, limits and what each plan unlocks. Amounts in cents. */
export const PLANS = {
  starter: { name: 'Starter', month: 3000, year: 16000, seats: 10, historyDays: 30, csv: false, slack: false },
  team: { name: 'Team', month: 9900, year: 99000, seats: 50, historyDays: 365, csv: true, slack: true },
};
export const TRIAL_DAYS = 7;
export const TRIAL_PLAN = 'team'; // the trial shows everything

const DAY = 86_400_000;

/** What an organisation can use right now. */
export function access(org, now = Date.now()) {
  if (['active', 'trialing', 'past_due'].includes(org.status) && PLANS[org.plan]) {
    return { active: true, state: org.status, plan: org.plan, ...PLANS[org.plan] };
  }
  if (org.status === 'trial' && org.trial_ends_at > now) {
    return {
      active: true, state: 'trial', plan: TRIAL_PLAN, ...PLANS[TRIAL_PLAN],
      daysLeft: Math.ceil((org.trial_ends_at - now) / DAY),
    };
  }
  return { active: false, state: 'expired', plan: null, seats: 0, historyDays: 0, csv: false, slack: false };
}

/** Works out the plan from what Stripe is actually charging. */
export function planFromPrice(amount, interval) {
  return Object.keys(PLANS).find((k) => PLANS[k][interval] === amount) || null;
}
