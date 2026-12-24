/** One gym's sales between two days, by the day of payment or the day of sale. */
export function gymReport(db, gymId, { from, to }, basis) {
  const day = basis === "sales" ? "sold_on" : "paid_on";
  const rows = db.sales.filter((s) => s.gym_id === gymId && s[day] >= from && s[day] <= to);
  const total = rows.reduce((sum, s) => sum + s.amount, 0);
  const lines = rows.reduce((sum, s) => sum + s.lines.reduce((a, l) => a + l.amount, 0), 0);
  return { gymId, total, reconciled: total === lines };
}
