import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  ExternalLink,
  Eye,
  FileImage,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  Moon,
  Pause,
  Play,
  Search,
  Send,
  Sparkles,
  Sun,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { GuidanceLog } from "./components/GuidanceLog";
import { WorkspaceTabs } from "./components/WorkspaceTabs";
import {
  AssistantEntry,
  AssistantNote,
  AssistantTimer,
  GroundingLink,
  InputSourceType,
  NavSection,
  VoiceName,
  WorkspaceTab,
} from "./types/omnilens";
import {
  float32ToPcm16Base64,
  PcmAudioPlayer,
  playBase64Wav,
  playTactileTone,
  stopWavPlayback,
} from "./utils/audio";
import { captureJpegBase64 } from "./utils/frameDiff";
import { SAMPLE_SCENES } from "./utils/sampleScenes";

const VOICES: Array<{ id: VoiceName; label: string; note: string }> = [
  { id: "Zephyr", label: "Zephyr", note: "Warm & natural" },
  { id: "Kore", label: "Kore", note: "Clear & steady" },
  { id: "Puck", label: "Puck", note: "Crisp & brisk" },
  { id: "Charon", label: "Charon", note: "Deep & measured" },
  { id: "Fenrir", label: "Fenrir", note: "Direct & resonant" },
];

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function formatTimeNow(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function normalizeUrl(rawUrl?: string, query?: string): string | undefined {
  if (rawUrl && rawUrl.trim()) {
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  }
  if (query && query.trim()) {
    return `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`;
  }
  return undefined;
}

function safeTriggerExternalLink(url: string) {
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } catch {
    // Fallback link remains clickable inside WorkspaceTabs
  }
}

