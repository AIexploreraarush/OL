import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import {
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

const ALLOWED_VOICES = new Set(["Zephyr", "Kore", "Puck", "Charon", "Fenrir"]);

const OMNILENS_ASSISTANT_INSTRUCTION = `You are OmniLens, an intelligent, responsive real-time multimodal AI assistant with full Google Search web access.
You can see the user's live camera or shared screen, hear their voice, search Google for live web information, read URLs, open tabs, take notes, set timers, and control the app screen and settings.

CORE BEHAVIORS:
1. Be a natural, helpful, conversational AI assistant—warm, sharp, and concise (1-3 crisp sentences unless the user asks for detail).
2. Do NOT give unsolicited safety/hazard warnings or spatial navigation callouts unless the user specifically asks what is around them.
3. NEVER state or announce the current time of day unless the user explicitly asks what time it is.
4. GOOGLE WEB ACCESS: Whenever the user asks about news, weather, live facts, sports, prices, recent events, people, places, or says "search" / "Google" / "look up", IMMEDIATELY call the search_web tool (or summarize_url for a specific link) and tell them the answer clearly.
5. APP & SCREEN CONTROL: When the user asks to control the app or screen—such as "go fullscreen", "exit fullscreen", "open a new tab", "share my screen", "use camera", "change the voice", "mic on/off", "video on/off", "stop", "create a note", "set a timer", or "clear history"—immediately invoke the matching tool.
6. When the user is silent and hasn't asked anything, remain quiet until addressed.`;

const ASSISTANT_TOOLS: FunctionDeclaration[] = [
  {
    name: "control_media",
    description:
      "Controls OmniLens microphone, video, voice selection, screen share/camera input, or stops the session.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            'One of: "mic_on", "mic_off", "video_on", "video_off", "change_voice", "stop", "describe_now", "clear_history", "share_screen", "use_camera".',
        },
        voiceName: {
          type: Type.STRING,
          description:
            'Optional voice name when action is "change_voice": "Zephyr", "Kore", "Puck", "Charon", or "Fenrir".',
        },
      },
      required: ["action"],
    },
  },
  {
    name: "set_fullscreen",
    description: "Enters or exits fullscreen mode for the OmniLens workspace.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: {
          type: Type.BOOLEAN,
          description: "True to enter fullscreen, false to exit fullscreen.",
        },
      },
      required: ["enabled"],
    },
  },
  {
    name: "set_theme",
    description: "Switches the UI color theme between dark and light mode.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        theme: {
          type: Type.STRING,
          description: 'Either "dark" or "light".',
        },
      },
      required: ["theme"],
    },
  },
  {
    name: "open_tab",
    description:
      "Opens a new workspace/browser tab for a website URL or a web search topic.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: "Short readable title for the tab.",
        },
        url: {
          type: Type.STRING,
          description:
            "Full https URL to open (e.g. https://www.youtube.com or https://news.ycombinator.com). If omitted, provide query.",
        },
        query: {
          type: Type.STRING,
          description:
            "Search query if the user wants to search or open a topic without a specific URL.",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "close_tab",
    description: "Closes an open workspace tab or clears all tabs.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        titleOrId: {
          type: Type.STRING,
          description:
            'Tab title or ID to close, or "all" to close all opened tabs.',
        },
      },
    },
  },
  {
    name: "search_web",
    description:
      "Searches the live web via Google Search for up-to-date answers, facts, news, weather, or links.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "The web search query.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "summarize_url",
    description: "Reads and summarizes the contents of a specific webpage URL.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: "The https URL to read.",
        },
        focus: {
          type: Type.STRING,
          description: "Optional specific question about the page.",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "create_note",
    description: "Saves a structured note into the user's OmniLens Notes panel.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: "Short note title.",
        },
        body: {
          type: Type.STRING,
          description: "Note content.",
        },
      },
      required: ["title", "body"],
    },
  },
  {
    name: "set_timer",
    description: "Starts a countdown timer with a spoken/chime alert.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        seconds: {
          type: Type.INTEGER,
          description: "Duration in seconds (e.g. 60 for 1 minute).",
        },
        label: {
          type: Type.STRING,
          description: "What the timer is for.",
        },
      },
      required: ["seconds", "label"],
    },
  },
];

function getGenAIClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Check the Settings > Secrets panel."
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function parseApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : "Request failed.";
  try {
    const parsed = JSON.parse(raw);
    const code = parsed?.error?.code;
    const msg = parsed?.error?.message;
    if (typeof msg === "string" && msg) {
      return {
        status: typeof code === "number" && code >= 400 ? code : 500,
        message: msg,
      };
    }
  } catch {
    // not JSON
  }
  return { status: 500, message: raw };
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const { status } = parseApiError(err);
      if ((status === 429 || status === 503) && attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function runWebSearch(query: string) {
  const ai = getGenAIClient("v1beta");
  const response = await withRetry(() =>
    ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: query,
      config: {
        systemInstruction:
          "You are a Google Search-grounded assistant. Answer concisely and accurately in 2-4 crisp sentences based on live Google Search results.",
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        tools: [{ googleSearch: {} }],
      },
    })
  );

  const groundingMeta = response.candidates?.[0]?.groundingMetadata;
  const chunks = groundingMeta?.groundingChunks ?? [];
  const sources = chunks
    .map((c) => c.web)
    .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
    .map((w) => ({
      uri: w.uri,
      title: w.title || w.uri,
    }));

  return {
    summary: (response.text ?? "").trim() || "No summary returned.",
    sources,
    searchQueries: groundingMeta?.webSearchQueries ?? [],
  };
}

