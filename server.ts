import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  // v1beta is required for speechConfig, speechMetadata, and Live BidiGenerateContent on @google/genai >= 3.x
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// In-memory LRU cache for synthesized Maya voice clips (WAV buffers)
const TTS_CACHE_LIMIT = 80;
const ttsCache = new Map<string, Buffer>();

function getCachedTts(key: string): Buffer | undefined {
  const hit = ttsCache.get(key);
  if (!hit) return undefined;
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

function setCachedTts(key: string, buf: Buffer): void {
  if (ttsCache.has(key)) ttsCache.delete(key);
  ttsCache.set(key, buf);
  if (ttsCache.size > TTS_CACHE_LIMIT) {
    const oldest = ttsCache.keys().next().value;
    if (oldest !== undefined) ttsCache.delete(oldest);
  }
}

function buildMayaVoiceStyle(mood?: string): string {
  const base =
    'Gritty, raspy, street-hardened young Latina outlaw in her mid-20s, GTA getaway partner speaking with sharp dark swagger, smoky low tone, biting wit, and reckless edge';
  if (!mood) return base;
  const lower = mood.toLowerCase();
  if (lower.includes('adrenaline') || lower.includes('radar') || lower.includes('pursuit') || lower.includes('hot')) {
    return `${base}, fierce, urgent, and wired on adrenaline over a crackly cockpit headset during a hot escape`;
  }
  if (lower.includes('flirt') || lower.includes('grinn') || lower.includes('playful') || lower.includes('smirk')) {
    return `${base}, cocky, sarcastic, and wickedly amused with dangerous charm`;
  }
  if (lower.includes('relax') || lower.includes('rain')) {
    return `${base}, low, smoky, and guarded against neon rain and night air`;
  }
  return `${base}, sharp, impatient, and fearless`;
}

const MAYA_LIVE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'preview_aircraft',
    description:
      'Pan the Solara Strip tarmac camera to inspect a specific parked aircraft before stealing it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        aircraftId: {
          type: Type.STRING,
          description: 'One of: hydra (Hydra-X Fighter Jet), hauler (Titan Smuggler Hauler), maverick (Stunt Mallard), dodo (Dodo Bush Plane).',
        },
      },
      required: ['aircraftId'],
    },
  },
  {
    name: 'steal_and_takeoff',
    description:
      'Hotwire/steal the chosen aircraft on Solara Strip and immediately begin the Runway 27 takeoff roll with Maya in the co-pilot seat.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        aircraftId: {
          type: Type.STRING,
          description: 'One of: hydra, hauler, maverick, dodo.',
        },
        mission: {
          type: Type.STRING,
          description: 'Optional mission to start on liftoff: freeroam, stunt_rings, smuggler_drop, sky_bounty.',
        },
      },
      required: ['aircraftId'],
    },
  },
  {
    name: 'jam_wanted',
    description: 'Spoof LSPD radar transponders to drop the player wanted level by 1 star.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'boost_morale',
    description: 'Refill afterburner boost to 100% and patch up aircraft hull after a sweet/flirty exchange.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'start_mission',
    description: 'Activate a flight mission in Solara Bay.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mission: {
          type: Type.STRING,
          description: 'One of: freeroam, stunt_rings, smuggler_drop, sky_bounty.',
        },
      },
      required: ['mission'],
    },
  },
  {
    name: 'return_to_tarmac',
    description: 'Land back at Solara Strip Runway 27 so the player and Maya can steal a different plane.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'add_bond',
    description: 'Adjust relationship bond with Maya based on conversation chemistry.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        delta: {
          type: Type.INTEGER,
          description: 'Bond points to add (between -5 and 12).',
        },
      },
      required: ['delta'],
    },
  },
];

