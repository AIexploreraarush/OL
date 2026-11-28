export type EntryRole = "assistant" | "user" | "action";

export type VoiceName = "Zephyr" | "Kore" | "Puck" | "Charon" | "Fenrir";

export type InputSourceType = "camera" | "screen" | "upload" | "sample";

export type NavSection = "assistant" | "tabs" | "notes" | "history";

export interface GroundingLink {
  title: string;
  uri: string;
}

export interface AssistantEntry {
  id: string;
  timestamp: string;
  role: EntryRole;
  text: string;
  tag?: string;
  links?: GroundingLink[];
}

export interface WorkspaceTab {
  id: string;
  title: string;
  kind: "web" | "search" | "note";
  url?: string;
  query?: string;
  summary?: string;
  links?: GroundingLink[];
  createdAt: string;
}

export interface AssistantNote {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
}

export interface AssistantTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  done: boolean;
}

export interface SampleScene {
  id: string;
  title: string;
  subtitle: string;
  imageUrl?: string;
  renderCanvas?: (canvas: HTMLCanvasElement) => void;
}
