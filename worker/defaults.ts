import type { Settings } from "../core/model";
// Synthetic baseline for local fixtures. Production seeds from a private Worker binding.
export function defaults(): Settings {
  return {
    rev: 0,
    groups: ["Study", "Design", "Coursework", "Personal", "Side projects"],
    projects: [],
    first: "Study",
    parallel: "Practice",
    wake: 360,
    start: 420,
    recovery: 1110,
    sleep: 1320,
    recoveryDays: [3, 6],
    meals: [
      [480, 510],
      [750, 795],
    ],
    travel: 60,
    week: {},
    exceptions: {},
    chunk: 75,
    rest: 15,
    alerts: {
      morning: true,
      focus: true,
      checkin: false,
      deadline: true,
      overdue: true,
      review: true,
    },
    lead: 120,
    checkAfter: 35,
    focusLead: 0,
    snooze: 15,
    reset: null,
  };
}