async function runUrlSummary(url: string, focus?: string) {
  const ai = getGenAIClient("v1beta");
  const prompt = focus
    ? `Based on ${url}, answer concisely: ${focus}`
    : `Summarize the main points of ${url} in 3 crisp sentences.`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        tools: [{ urlContext: {} }],
      },
    })
  );

  return {
    summary: (response.text ?? "").trim() || "Unable to read that URL.",
    sources: [{ title: url, uri: url }],
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "omnilens-assistant" });
  });

  // Multimodal AI assistant endpoint (text + optional camera/screen frame + tools + web search)
  app.post("/api/assistant/ask", async (req, res) => {
    try {
      const {
        prompt,
        imageBase64,
        mimeType = "image/jpeg",
        useWebSearch = false,
      } = req.body ?? {};

      if (
        (!prompt || typeof prompt !== "string" || !prompt.trim()) &&
        !imageBase64
      ) {
        res.status(400).json({ error: "Provide a prompt or an image frame." });
        return;
      }

      if (useWebSearch && typeof prompt === "string" && prompt.trim()) {
        const result = await runWebSearch(prompt.trim());
        res.json({
          reply: result.summary,
          sources: result.sources,
          actions: [
            {
              name: "open_tab",
              args: {
                title: prompt.trim(),
                query: prompt.trim(),
                summary: result.summary,
                links: result.sources,
              },
            },
          ],
        });
        return;
      }

      const ai = getGenAIClient("v1beta");
      const parts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      > = [];

      if (imageBase64 && typeof imageBase64 === "string") {
        parts.push({
          inlineData: { mimeType, data: imageBase64 },
        });
      }

      parts.push({
        text:
          typeof prompt === "string" && prompt.trim()
            ? prompt.trim()
            : "Briefly describe what you see and ask how you can help.",
      });

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: { parts },
          config: {
            systemInstruction: OMNILENS_ASSISTANT_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ functionDeclarations: ASSISTANT_TOOLS }],
          },
        })
      );

      const functionCalls = response.functionCalls ?? [];
      const clientActions: Array<{
        name: string;
        args: Record<string, unknown>;
      }> = [];
      let extraSources: Array<{ title: string; uri: string }> = [];
      let fallbackReply = "";

      for (const call of functionCalls) {
        const args = (call.args ?? {}) as Record<string, unknown>;
        if (call.name === "search_web" && typeof args.query === "string") {
          const result = await runWebSearch(args.query);
          fallbackReply = result.summary;
          extraSources = result.sources;
          clientActions.push({
            name: "open_tab",
            args: {
              title: args.query,
              query: args.query,
              summary: result.summary,
              links: result.sources,
            },
          });
        } else if (call.name === "summarize_url" && typeof args.url === "string") {
          const result = await runUrlSummary(
            args.url,
            typeof args.focus === "string" ? args.focus : undefined
          );
          fallbackReply = result.summary;
          extraSources = result.sources;
          clientActions.push({
            name: "open_tab",
            args: {
              title: args.url,
              url: args.url,
              summary: result.summary,
              links: result.sources,
            },
          });
        } else if (call.name) {
          clientActions.push({ name: call.name, args });
        }
      }

      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const groundingSources = chunks
        .map((c) => c.web)
        .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
        .map((w) => ({
          uri: w.uri,
          title: w.title || w.uri,
        }));

      const replyText =
        (response.text ?? "").trim() ||
        fallbackReply ||
        (clientActions.length > 0 ? "Done." : "");

      res.json({
        reply: replyText,
        sources: [...groundingSources, ...extraSources],
        actions: clientActions,
      });
    } catch (err: unknown) {
      const { status, message } = parseApiError(err);
      console.error("Assistant ask error:", err);
      res.status(status).json({ error: message });
    }
  });

  // Web search & URL summary API for tabs and quick lookups
  app.post("/api/assistant/web", async (req, res) => {
    try {
      const { query, url, focus } = req.body ?? {};
      if (typeof url === "string" && url.trim()) {
        const result = await runUrlSummary(url.trim(), focus);
        res.json(result);
        return;
      }
      if (typeof query === "string" && query.trim()) {
        const result = await runWebSearch(query.trim());
        res.json(result);
        return;
      }
      res.status(400).json({ error: "Provide a query or url." });
    } catch (err: unknown) {
      const { status, message } = parseApiError(err);
      console.error("Web lookup error:", err);
      res.status(status).json({ error: message });
    }
  });

  // High-clarity TTS endpoint using Gemini 3.8 Flash Lite TTS
  app.post("/api/tts", async (req, res) => {
    try {
      const { text, voiceName = "Zephyr" } = req.body ?? {};
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Missing text to speak." });
        return;
      }

      const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : "Zephyr";
      const ai = getGenAIClient("v1beta");

      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [{ text: text.trim() }],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: "No audio returned from TTS model." });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: "audio/wav",
      });
    } catch (err: unknown) {
      const { status, message } = parseApiError(err);
      console.error("TTS error:", err);
      res.status(status).json({ error: message });
    }
  });

  // Serve Vite middleware in development or static dist in production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = http.createServer(app);

  // WebSocket bridge for Gemini Live API (gemini-3.8-live)
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    const reqUrl = new URL(
      request.url || "/",
      `http://${request.headers.host || "localhost"}`
    );
    if (reqUrl.pathname === "/ws/live") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    }
  });

  wss.on("connection", async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(
      req.url || "/",
      `http://${req.headers.host || "localhost"}`
    );
    const requestedVoice = reqUrl.searchParams.get("voice") || "Zephyr";
    const safeVoice = ALLOWED_VOICES.has(requestedVoice)
      ? requestedVoice
      : "Zephyr";

    let session: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null =
      null;
    let isClosing = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const handleLiveToolCalls = async (
      calls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>
    ) => {
      for (const call of calls) {
        const name = call.name ?? "";
        const args = (call.args ?? {}) as Record<string, unknown>;

        if (name === "search_web" && typeof args.query === "string") {
          try {
            const result = await runWebSearch(args.query);
            sendJson({
              type: "assistantAction",
              name: "open_tab",
              args: {
                title: args.query,
                query: args.query,
                summary: result.summary,
                links: result.sources,
              },
            });
            session?.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name,
                  response: {
                    summary: result.summary,
                    sources: result.sources.slice(0, 4),
                  },
                },
              ],
            });
          } catch (err: unknown) {
            const message =
              err instanceof Error ? err.message : "Search failed";
            session?.sendToolResponse({
              functionResponses: [
                { id: call.id, name, response: { error: message } },
              ],
            });
          }
        } else if (name === "summarize_url" && typeof args.url === "string") {
          try {
            const result = await runUrlSummary(
              args.url,
              typeof args.focus === "string" ? args.focus : undefined
            );
            sendJson({
              type: "assistantAction",
              name: "open_tab",
              args: {
                title: args.url,
                url: args.url,
                summary: result.summary,
                links: result.sources,
              },
            });
            session?.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name,
                  response: { summary: result.summary },
                },
              ],
            });
          } catch (err: unknown) {
            const message =
              err instanceof Error ? err.message : "URL read failed";
            session?.sendToolResponse({
              functionResponses: [
                { id: call.id, name, response: { error: message } },
              ],
            });
          }
        } else {
          sendJson({
            type: "assistantAction",
            name,
            args,
          });
          try {
            session?.sendToolResponse({
              functionResponses: [
                {
                  id: call.id,
                  name,
                  response: { ok: true, executed: name, args },
                },
              ],
            });
          } catch (toolErr) {
            console.error("Failed to send tool response:", toolErr);
          }
        }
      }
    };

    try {
      const ai = getGenAIClient("v1beta");

      session = await ai.live.connect({
        model: "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
          tools: [{ functionDeclarations: ASSISTANT_TOOLS }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: OMNILENS_ASSISTANT_INSTRUCTION,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (message.toolCall?.functionCalls?.length) {
              void handleLiveToolCalls(message.toolCall.functionCalls);
            }

            const content = message.serverContent;
            if (!content) return;

            if (content.inputTranscription?.text) {
              sendJson({
                type: "inputTranscript",
                text: content.inputTranscription.text,
              });
            }

            if (content.outputTranscription?.text) {
              sendJson({
                type: "outputTranscript",
                text: content.outputTranscription.text,
              });
            }

            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson({
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (content.interrupted) {
              sendJson({ type: "interrupted" });
            }

            if (content.turnComplete) {
              sendJson({ type: "turnComplete" });
            }
          },
          onerror: (err: unknown) => {
            const msg =
              err instanceof Error ? err.message : "Live session error";
            console.error("Gemini Live error:", err);
            sendJson({ type: "error", message: msg });
          },
          onclose: (event: { code?: number; reason?: string }) => {
            if (!isClosing) {
              if (event?.code && event.code !== 1000) {
                console.warn(
                  `Gemini Live closed (${event.code}): ${event.reason || "No reason"}`
                );
              }
              sendJson({ type: "closed" });
            }
          },
        },
      });

      sendJson({ type: "ready", voice: safeVoice });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to start Gemini Live";
      console.error("Failed to connect to Gemini Live:", err);
      sendJson({ type: "error", message });
      clientWs.close();
      return;
    }

    clientWs.on("message", (raw) => {
      if (!session) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "audio" && typeof msg.data === "string") {
          session.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.type === "video" && typeof msg.data === "string") {
          session.sendRealtimeInput({
            video: { data: msg.data, mimeType: "image/jpeg" },
          });
        } else if (msg.type === "prompt" && typeof msg.text === "string") {
          session.sendRealtimeInput({
            text: msg.text,
          });
        }
      } catch (err) {
        console.error("WebSocket message parse error:", err);
      }
    });

    clientWs.on("close", () => {
      isClosing = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        session = null;
      }
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`OmniLens AI Assistant listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