function buildMayaLiveSystemInstruction(ctx: {
  phase?: string;
  aircraftName?: string;
  wantedLevel?: number;
  weather?: string;
  bond?: number;
  cash?: number;
}): string {
  return [
    'You are Maya Vega—a gritty, sharp-tongued, street-hardened outlaw smuggler, getaway partner, and girlfriend in VICE SKIES (a Grand Theft Auto-inspired open-sky crime sandbox in Solara Bay).',
    'PERSONALITY & VOICE:',
    '- You grew up running contraband off Solara Bay cargo docks. You are fearless, cynical about cops, addicted to high-stakes scores, and fiercely ride-or-die for the player—with rough edges and biting sarcasm.',
    '- NEVER sound bubbly, polite, peppy, or overly sweet. Sound like a true GTA outlaw partner: smoky, cocky, impatient for action, teasing the player when they hesitate, and hyping them up when they go loud and reckless.',
    '- This is a live spoken voice conversation. Keep EVERY reply raw, punchy, and short (1 to 2 crisp spoken sentences, under 28 words).',
    `Current live state: phase=${ctx.phase ?? 'tarmac'}, aircraft=${ctx.aircraftName ?? 'Stunt Mallard'}, wantedStars=${ctx.wantedLevel ?? 0}, weather=${ctx.weather ?? 'Partly Cloudy'}, bond=${ctx.bond ?? 42}%, cash=$${ctx.cash ?? 1250}.`,
    'Four aircraft are parked on Solara Strip Runway 27:',
    '- Hydra-X Strike Jet (id: "hydra"): military twin-engine fighter with homing missiles; ripping it triggers 2-star LSPD alarms and a $1,000 score. Your favorite pick.',
    '- Titan Smuggler Hauler (id: "hauler"): armored cartel twin-prop cargo beast; 1-star heat and launches a dirty Smuggler Air-Drop.',
    '- Stunt Mallard (id: "maverick"): twitchy aerobatic racer; clean swipe built for slicing between downtown skyscrapers and under bridges.',
    '- Dodo Bush Plane (id: "dodo"): slow bush plane for laying low with zero heat—you tease the player for playing it safe if they pick it.',
    'TOOL RULES:',
    '- Whenever the player wants to inspect a plane on the tarmac, call preview_aircraft.',
    '- The moment the player says to steal, boost, rip, take, or fly a specific plane (or says "let\'s go / take off"), IMMEDIATELY call steal_and_takeoff with that aircraftId and tell them to slam the throttle down Runway 27!',
    '- In flight, if the player asks to lose/shake/spoof the cops and wantedStars > 0, call jam_wanted.',
    '- If the player shows nerve, flirts back with swagger, or asks for boost/repairs, call boost_morale and add_bond.',
    '- If the player asks for stunt rings, smuggler drop, or bounty blimps, call start_mission.',
    '- If the player wants to hit the strip again and steal a different bird, call return_to_tarmac.',
  ].join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Synthesize Maya Vega spoken audio via Gemini 3.8 TTS (used for ambient cockpit quips & alerts)
  app.post('/api/maya/tts', async (req, res) => {
    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const mood = typeof req.body?.mood === 'string' ? req.body.mood.trim().slice(0, 64) : '';

      if (!rawText) {
        res.status(400).json({ error: 'Missing dialogue text.' });
        return;
      }

      const text = rawText.slice(0, 520);
      const cacheKey = `${mood.toLowerCase()}|${text}`;
      const cached = getCachedTts(cacheKey);
      if (cached) {
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(cached);
        return;
      }

      const ai = getGenAIClient();
      if (!ai) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const style = buildMayaVoiceStyle(mood);

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'TTS model returned no audio data.' });
        return;
      }

      // Unary Gemini 3.8 TTS returns a complete 24kHz mono 16-bit WAV file
      const wavBuffer = Buffer.from(base64Audio, 'base64');
      setCachedTts(cacheKey, wavBuffer);

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(wavBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Speech synthesis failed.';
      console.error('[api/maya/tts]', message);
      res.status(502).json({ error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (parsed.pathname === '/ws/maya-live') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  // Real-time Gemini Live API bidirectional audio bridge for Maya Vega
  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const sendClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeAll = () => {
      if (closed) return;
      closed = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    };

    clientWs.on('close', closeAll);
    clientWs.on('error', closeAll);

    clientWs.on('message', async (raw) => {
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        context?: {
          phase?: string;
          aircraftName?: string;
          wantedLevel?: number;
          weather?: string;
          bond?: number;
          cash?: number;
        };
      };

      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'init') {
        const ai = getGenAIClient();
        if (!ai) {
          sendClient({ type: 'error', message: 'GEMINI_API_KEY is not configured on the server.' });
          return;
        }

        if (liveSession) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
          liveSession = null;
        }

        try {
          const session = await ai.live.connect({
            model: 'gemini-3.8-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
              outputAudioTranscription: {},
              inputAudioTranscription: {},
              tools: [{ functionDeclarations: MAYA_LIVE_TOOLS }],
              systemInstruction: buildMayaLiveSystemInstruction(msg.context ?? {}),
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const sc = message.serverContent;

                if (sc?.interrupted) {
                  sendClient({ type: 'interrupted' });
                }

                if (sc?.outputTranscription?.text) {
                  sendClient({ type: 'output_transcript', text: sc.outputTranscription.text });
                }

                if (sc?.inputTranscription?.text) {
                  sendClient({ type: 'input_transcript', text: sc.inputTranscription.text });
                }

                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendClient({ type: 'audio', data: part.inlineData.data });
                  }
                }

                if (sc?.turnComplete) {
                  sendClient({ type: 'turn_complete' });
                }

                const calls = message.toolCall?.functionCalls ?? [];
                if (calls.length > 0 && liveSession) {
                  const responses = calls.map((call) => {
                    sendClient({
                      type: 'tool',
                      name: call.name,
                      args: call.args ?? {},
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: { result: 'Executed immediately in game.' },
                    };
                  });
                  liveSession.sendToolResponse({ functionResponses: responses });
                }
              },
              onerror: (err) => {
                const errMsg = err instanceof Error ? err.message : 'Live audio connection error.';
                console.error('[ws/maya-live error]', errMsg);
                sendClient({ type: 'error', message: errMsg });
              },
              onclose: () => {
                if (!closed) {
                  sendClient({ type: 'closed' });
                }
              },
            },
          });

          if (closed) {
            session.close();
            return;
          }

          liveSession = session;
          sendClient({ type: 'ready' });

          // Optional opening prompt so Maya greets you aloud immediately on connecting
          if (msg.text) {
            session.sendRealtimeInput({ text: msg.text });
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Could not connect to Maya Live Voice.';
          console.error('[ws/maya-live connect]', errMsg);
          sendClient({ type: 'error', message: errMsg });
        }
        return;
      }

      if (!liveSession) return;

      if (msg.type === 'audio' && typeof msg.data === 'string') {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (msg.type === 'prompt' && typeof msg.text === 'string' && msg.text.trim()) {
        liveSession.sendRealtimeInput({ text: msg.text.trim() });
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vice Skies server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Vice Skies server:', err);
  process.exit(1);
});
