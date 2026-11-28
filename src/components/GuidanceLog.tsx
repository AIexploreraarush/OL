import { ExternalLink, Trash2, Volume2 } from "lucide-react";
import { AssistantEntry } from "../types/omnilens";

interface GuidanceLogProps {
  entries: AssistantEntry[];
  onReplay: (entry: AssistantEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
  isReplayingId: string | null;
}

function formatRoleLabel(role: AssistantEntry["role"]): string {
  switch (role) {
    case "user":
      return "You";
    case "action":
      return "Action";
    default:
      return "OmniLens";
  }
}

export function GuidanceLog({
  entries,
  onReplay,
  onDeleteEntry,
  onClearAll,
  isReplayingId,
}: GuidanceLogProps) {
  return (
    <section
      aria-label="Conversation history"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161C] flex flex-col"
    >
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            Conversation History
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            · {entries.length} {entries.length === 1 ? "item" : "items"}
          </span>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            aria-label="Delete all conversation history"
            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] hover:bg-red-50 dark:hover:bg-red-950/40 hover:border-red-300 dark:hover:border-red-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No conversation history yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Start the Live Assistant, share your screen, or ask a question below.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[360px] overflow-y-auto">
          {entries.map((entry) => {
            const isUser = entry.role === "user";
            const isAction = entry.role === "action";

            return (
              <li
                key={entry.id}
                className="px-5 py-3.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span
                      className={`font-semibold ${
                        isUser
                          ? "text-sky-600 dark:text-sky-400"
                          : isAction
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {formatRoleLabel(entry.role)}
                    </span>
                    {entry.tag && (
                      <>
                        <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {entry.tag}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {entry.timestamp}
                    </span>
                  </div>

                  <p className="text-sm sm:text-base font-medium leading-snug text-slate-900 dark:text-slate-100">
                    {entry.text}
                  </p>

                  {entry.links && entry.links.length > 0 && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
                      {entry.links.slice(0, 3).map((link, idx) => (
                        <a
                          key={`${link.uri}-${idx}`}
                          href={link.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 max-w-[220px]"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{link.title}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {entry.role === "assistant" && (
                    <button
                      type="button"
                      onClick={() => onReplay(entry)}
                      disabled={isReplayingId === entry.id}
                      aria-label={`Replay response: ${entry.text}`}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    aria-label={`Delete entry: ${entry.text}`}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-slate-500 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:border-red-300 dark:hover:border-red-800 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
