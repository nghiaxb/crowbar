import { gymReport } from "./report.js";

export const groupGyms = (db, gymId) => {
  const own = db.gyms.find((g) => g.id === gymId);
  return own.group_id ? db.gyms.filter((g) => g.group_id === own.group_id) : [own];
};

export function assertMember(db, viewerGymId, gymId) {
  if (!groupGyms(db, viewerGymId).some((g) => g.id === gymId)) throw Object.assign(new Error("No access to this gym"), { status: 403 });
}

export function groupReport(db, viewerGymId, period, basis) {
  const gyms = groupGyms(db, viewerGymId).map((g) => ({ name: g.name, ...gymReport(db, g.id, period, basis) }));
  return {
    total: gyms.reduce((sum, g) => sum + g.total, 0),
    reconciled: gyms.every((g) => g.reconciled),
    failedGyms: gyms.filter((g) => !g.reconciled).map((g) => g.name),
    gyms,
  };
}

/** The group's goal is the sum of its gyms' goals. */
export function groupGoal(db, viewerGymId, month) {
  const ids = groupGyms(db, viewerGymId).map((g) => g.id);
  const goals = db.goals.filter((g) => ids.includes(g.gym_id) && g.month === month);
  return { amount: goals.reduce((sum, g) => sum + g.amount, 0), exists: goals.length > 0 };
}
