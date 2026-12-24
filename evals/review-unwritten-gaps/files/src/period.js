const iso = (d) => d.toISOString().slice(0, 10);

/** The dashboard's running month ends today: days to come have no sales. */
export const dashboardMonth = (now) => ({ from: iso(now).slice(0, 8) + "01", to: iso(now) });
