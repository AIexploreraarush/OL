import { useState } from "react";
import {
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  AssistantNote,
  AssistantTimer,
  WorkspaceTab,
} from "../types/omnilens";

interface WorkspaceTabsProps {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCreateQuickTab: (input: string) => Promise<void>;
  notes: AssistantNote[];
  onDeleteNote: (id: string) => void;
  timers: AssistantTimer[];
  onDismissTimer: (id: string) => void;
}

function formatRemaining(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// Keep web navigation encrypted, including URLs supplied with an explicit http:// scheme.
function httpsUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function WorkspaceTabs({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onCreateQuickTab,
  notes,
  onDeleteNote,
  timers,
  onDismissTimer,
}: WorkspaceTabsProps) {
  const [tabInput, setTabInput] = useState("");
  const [isOpening, setIsOpening] = useState(false);
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);

  const selectedTab =
    tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null;
  const previewUrl = selectedTab?.url ? httpsUrl(selectedTab.url) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = tabInput.trim();
    if (!val || isOpening) return;
    setIsOpening(true);
    try {
      await onCreateQuickTab(val);
      setTabInput("");
    } finally {
      setIsOpening(false);
    }
  };

  const handleCopyNote = async (note: AssistantNote) => {
    try {
      await navigator.clipboard.writeText(`${note.title}\n\n${note.body}`);
      setCopiedNoteId(note.id);
      window.setTimeout(() => setCopiedNoteId(null), 1500);
    } catch {
      // clipboard permission unavailable
    }
  };

  return (
    <section
      id="workspace-tabs"
      aria-label="Workspace tabs, notes, and timers"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161C] p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Assistant Tabs & Actions
          </h2>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {tabs.length} {tabs.length === 1 ? "tab" : "tabs"}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={tabInput}
          onChange={(e) => setTabInput(e.target.value)}
          placeholder="Open URL or search topic (e.g. youtube.com)"
          aria-label="Open URL or search query in a new tab"
          className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-sm text-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={!tabInput.trim() || isOpening}
          className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isOpening ? "Opening..." : "Open Tab"}</span>
        </button>
      </form>

      {timers.length > 0 && (
        <div className="space-y-2 pt-1">
          {timers.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                t.done
                  ? "border-amber-500 bg-amber-500/10"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#171C24]"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock
                  className={`w-4 h-4 shrink-0 ${
                    t.done ? "text-amber-500" : "text-slate-500 dark:text-slate-400"
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {t.label}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {t.done ? "Timer complete" : formatRemaining(t.remainingSeconds)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismissTimer(t.id)}
                aria-label={`Dismiss timer ${t.label}`}
                className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {tabs.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {tabs.map((tab) => {
              const isSelected = selectedTab?.id === tab.id;
              return (
                <div
                  key={tab.id}
                  className={`inline-flex items-center rounded-xl border text-xs font-semibold shrink-0 transition-colors ${
                    isSelected
                      ? "border-amber-500 bg-amber-500/10 text-slate-950 dark:text-white"
                      : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#171C24] text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    className="min-h-[36px] px-3 py-1.5 flex items-center gap-1.5 max-w-[160px]"
                  >
                    {tab.kind === "search" ? (
                      <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{tab.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloseTab(tab.id)}
                    aria-label={`Close tab ${tab.title}`}
                    className="min-h-[36px] px-2 text-slate-400 hover:text-red-500 flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>

          {selectedTab && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0D10] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selectedTab.title}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {selectedTab.createdAt}
                  </p>
                </div>
                {previewUrl && (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <span>Open External</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>

              {previewUrl ? (
                <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                  <iframe
                    key={previewUrl}
                    src={previewUrl}
                    title={`Web preview: ${selectedTab.title}`}
                    loading="lazy"
                    referrerPolicy="strict-origin-when-cross-origin"
                    className="h-[420px] w-full bg-white"
                  />
                  <p className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                    JavaScript is available in this web preview. Some websites block embedding; use Open External if the page does not load.
                  </p>
                </div>
              ) : selectedTab.summary ? (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedTab.summary}
                </p>
              ) : null}

              {selectedTab.summary && previewUrl && (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedTab.summary}
                </p>
              )}

              {selectedTab.links && selectedTab.links.length > 0 && (
                <ul className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  {selectedTab.links.slice(0, 4).map((link, idx) => {
                    const linkUrl = httpsUrl(link.uri);
                    return linkUrl ? (
                      <li key={`${link.uri}-${idx}`}>
                        <a
                          href={linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1.5 max-w-full"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{link.title}</span>
                        </a>
                      </li>
                    ) : null;
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Say &ldquo;Open a new tab for YouTube&rdquo; or &ldquo;Search latest AI news&rdquo; to launch tabs here.
        </p>
      )}

      {notes.length > 0 && (
        <div
          id="notes-panel"
          className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Notes
            </h3>
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {notes.map((note) => (
              <div
                key={note.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0D10] p-3 flex items-start justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {note.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 whitespace-pre-wrap">
                    {note.body}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyNote(note)}
                    aria-label={`Copy note ${note.title}`}
                    className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(note.id)}
                    aria-label={`Delete note ${note.title}`}
                    className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center text-slate-500 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
                {copiedNoteId === note.id && (
                  <span className="text-[11px] font-medium text-emerald-500 self-center">
                    Copied
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
