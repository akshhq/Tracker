import {
  plannerSchema,
  plannerLimit,
  type PlannerData,
  type PlannerSnapshot,
} from "../core/ambitious";
import { plannerKey, plannerRequest, PlannerConflict } from "./store";

type Local = PlannerSnapshot & { pending: boolean; sent?: string };
const empty: Local = { rev: 0, mutation: null, data: null, pending: false };
export const cachedPlan = (): Local => {
  const stored = localStorage.getItem(plannerKey);
  if (!stored) return { ...empty };
  const row = JSON.parse(stored);
  if (
    !Number.isSafeInteger(row.rev) ||
    !plannerSchema.safeParse(row.data).success
  )
    throw Error("Invalid local plan");
  return row;
};
// Persist the mutation before POST so a lost acknowledgement is recoverable.
// A later keystroke retains the in-flight ID until the receipt is reconciled.
export class Replica {
  local = cachedPlan();
  remote?: PlannerSnapshot;
  busy = false;
  stopped = false;
  delayed?: number;
  constructor(
    private show: (msg: string, conflict: boolean) => void,
    private replace: (data: PlannerData) => void,
    private editing: () => boolean,
  ) {}
  private persist(next: Local) {
    localStorage.setItem(plannerKey, JSON.stringify(next));
    this.local = next;
  }
  save = (data: PlannerData) => {
    const value = plannerSchema.safeParse(data);
    if (!value.success) throw Error("Invalid planner data");
    if (
      new TextEncoder().encode(JSON.stringify(value.data)).length > plannerLimit
    )
      throw Error("Planner size limit reached. Download a backup first.");
    this.persist({
      ...this.local,
      data: value.data,
      pending: true,
      mutation: crypto.randomUUID(),
    });
    this.schedule();
  };
  schedule() {
    if (this.remote) return;
    this.show(navigator.onLine ? "Saving…" : "Offline · Saved here", false);
    clearTimeout(this.delayed);
    this.delayed = window.setTimeout(this.sync, 650);
  }
  close() {
    this.stopped = true;
    clearTimeout(this.delayed);
  }
  private receive(row: PlannerSnapshot) {
    if (!row.data || this.stopped) return;
    this.persist({ ...row, pending: false });
    this.replace(row.data);
  }
  choose = (device: boolean) => {
    if (!this.remote) return;
    if (device)
      this.persist({
        ...this.local,
        rev: this.remote.rev,
        mutation: crypto.randomUUID(),
        sent: undefined,
        pending: true,
      });
    else this.receive(this.remote);
    this.remote = undefined;
    this.show("Syncing…", false);
    void this.sync();
  };
  sync = async () => {
    if (this.stopped || this.busy || this.remote) return;
    if (!navigator.onLine) {
      this.show("Offline · Saved here", false);
      return;
    }
    this.busy = true;
    try {
      // A single read also resolves an acknowledgement lost across a restart.
      if (!this.local.pending || this.local.sent) {
        const row: PlannerSnapshot = await plannerRequest();
        if (this.stopped) return;
        if (
          this.local.pending &&
          row.mutation &&
          row.mutation === this.local.sent
        ) {
          this.persist({
            ...this.local,
            rev: row.rev,
            pending: this.local.mutation !== row.mutation,
            sent: undefined,
          });
        }
        if (row.rev !== this.local.rev) {
          if (this.local.pending) {
            this.remote = row;
            this.show("Two versions", true);
            return;
          }
          if (this.editing()) {
            this.show("New version waiting", false);
            return;
          }
          this.receive(row);
        }
      }
      if (this.local.pending) {
        const { rev, mutation, data } = this.local;
        this.persist({ ...this.local, sent: mutation! });
        const receipt = await plannerRequest({ rev, mutation, data });
        if (this.stopped) return;
        this.persist({
          ...this.local,
          rev: receipt.rev,
          sent: undefined,
          pending: mutation !== this.local.mutation,
        });
      }
      if (this.local.pending) this.schedule();
      else this.show("Synced", false);
    } catch (error) {
      if (this.stopped) return;
      if (error instanceof PlannerConflict) {
        this.show("Checking changes…", false);
        this.delayed = window.setTimeout(this.sync, 100);
      } else
        this.show(
          error instanceof TypeError
            ? "Offline · Retry"
            : "Sync failed · Retry",
          false,
        );
    } finally {
      this.busy = false;
    }
  };
}