function parseVoiceCommandFromTranscript(
  rawText: string
): { name: string; args: Record<string, unknown> } | null {
  const text = rawText.toLowerCase().trim();
  if (!text) return null;

  if (/\b(exit fullscreen|leave fullscreen|close fullscreen|minimize screen)\b/.test(text)) {
    return { name: "set_fullscreen", args: { enabled: false } };
  }
  if (/\b(go fullscreen|full screen|fullscreen|maximize screen)\b/.test(text)) {
    return { name: "set_fullscreen", args: { enabled: true } };
  }
  if (/\b(share (my )?screen|screen share|switch to screen)\b/.test(text)) {
    return { name: "control_media", args: { action: "share_screen" } };
  }
  if (/\b(use camera|switch to camera)\b/.test(text)) {
    return { name: "control_media", args: { action: "use_camera" } };
  }
  if (/\b(mic on|unmute mic|microphone on|turn on (the )?mic)\b/.test(text)) {
    return { name: "control_media", args: { action: "mic_on" } };
  }
  if (/\b(mic off|mute mic|microphone off|turn off (the )?mic)\b/.test(text)) {
    return { name: "control_media", args: { action: "mic_off" } };
  }
  if (/\b(video on|camera on|turn on (the )?(video|camera))\b/.test(text)) {
    return { name: "control_media", args: { action: "video_on" } };
  }
  if (/\b(video off|camera off|turn off (the )?(video|camera))\b/.test(text)) {
    return { name: "control_media", args: { action: "video_off" } };
  }
  if (/\b(clear (the )?history|delete (the )?history)\b/.test(text)) {
    return { name: "control_media", args: { action: "clear_history" } };
  }
  if (/\b(change (the )?voice|switch (the )?voice|next voice)\b/.test(text)) {
    const matchedVoice = VOICES.find((v) =>
      text.includes(v.id.toLowerCase())
    );
    return {
      name: "control_media",
      args: { action: "change_voice", voiceName: matchedVoice?.id },
    };
  }
  if (/^(stop|stop assistant|omnilens stop)[.!?\s]*$/.test(text)) {
    return { name: "control_media", args: { action: "stop" } };
  }
  return null;
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [activeNav, setActiveNav] = useState<NavSection>("assistant");
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Input source state
  const [sourceType, setSourceType] = useState<InputSourceType>("camera");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [screenShareBlocked, setScreenShareBlocked] = useState<
    "iframe" | "gesture" | "unsupported" | null
  >(null);
  const [streamVersion, setStreamVersion] = useState(0);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(SAMPLE_SCENES[0].id);
  const [uploadedMediaUrl, setUploadedMediaUrl] = useState<string | null>(null);
  const [uploadedIsVideo, setUploadedIsVideo] = useState(false);

  // Live session & hardware controls
  const [isLiveRunning, setIsLiveRunning] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isAskingText, setIsAskingText] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceName, setVoiceName] = useState<VoiceName>("Zephyr");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Prompt input
  const [textPrompt, setTextPrompt] = useState("");
  const [latestReply, setLatestReply] = useState<string>(
    "Ready. Start the Live Assistant, share your screen, or search Google."
  );

  // Workspace state (tabs, notes, timers, history)
  const [tabs, setTabs] = useState<WorkspaceTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [notes, setNotes] = useState<AssistantNote[]>([]);
  const [timers, setTimers] = useState<AssistantTimer[]>([]);
  const [entries, setEntries] = useState<AssistantEntry[]>([]);
  const [replayingId, setReplayingId] = useState<string | null>(null);

  // DOM & WebSocket / Audio refs
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sampleImgRef = useRef<HTMLImageElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeMediaStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const playerRef = useRef<PcmAudioPlayer | null>(null);
  const frameIntervalRef = useRef<number | null>(null);

  // Live transcript accumulator & deduplication refs
  const currentOutputTranscriptRef = useRef<string>("");
  const currentInputTranscriptRef = useRef<string>("");
  const lastCommandRef = useRef<{ key: string; at: number }>({
    key: "",
    at: 0,
  });

  // Mutable refs for closures
  const micEnabledRef = useRef(micEnabled);
  const videoEnabledRef = useRef(videoEnabled);
  const voiceMutedRef = useRef(voiceMuted);
  const voiceNameRef = useRef(voiceName);
  const isLiveRunningRef = useRef(isLiveRunning);

  useEffect(() => {
    micEnabledRef.current = micEnabled;
  }, [micEnabled]);

  useEffect(() => {
    videoEnabledRef.current = videoEnabled;
    if (activeMediaStreamRef.current) {
      activeMediaStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = videoEnabled;
      });
    }
  }, [videoEnabled]);

  useEffect(() => {
    voiceMutedRef.current = voiceMuted;
    playerRef.current?.setMuted(voiceMuted);
    if (voiceMuted) {
      stopWavPlayback();
    }
  }, [voiceMuted]);

  useEffect(() => {
    voiceNameRef.current = voiceName;
  }, [voiceName]);

  useEffect(() => {
    isLiveRunningRef.current = isLiveRunning;
  }, [isLiveRunning]);

  // Apply Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [isDark]);

  // Sync fullscreenchange listener
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        // Only auto-exit if user explicitly pressed Esc from native fullscreen
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Countdown timer ticker
  useEffect(() => {
    const id = window.setInterval(() => {
      setTimers((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.done) return t;
          changed = true;
          const rem = Math.max(0, t.remainingSeconds - 1);
          if (rem === 0) {
            playTactileTone("start", voiceMutedRef.current);
          }
          return { ...t, remainingSeconds: rem, done: rem === 0 };
        });
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const activeSample = useMemo(
    () => SAMPLE_SCENES.find((s) => s.id === selectedSampleId) ?? SAMPLE_SCENES[0],
    [selectedSampleId]
  );

  // Draw canvas-based sample scene when active
  useEffect(() => {
    if (sourceType === "sample" && activeSample.renderCanvas && sampleCanvasRef.current) {
      activeSample.renderCanvas(sampleCanvasRef.current);
    }
  }, [sourceType, activeSample]);

  const stopActiveMediaTracks = useCallback(() => {
    if (activeMediaStreamRef.current) {
      activeMediaStreamRef.current.getTracks().forEach((t) => t.stop());
      activeMediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Ensure <video> srcObject and playback stay synced after React unhides/mounts video
  useEffect(() => {
    const videoEl = videoRef.current;
    const stream = activeMediaStreamRef.current;
    if (
      videoEl &&
      stream &&
      (sourceType === "camera" || sourceType === "screen")
    ) {
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      void videoEl.play().catch(() => {});
    }
  }, [sourceType, streamVersion, videoEnabled]);

  // Start Camera Stream
  const startCamera = useCallback(
    async (targetFacing: "environment" | "user") => {
      setSourceNotice(null);
      setScreenShareBlocked(null);
      stopActiveMediaTracks();

      if (!navigator.mediaDevices?.getUserMedia) {
        setSourceNotice(
          "Camera unavailable in this browser. Switched to Workspace Preview."
        );
        setSourceType("sample");
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        stream.getVideoTracks().forEach((track) => {
          track.enabled = videoEnabledRef.current;
        });

        activeMediaStreamRef.current = stream;
        setStreamVersion((v) => v + 1);
      } catch {
        setSourceNotice(
          "Camera permission denied or unavailable. Switched to Preview mode — you can also share your screen or paste/upload a screenshot."
        );
        setSourceType("sample");
      }
    },
    [stopActiveMediaTracks]
  );

  // Start Screen Share Stream (getDisplayMedia)
  const startScreenShare = useCallback(
    async (fromVoiceOrApi = false) => {
      setSourceNotice(null);
      setScreenShareBlocked(null);

      if (!navigator.mediaDevices?.getDisplayMedia) {
        setScreenShareBlocked("unsupported");
        setSourceNotice(
          "Screen sharing API is unavailable in this browser. Open in a desktop window or paste a screenshot (Ctrl+V)."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            frameRate: { ideal: 15, max: 30 },
          },
          audio: false,
        });

        stopActiveMediaTracks();
        activeMediaStreamRef.current = stream;
        setSourceType("screen");
        setVideoEnabled(true);
        setStreamVersion((v) => v + 1);

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            if (videoRef.current) {
              videoRef.current.srcObject = null;
            }
            activeMediaStreamRef.current = null;
            setSourceType("sample");
            setSourceNotice("Screen sharing ended.");
          };
        }
      } catch (err: unknown) {
        const errName = err instanceof Error ? err.name : "";
        const errMsg = err instanceof Error ? err.message.toLowerCase() : "";

        if (
          errMsg.includes("permissions policy") ||
          errMsg.includes("disallowed") ||
          (errName === "NotAllowedError" &&
            typeof window !== "undefined" &&
            window.self !== window.top &&
            !errMsg.includes("permission denied by user"))
        ) {
          setScreenShareBlocked("iframe");
          setSourceNotice(
            "OS screen capture is blocked inside embedded preview iframes. Open OmniLens in a full browser tab for live screen sharing, or paste any screenshot (Ctrl+V)."
          );
        } else if (
          fromVoiceOrApi ||
          errMsg.includes("user gesture") ||
          errMsg.includes("transient activation")
        ) {
          setScreenShareBlocked("gesture");
          setSourceNotice(
            "Browser security requires a direct click to choose a screen or window."
          );
        } else {
          setSourceNotice("Screen selection cancelled.");
        }
      }
    },
    [stopActiveMediaTracks]
  );

  // Support Ctrl+V / Cmd+V screenshot paste into the viewport
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (!file) continue;
          if (uploadedMediaUrl) {
            URL.revokeObjectURL(uploadedMediaUrl);
          }
          const url = URL.createObjectURL(file);
          setUploadedIsVideo(false);
          setUploadedMediaUrl(url);
          setSourceType("upload");
          setVideoEnabled(true);
          setScreenShareBlocked(null);
          setSourceNotice("Pasted screenshot loaded into live view.");
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [uploadedMediaUrl]);

  useEffect(() => {
    if (sourceType === "camera") {
      void startCamera(facingMode);
    } else if (sourceType !== "screen") {
      stopActiveMediaTracks();
    }
  }, [sourceType, facingMode, startCamera, stopActiveMediaTracks]);

  useEffect(() => {
    return () => {
      stopActiveMediaTracks();
    };
  }, [stopActiveMediaTracks]);

  const getActiveMediaSource = useCallback(():
    | HTMLVideoElement
    | HTMLImageElement
    | HTMLCanvasElement
    | null => {
    if (!videoEnabledRef.current) return null;
    if (sourceType === "camera" || sourceType === "screen") {
      return videoRef.current;
    }
    if (sourceType === "upload") {
      return uploadedIsVideo ? videoRef.current : sampleImgRef.current;
    }
    return activeSample.renderCanvas
      ? sampleCanvasRef.current
      : sampleImgRef.current;
  }, [sourceType, uploadedIsVideo, activeSample]);

  const appendEntry = useCallback(
    (
      role: AssistantEntry["role"],
      text: string,
      opts?: { tag?: string; links?: GroundingLink[] }
    ) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      if (role === "assistant") {
        setLatestReply(trimmed);
      }

      const newEntry: AssistantEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: formatTimeNow(),
        role,
        text: trimmed,
        tag: opts?.tag,
        links: opts?.links,
      };
      setEntries((prev) => [newEntry, ...prev].slice(0, 60));
    },
    []
  );

  // Fullscreen toggle (Native Fullscreen API + seamless expanded fallback)
  const applyFullscreen = useCallback(async (enabled: boolean) => {
    setIsFullscreen(enabled);
    if (enabled) {
      if (
        !document.fullscreenElement &&
        viewportContainerRef.current?.requestFullscreen
      ) {
        try {
          await viewportContainerRef.current.requestFullscreen();
        } catch {
          // Expanded fixed cinema mode remains active seamlessly in iframe
        }
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore
      }
    }
  }, []);

  // Open workspace / external browser tab safely without window.open
  const openWorkspaceTab = useCallback(
    async (opts: {
      title: string;
      url?: string;
      query?: string;
      summary?: string;
      links?: GroundingLink[];
      launchExternal?: boolean;
    }) => {
      const resolvedUrl = normalizeUrl(opts.url, opts.query);
      const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newTab: WorkspaceTab = {
        id,
        title: opts.title.slice(0, 48),
        kind: opts.query && !opts.url ? "search" : "web",
        url: resolvedUrl,
        query: opts.query,
        summary: opts.summary,
        links: opts.links,
        createdAt: formatTimeNow(),
      };

      setTabs((prev) => [newTab, ...prev].slice(0, 12));
      setActiveTabId(id);

      if (opts.launchExternal && resolvedUrl) {
        safeTriggerExternalLink(resolvedUrl);
      }

      // If opened without a pre-fetched summary, fetch grounded context automatically
      if (!opts.summary && (opts.query || opts.url)) {
        try {
          const res = await fetch("/api/assistant/web", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: opts.query,
              url: opts.url ? resolvedUrl : undefined,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            setTabs((prev) =>
              prev.map((t) =>
                t.id === id
                  ? {
                      ...t,
                      summary: data.summary,
                      links: data.sources ?? t.links,
                    }
                  : t
              )
            );
          }
        } catch {
          // keep tab open with external link
        }
      }
    },
    []
  );

  // Stop Live session
  const stopLiveSession = useCallback(async (silent = false) => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }

    if (micProcessorRef.current) {
      micProcessorRef.current.disconnect();
      micProcessorRef.current.onaudioprocess = null;
      micProcessorRef.current = null;
    }
    if (micAudioCtxRef.current && micAudioCtxRef.current.state !== "closed") {
      await micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (playerRef.current) {
      await playerRef.current.close().catch(() => {});
      playerRef.current = null;
    }

    setIsLiveRunning(false);
    setIsConnecting(false);
    if (!silent) {
      playTactileTone("stop", voiceMutedRef.current);
    }
  }, []);

  const speakTextViaTts = useCallback(
    async (text: string, overrideVoice?: VoiceName) => {
      if (voiceMutedRef.current || !text.trim()) return;
      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            voiceName: overrideVoice ?? voiceNameRef.current,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Speech synthesis failed.");
        }
        const data = await res.json();
        if (data.audioBase64 && !voiceMutedRef.current) {
          await playBase64Wav(data.audioBase64);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Audio playback error.";
        setErrorMessage(msg);
      }
    },
    []
  );

  const startLiveSessionRef = useRef<
    ((overrideVoice?: VoiceName, introPrompt?: string) => Promise<void>) | null
  >(null);

  // Unified Action Dispatcher for Live Tool Calls, REST Tool Calls, and Transcripts
  const executeAssistantAction = useCallback(
    async (name: string, args: Record<string, unknown> = {}) => {
      const dedupeKey = `${name}:${JSON.stringify(args)}`;
      const now = Date.now();
      if (
        lastCommandRef.current.key === dedupeKey &&
        now - lastCommandRef.current.at < 1400
      ) {
        return;
      }
      lastCommandRef.current = { key: dedupeKey, at: now };

      if (name === "set_fullscreen") {
        const enabled = Boolean(args.enabled);
        await applyFullscreen(enabled);
        appendEntry(
          "action",
          enabled ? "Entered fullscreen view." : "Exited fullscreen view.",
          { tag: "Display" }
        );
        return;
      }

      if (name === "set_theme") {
        const theme = args.theme === "light" ? "light" : "dark";
        setIsDark(theme === "dark");
        appendEntry("action", `Switched theme to ${theme} mode.`, {
          tag: "Theme",
        });
        return;
      }

      if (name === "open_tab") {
        const title =
          typeof args.title === "string" && args.title.trim()
            ? args.title.trim()
            : typeof args.query === "string"
              ? args.query
              : "New Tab";
        const url = typeof args.url === "string" ? args.url : undefined;
        const query = typeof args.query === "string" ? args.query : undefined;
        const summary =
          typeof args.summary === "string" ? args.summary : undefined;
        const links = Array.isArray(args.links)
          ? (args.links as GroundingLink[])
          : undefined;

        await openWorkspaceTab({
          title,
          url,
          query,
          summary,
          links,
          launchExternal: Boolean(url || query),
        });
        appendEntry("action", `Opened tab: ${title}`, {
          tag: "Tabs",
          links,
        });
        return;
      }

      if (name === "close_tab") {
        const target =
          typeof args.titleOrId === "string"
            ? args.titleOrId.toLowerCase()
            : "";
        if (target === "all") {
          setTabs([]);
          setActiveTabId(null);
          appendEntry("action", "Closed all tabs.", { tag: "Tabs" });
        } else {
          setTabs((prev) => {
            const filtered = target
              ? prev.filter(
                  (t) =>
                    t.id.toLowerCase() !== target &&
                    !t.title.toLowerCase().includes(target)
                )
              : prev.slice(1);
            return filtered;
          });
          appendEntry("action", "Closed tab.", { tag: "Tabs" });
        }
        return;
      }

      if (name === "create_note") {
        const title =
          typeof args.title === "string" ? args.title : "Quick Note";
        const body = typeof args.body === "string" ? args.body : "";
        const newNote: AssistantNote = {
          id: `note-${Date.now()}`,
          title,
          body,
          updatedAt: formatTimeNow(),
        };
        setNotes((prev) => [newNote, ...prev]);
        appendEntry("action", `Saved note: ${title}`, { tag: "Notes" });
        return;
      }

      if (name === "set_timer") {
        const seconds =
          typeof args.seconds === "number" && args.seconds > 0
            ? Math.round(args.seconds)
            : 60;
        const label =
          typeof args.label === "string" && args.label.trim()
            ? args.label.trim()
            : "Timer";
        const newTimer: AssistantTimer = {
          id: `timer-${Date.now()}`,
          label,
          totalSeconds: seconds,
          remainingSeconds: seconds,
          done: false,
        };
        setTimers((prev) => [newTimer, ...prev]);
        appendEntry("action", `Started ${seconds}s timer for "${label}".`, {
          tag: "Timer",
        });
        return;
      }

      if (name === "control_media") {
        const action = typeof args.action === "string" ? args.action : "";
        switch (action) {
          case "stop":
            setLatestReply("Live assistant stopped.");
            await stopLiveSession();
            break;
          case "mic_off":
            setMicEnabled(false);
            appendEntry("action", "Microphone muted.", { tag: "Audio" });
            break;
          case "mic_on":
            setMicEnabled(true);
            appendEntry("action", "Microphone active.", { tag: "Audio" });
            break;
          case "video_off":
            setVideoEnabled(false);
            appendEntry("action", "Video paused.", { tag: "Video" });
            break;
          case "video_on":
            setVideoEnabled(true);
            appendEntry("action", "Video active.", { tag: "Video" });
            break;
          case "share_screen":
            await startScreenShare(true);
            appendEntry("action", "Requested screen sharing.", {
              tag: "Screen",
            });
            break;
          case "use_camera":
            setVideoEnabled(true);
            setSourceType("camera");
            appendEntry("action", "Switched to live camera.", {
              tag: "Camera",
            });
            break;
          case "clear_history":
            setEntries([]);
            setLatestReply("History cleared.");
            break;
          case "describe_now":
            if (wsRef.current?.readyState === WebSocket.OPEN) {
              const source = getActiveMediaSource();
              const jpeg = source ? captureJpegBase64(source, 960, 0.84) : null;
              if (jpeg) {
                wsRef.current.send(JSON.stringify({ type: "video", data: jpeg }));
              }
              wsRef.current.send(
                JSON.stringify({
                  type: "prompt",
                  text: "Describe or summarize what is currently shown on my camera or screen concisely.",
                })
              );
            }
            break;
          case "change_voice": {
            const requested =
              typeof args.voiceName === "string" ? args.voiceName : "";
            const validRequested = VOICES.find(
              (v) => v.id.toLowerCase() === requested.toLowerCase()
            );
            const idx = VOICES.findIndex((v) => v.id === voiceNameRef.current);
            const nextVoice =
              validRequested && validRequested.id !== voiceNameRef.current
                ? validRequested.id
                : VOICES[(idx + 1) % VOICES.length].id;

            setVoiceName(nextVoice);
            voiceNameRef.current = nextVoice;
            appendEntry("action", `Switched voice to ${nextVoice}.`, {
              tag: "Voice",
            });

            if (isLiveRunningRef.current && startLiveSessionRef.current) {
              await stopLiveSession(true);
              await startLiveSessionRef.current(
                nextVoice,
                `Briefly confirm in 5 words that you switched to the ${nextVoice} voice.`
              );
            } else {
              await speakTextViaTts(`Voice switched to ${nextVoice}.`, nextVoice);
            }
            break;
          }
        }
      }
    },
    [
      applyFullscreen,
      appendEntry,
      openWorkspaceTab,
      stopLiveSession,
      startScreenShare,
      getActiveMediaSource,
      speakTextViaTts,
    ]
  );

  // Start Live Multimodal Assistant Session (Gemini 3.8 Live)
  const startLiveSession = useCallback(
    async (overrideVoice?: VoiceName, introPrompt?: string) => {
      if (isLiveRunningRef.current || isConnecting) return;

      const activeVoice = overrideVoice ?? voiceNameRef.current;

      setErrorMessage(null);
      setIsConnecting(true);
      stopWavPlayback();

      const player = new PcmAudioPlayer();
      player.setMuted(voiceMutedRef.current);
      playerRef.current = player;

      currentOutputTranscriptRef.current = "";
      currentInputTranscriptRef.current = "";

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/ws/live?voice=${encodeURIComponent(
        activeVoice
      )}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                channelCount: 1,
                sampleRate: 16000,
                echoCancellation: true,
                noiseSuppression: true,
              },
            });
            micStreamRef.current = micStream;

            const inputCtx = new AudioContext({ sampleRate: 16000 });
            micAudioCtxRef.current = inputCtx;
            const source = inputCtx.createMediaStreamSource(micStream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            micProcessorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (!micEnabledRef.current) return;
              if (ws.readyState !== WebSocket.OPEN) return;
              const channel = e.inputBuffer.getChannelData(0);
              const base64 = float32ToPcm16Base64(channel);
              ws.send(JSON.stringify({ type: "audio", data: base64 }));
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
          } catch {
            setMicEnabled(false);
          }
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === "ready") {
            setIsConnecting(false);
            setIsLiveRunning(true);
            playTactileTone("start", voiceMutedRef.current);

            if (introPrompt && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "prompt", text: introPrompt }));
            }

            // Stream 1 FPS context frames silently so the assistant always knows what's on screen/camera
            frameIntervalRef.current = window.setInterval(() => {
              if (ws.readyState !== WebSocket.OPEN) return;
              if (!videoEnabledRef.current) return;
              const source = getActiveMediaSource();
              if (!source) return;
              const jpegBase64 = captureJpegBase64(source, 896, 0.78);
              if (jpegBase64) {
                ws.send(JSON.stringify({ type: "video", data: jpegBase64 }));
              }
            }, 1000);
          } else if (msg.type === "assistantAction") {
            void executeAssistantAction(msg.name, msg.args ?? {});
          } else if (msg.type === "audio" && msg.data) {
            playerRef.current?.enqueueBase64(msg.data);
          } else if (msg.type === "outputTranscript" && msg.text) {
            currentOutputTranscriptRef.current += msg.text;
            setLatestReply(currentOutputTranscriptRef.current.trim());
          } else if (msg.type === "inputTranscript" && msg.text) {
            currentInputTranscriptRef.current += msg.text;
          } else if (msg.type === "turnComplete") {
            const userSpoken = currentInputTranscriptRef.current.trim();
            if (userSpoken) {
              appendEntry("user", userSpoken);
              const fallbackCmd = parseVoiceCommandFromTranscript(userSpoken);
              if (fallbackCmd) {
                void executeAssistantAction(fallbackCmd.name, fallbackCmd.args);
              }
              currentInputTranscriptRef.current = "";
            }
            const assistantSpoken = currentOutputTranscriptRef.current.trim();
            if (assistantSpoken) {
              appendEntry("assistant", assistantSpoken);
              currentOutputTranscriptRef.current = "";
            }
          } else if (msg.type === "interrupted") {
            playerRef.current?.interrupt();
            if (currentOutputTranscriptRef.current.trim()) {
              appendEntry("assistant", currentOutputTranscriptRef.current.trim());
              currentOutputTranscriptRef.current = "";
            }
          } else if (msg.type === "error") {
            setErrorMessage(msg.message || "Gemini Live encountered an error.");
            void stopLiveSession();
          } else if (msg.type === "closed") {
            void stopLiveSession();
          }
        } catch {
          // ignore malformed JSON
        }
      };

      ws.onerror = () => {
        setErrorMessage("WebSocket connection to OmniLens Live failed.");
        void stopLiveSession();
      };

      ws.onclose = () => {
        if (isLiveRunningRef.current) {
          void stopLiveSession();
        }
      };
    },
    [
      isConnecting,
      getActiveMediaSource,
      appendEntry,
      stopLiveSession,
      executeAssistantAction,
    ]
  );

  useEffect(() => {
    startLiveSessionRef.current = startLiveSession;
  }, [startLiveSession]);

  // Wake-phrase SpeechRecognition listener when Live Assistant is running with mic muted
  useEffect(() => {
    if (!isLiveRunning || micEnabled) return;

    const SpeechRecCtor =
      (window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      }).SpeechRecognition ||
      (window as unknown as {
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      }).webkitSpeechRecognition;

    if (!SpeechRecCtor) return;

    let active = true;
    const recognition = new SpeechRecCtor();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      const lastIdx = event.results.length - 1;
      if (lastIdx < 0) return;
      const transcript = event.results[lastIdx][0]?.transcript ?? "";
      const cmd = parseVoiceCommandFromTranscript(transcript);
      if (cmd) {
        void executeAssistantAction(cmd.name, cmd.args);
      }
    };

    recognition.onerror = () => {};
    recognition.onend = () => {
      if (active && isLiveRunningRef.current && !micEnabledRef.current) {
        try {
          recognition.start();
        } catch {
          // ignore
        }
      }
    };

    try {
      recognition.start();
    } catch {
      // ignore
    }

    return () => {
      active = false;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    };
  }, [isLiveRunning, micEnabled, executeAssistantAction]);

  useEffect(() => {
    return () => {
      void stopLiveSession(true);
    };
  }, [stopLiveSession]);

  // Send a typed prompt or Google Search request
  const handleAskPrompt = useCallback(
    async (customPrompt?: string, forceWebSearch = false) => {
      const query = (customPrompt ?? textPrompt).trim();
      if (!query || isAskingText) return;

      if (!customPrompt) {
        setTextPrompt("");
      }

      setErrorMessage(null);
      appendEntry("user", query, forceWebSearch ? { tag: "Google Search" } : undefined);

      const source = getActiveMediaSource();
      const jpegBase64 = source ? captureJpegBase64(source, 1024, 0.84) : null;

      // If Live Assistant is active, send right into the Live stream so it answers aloud seamlessly
      if (isLiveRunningRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
        if (jpegBase64 && !forceWebSearch) {
          wsRef.current.send(JSON.stringify({ type: "video", data: jpegBase64 }));
        }
        wsRef.current.send(
          JSON.stringify({
            type: "prompt",
            text: forceWebSearch
              ? `Use Google Search via search_web to answer this and tell me the result: ${query}`
              : query,
          })
        );
        return;
      }

      if (!forceWebSearch) {
        const directCmd = parseVoiceCommandFromTranscript(query);
        if (directCmd) {
          await executeAssistantAction(directCmd.name, directCmd.args);
          return;
        }
      }

      setIsAskingText(true);
      try {
        const res = await fetch("/api/assistant/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: query,
            imageBase64: forceWebSearch ? undefined : (jpegBase64 ?? undefined),
            mimeType: "image/jpeg",
            useWebSearch: forceWebSearch,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Assistant request failed.");
        }

        if (Array.isArray(data.actions)) {
          for (const act of data.actions) {
            await executeAssistantAction(act.name, act.args ?? {});
          }
        }

        if (data.reply) {
          appendEntry("assistant", data.reply, {
            tag: forceWebSearch ? "Google Search" : undefined,
            links: Array.isArray(data.sources) ? data.sources : undefined,
          });
          await speakTextViaTts(data.reply);
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : "Failed to reach assistant.";
        setErrorMessage(msg);
      } finally {
        setIsAskingText(false);
      }
    },
    [
      textPrompt,
      isAskingText,
      appendEntry,
      getActiveMediaSource,
      executeAssistantAction,
      speakTextViaTts,
    ]
  );

  // Quick Tab creator from WorkspaceTabs form
  const handleCreateQuickTab = useCallback(
    async (input: string) => {
      const looksLikeDomain =
        /^https?:\/\//i.test(input) ||
        (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(input) && !input.includes(" "));

      if (looksLikeDomain) {
        const url = normalizeUrl(input);
        await openWorkspaceTab({
          title: input.replace(/^https?:\/\//i, ""),
          url,
          launchExternal: true,
        });
        appendEntry("action", `Opened tab: ${input}`, { tag: "Tabs" });
      } else {
        await openWorkspaceTab({
          title: input,
          query: input,
          launchExternal: true,
        });
        appendEntry("action", `Searched & opened tab: ${input}`, {
          tag: "Search",
        });
      }
    },
    [openWorkspaceTab, appendEntry]
  );

  const handleReplayEntry = useCallback(
    async (entry: AssistantEntry) => {
      setReplayingId(entry.id);
      try {
        await speakTextViaTts(entry.text);
      } finally {
        setReplayingId(null);
      }
    },
    [speakTextViaTts]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (uploadedMediaUrl) {
      URL.revokeObjectURL(uploadedMediaUrl);
    }
    const url = URL.createObjectURL(file);
    setUploadedIsVideo(file.type.startsWith("video/"));
    setUploadedMediaUrl(url);
    setSourceType("upload");
    setVideoEnabled(true);
    setSourceNotice(null);
  };

  const handleVoiceSelectChange = (nextVoice: VoiceName) => {
    setVoiceName(nextVoice);
    voiceNameRef.current = nextVoice;
    if (isLiveRunning) {
      void (async () => {
        await stopLiveSession(true);
        await startLiveSession(
          nextVoice,
          `Briefly confirm in 5 words that you switched to the ${nextVoice} voice.`
        );
      })();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0D10] text-slate-950 dark:text-slate-50">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="h-14 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B0D10]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#assistant-view"
            className="text-lg font-bold tracking-tight text-slate-950 dark:text-slate-50 whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <Eye className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
            <span>OmniLens</span>
          </a>

          <nav
            aria-label="Primary sections"
            className="hidden sm:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => {
                setActiveNav("assistant");
                document
                  .getElementById("assistant-view")
                  ?.scrollIntoView({ behavior: "smooth" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                activeNav === "assistant"
                  ? "text-slate-950 dark:text-white underline underline-offset-4 decoration-amber-500 decoration-2"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white"
              }`}
            >
              Assistant
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveNav("tabs");
                document
                  .getElementById("workspace-tabs")
                  ?.scrollIntoView({ behavior: "smooth" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                activeNav === "tabs"
                  ? "text-slate-950 dark:text-white underline underline-offset-4 decoration-amber-500 decoration-2"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white"
              }`}
            >
              Tabs
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveNav("history");
                document
                  .getElementById("history-panel")
                  ?.scrollIntoView({ behavior: "smooth" });
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                activeNav === "history"
                  ? "text-slate-950 dark:text-white underline underline-offset-4 decoration-amber-500 decoration-2"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white"
              }`}
            >
              History
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={
                isDark ? "Switch to Daylight light theme" : "Switch to Obsidian dark theme"
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#171C24] text-xs font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              {isDark ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <span>Daylight</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
                  <span>Obsidian</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <main
        id="assistant-view"
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6"
      >
        {errorMessage && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-4 py-3 flex items-center justify-between gap-4 text-sm text-red-900 dark:text-red-200"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="min-h-[36px] px-3 font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Live Viewport + Prompt Bar + Media Controls */}
          <div className="lg:col-span-7 space-y-4">
            {/* Viewport Surface (supports full-viewport / native Fullscreen) */}
            <div
              ref={viewportContainerRef}
              className={
                isFullscreen
                  ? "fixed inset-0 z-50 bg-[#0B0D10] flex flex-col justify-between"
                  : "relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 aspect-[4/3] w-full"
              }
            >
              <video
                ref={videoRef}
                src={
                  sourceType === "upload" && uploadedIsVideo
                    ? uploadedMediaUrl ?? undefined
                    : undefined
                }
                autoPlay
                loop={sourceType === "upload" && uploadedIsVideo}
                playsInline
                muted
                onLoadedMetadata={() => {
                  void videoRef.current?.play().catch(() => {});
                }}
                className={`${
                  isFullscreen || sourceType === "screen"
                    ? "w-full h-full object-contain"
                    : "w-full h-full object-cover"
                } ${
                  videoEnabled &&
                  (sourceType === "camera" ||
                    sourceType === "screen" ||
                    (sourceType === "upload" && uploadedIsVideo))
                    ? "block"
                    : "hidden"
                }`}
              />

              <img
                ref={sampleImgRef}
                src={
                  sourceType === "upload" && !uploadedIsVideo
                    ? uploadedMediaUrl ?? undefined
                    : sourceType === "sample" && activeSample.imageUrl
                      ? activeSample.imageUrl
                      : undefined
                }
                alt={
                  sourceType === "sample"
                    ? `${activeSample.title}: ${activeSample.subtitle}`
                    : "Uploaded media frame"
                }
                referrerPolicy="no-referrer"
                className={`${
                  isFullscreen ? "w-full h-full object-contain" : "w-full h-full object-cover"
                } ${
                  videoEnabled &&
                  ((sourceType === "sample" && Boolean(activeSample.imageUrl)) ||
                    (sourceType === "upload" && !uploadedIsVideo))
                    ? "block"
                    : "hidden"
                }`}
              />

              <canvas
                ref={sampleCanvasRef}
                aria-label="Workspace preview slide"
                className={`${
                  isFullscreen ? "w-full h-full object-contain" : "w-full h-full object-cover"
                } ${
                  videoEnabled &&
                  sourceType === "sample" &&
                  Boolean(activeSample.renderCanvas)
                    ? "block"
                    : "hidden"
                }`}
              />

              {!videoEnabled && (
                <div className="absolute inset-0 bg-[#12161C] flex flex-col items-center justify-center p-6 text-center">
                  <VideoOff
                    className="w-10 h-10 text-slate-400 mb-3"
                    aria-hidden="true"
                  />
                  <p className="text-base font-semibold text-white">
                    Video Paused
                  </p>
                  <p className="mt-1 text-xs text-slate-400 max-w-xs">
                    Voice assistant stays active. Tap Video On or say &ldquo;Video on&rdquo; to resume visual input.
                  </p>
                </div>
              )}

              {/* Top Overlay Strip */}
              <div className="absolute top-0 inset-x-0 p-3 sm:p-4 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-white">
                  {isLiveRunning && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {isConnecting
                      ? "Connecting Assistant"
                      : isLiveRunning
                        ? sourceType === "screen"
                          ? "Live · Screen Shared"
                          : !videoEnabled
                            ? "Live · Voice Only"
                            : "Live · Listening & Watching"
                        : isAskingText
                          ? "Thinking"
                          : "Assistant Ready"}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-xs font-mono text-slate-200">
                    {!videoEnabled
                      ? "Video Off"
                      : sourceType === "screen"
                        ? "Screen Share"
                        : sourceType === "camera"
                          ? facingMode === "environment"
                            ? "Rear Camera"
                            : "Front Camera"
                          : sourceType === "upload"
                            ? "Uploaded Media"
                            : activeSample.title}
                  </span>

                  <button
                    type="button"
                    onClick={() => void applyFullscreen(!isFullscreen)}
                    aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                    className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-black/50 hover:bg-black/75 text-white border border-white/15 flex items-center gap-1.5 text-xs font-semibold transition-colors"
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Exit</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Fullscreen</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Bottom Caption Scrim + Fullscreen Floating Controls */}
              <div className="absolute bottom-0 inset-x-0 p-4 sm:p-5 bg-gradient-to-t from-black/90 via-black/70 to-transparent space-y-3">
                <p className="text-base sm:text-lg font-semibold text-white leading-snug text-balance">
                  {latestReply}
                </p>

                {isFullscreen && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (isLiveRunning) {
                          void stopLiveSession();
                        } else {
                          void startLiveSession();
                        }
                      }}
                      className={`min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center gap-2 ${
                        isLiveRunning
                          ? "bg-red-600 text-white"
                          : "bg-amber-500 text-slate-950"
                      }`}
                    >
                      {isLiveRunning ? (
                        <>
                          <Pause className="w-4 h-4" aria-hidden="true" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4" aria-hidden="true" />
                          <span>Start Live</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setMicEnabled((m) => !m)}
                      className="min-h-[42px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      {micEnabled ? (
                        <Mic className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <MicOff className="w-4 h-4 text-red-400" aria-hidden="true" />
                      )}
                      <span>{micEnabled ? "Mic On" : "Mic Off"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setVideoEnabled((v) => !v)}
                      className="min-h-[42px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      {videoEnabled ? (
                        <Video className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <VideoOff className="w-4 h-4 text-red-400" aria-hidden="true" />
                      )}
                      <span>{videoEnabled ? "Video On" : "Video Off"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void startScreenShare()}
                      className="min-h-[42px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Monitor className="w-4 h-4 text-sky-400" aria-hidden="true" />
                      <span>Share Screen</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {(sourceNotice || screenShareBlocked) && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                <span className="flex-1 min-w-[200px]">
                  {sourceNotice}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {screenShareBlocked === "gesture" && (
                    <button
                      type="button"
                      onClick={() => void startScreenShare(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                    >
                      <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Click to Pick Screen</span>
                    </button>
                  )}
                  {(screenShareBlocked === "iframe" ||
                    screenShareBlocked === "unsupported") && (
                    <a
                      href={typeof window !== "undefined" ? window.location.href : "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <span>Open Full Window for Screen Share</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Primary Control Deck + Ask Bar */}
            <section
              aria-label="Assistant controls"
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161C] p-4 space-y-3"
            >
              {/* Start / Stop Live Assistant */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (isLiveRunning) {
                      void stopLiveSession();
                    } else {
                      void startLiveSession();
                    }
                  }}
                  disabled={isConnecting}
                  className={`sm:col-span-8 min-h-[52px] px-5 py-3 rounded-xl font-bold text-base flex items-center justify-center gap-2.5 transition-transform active:scale-[0.99] whitespace-nowrap ${
                    isLiveRunning
                      ? "bg-red-600 hover:bg-red-700 text-white"
                      : "bg-amber-500 hover:bg-amber-400 text-slate-950"
                  } disabled:opacity-60`}
                >
                  {isLiveRunning ? (
                    <>
                      <Pause className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span>Stop Live Assistant</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span>
                        {isConnecting ? "Connecting..." : "Start Live Assistant"}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void handleAskPrompt(
                      "Look at the current camera or screen view and tell me what stands out or how you can help."
                    )
                  }
                  disabled={isAskingText}
                  className="sm:col-span-4 min-h-[52px] px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                  <span>Ask About View</span>
                </button>
              </div>

              {/* Typed Multimodal & Google Search Prompt Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAskPrompt(undefined, false);
                }}
                className="flex flex-wrap sm:flex-nowrap items-center gap-2"
              >
                <input
                  type="text"
                  value={textPrompt}
                  onChange={(e) => setTextPrompt(e.target.value)}
                  placeholder="Ask anything, search Google, open a tab, go fullscreen, or Ctrl+V a screenshot..."
                  aria-label="Ask OmniLens assistant"
                  className="flex-1 min-w-[200px] min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => void handleAskPrompt(undefined, true)}
                    disabled={!textPrompt.trim() || isAskingText}
                    aria-label="Search Google and speak answer"
                    className="flex-1 sm:flex-initial min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    <Search className="w-4 h-4 text-amber-500" aria-hidden="true" />
                    <span>Google</span>
                  </button>
                  <button
                    type="submit"
                    disabled={!textPrompt.trim() || isAskingText}
                    aria-label="Send prompt"
                    className="flex-1 sm:flex-initial min-h-[46px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>{isAskingText ? "Working..." : "Send"}</span>
                  </button>
                </div>
              </form>

              {/* Hardware & Screen Toggles */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMicEnabled((m) => !m)}
                  aria-pressed={micEnabled}
                  className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
                    micEnabled
                      ? "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      : "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                  }`}
                >
                  {micEnabled ? (
                    <>
                      <Mic className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                      <span>Mic On</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Mic Off</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setVideoEnabled((v) => !v)}
                  aria-pressed={videoEnabled}
                  className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
                    videoEnabled
                      ? "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      : "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                  }`}
                >
                  {videoEnabled ? (
                    <>
                      <Video className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                      <span>Video On</span>
                    </>
                  ) : (
                    <>
                      <VideoOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Video Off</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void startScreenShare()}
                  className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
                    sourceType === "screen"
                      ? "border-amber-500 bg-amber-500/10 text-slate-950 dark:text-white"
                      : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <Monitor className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                  <span>Share Screen</span>
                </button>

                <button
                  type="button"
                  onClick={() => setVoiceMuted((v) => !v)}
                  aria-pressed={!voiceMuted}
                  className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
                    !voiceMuted
                      ? "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      : "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                  }`}
                >
                  {voiceMuted ? (
                    <>
                      <VolumeX className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Voice Off</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                      <span>Voice On</span>
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* Input Source Switcher */}
            <section
              aria-label="Video input sources"
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161C] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Visual Input Source
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setVideoEnabled(true);
                      if (sourceType === "camera") {
                        setFacingMode((f) =>
                          f === "environment" ? "user" : "environment"
                        );
                      } else {
                        setSourceType("camera");
                      }
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      sourceType === "camera"
                        ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950"
                        : "border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    {sourceType === "camera" ? (
                      <>
                        <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Flip Camera</span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Use Camera</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      sourceType === "upload"
                        ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950"
                        : "border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <FileImage className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Upload Photo / Video</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*"
                    onChange={handleFileUpload}
                    className="hidden"
                    aria-label="Upload photo or video"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SAMPLE_SCENES.map((scene) => {
                  const selected =
                    sourceType === "sample" && selectedSampleId === scene.id;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => {
                        setSelectedSampleId(scene.id);
                        setSourceType("sample");
                        setVideoEnabled(true);
                        setSourceNotice(null);
                      }}
                      className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors ${
                        selected
                          ? "border-amber-500 bg-amber-500/10 text-slate-950 dark:text-white"
                          : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#171C24] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">
                        {scene.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {scene.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column: Workspace Tabs & Actions + Voice Settings + History */}
          <div className="lg:col-span-5 space-y-4">
            <WorkspaceTabs
              tabs={tabs}
              activeTabId={activeTabId}
              onSelectTab={setActiveTabId}
              onCloseTab={(id) =>
                setTabs((prev) => prev.filter((t) => t.id !== id))
              }
              onCreateQuickTab={handleCreateQuickTab}
              notes={notes}
              onDeleteNote={(id) =>
                setNotes((prev) => prev.filter((n) => n.id !== id))
              }
              timers={timers}
              onDismissTimer={(id) =>
                setTimers((prev) => prev.filter((t) => t.id !== id))
              }
            />

            {/* Voice & Command Reference */}
            <section
              aria-label="Assistant preferences"
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161C] p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Assistant Voice
                </h2>
                <button
                  type="button"
                  onClick={() => void applyFullscreen(!isFullscreen)}
                  className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                >
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isFullscreen ? "Exit Fullscreen" : "Go Fullscreen"}</span>
                </button>
              </div>

              <select
                id="voice-select"
                aria-label="Select assistant voice"
                value={voiceName}
                onChange={(e) =>
                  handleVoiceSelectChange(e.target.value as VoiceName)
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#171C24] text-sm font-medium text-slate-900 dark:text-slate-100"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {v.note}
                  </option>
                ))}
              </select>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Try saying or typing: &ldquo;Go fullscreen&rdquo; · &ldquo;Share my screen&rdquo; · &ldquo;Open a new tab for YouTube&rdquo; · &ldquo;Search latest AI news&rdquo; · &ldquo;Take a note&rdquo; · &ldquo;Set a 1 minute timer&rdquo; · &ldquo;Change the voice&rdquo; · &ldquo;Mic off&rdquo; · &ldquo;Stop&rdquo;
              </p>
            </section>

            <div id="history-panel">
              <GuidanceLog
                entries={entries}
                onReplay={handleReplayEntry}
                onDeleteEntry={(id) =>
                  setEntries((prev) => prev.filter((item) => item.id !== id))
                }
                onClearAll={() => {
                  setEntries([]);
                  setLatestReply("History cleared.");
                }}
                isReplayingId={replayingId}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
