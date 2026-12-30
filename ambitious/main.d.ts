import type { PlannerData, PlannerItem } from "../core/ambitious";
export type Occurrence = {
  item: PlannerItem;
  date: string | null;
  done: boolean;
};
export type Agenda = {
  name: string;
  items: PlannerItem[];
  earlier: Occurrence[];
  carry: () => void;
  day: Occurrence[];
  countdown: boolean;
  open: (id: string, date: string | null) => void;
  toggle: (id: string, date: string | null) => void;
};
export type Screen = {
  receive: (data: PlannerData) => void;
  refresh: () => void;
  show: (view: string, day: string) => void;
  dispose: () => void;
};
export function mount(options: {
  initialView: string;
  day: string;
  key: string;
  initial: PlannerData | null;
  isTask: (id: string) => boolean;
  tasks: () => PlannerItem[];
  save: (data: PlannerData) => void;
  publish: (agenda: Agenda) => void;
  navigate: (view: string) => void;
  running: () => boolean;
  allocate: () => string;
  editTask: (id: string) => void;
  notify: (tag?: string) => Promise<void>;
  edit: (before: PlannerItem[], after: PlannerItem[]) => void;
}): Screen;
