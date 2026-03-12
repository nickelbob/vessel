import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import express from 'express';
import { appendFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';

const app = express();
app.use(express.json());
app.use(express.static('.'));

// ElevenLabs TTS config
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;
const ELEVENLABS_VOICES = {
  aria: process.env.ARIA_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL',  // Sarah — calm, clear female
  rex: process.env.REX_VOICE_ID || 'N2lVS1w4EtoT3dr4eOWO',     // Callum — hoarse male, fits robot filter
};

const client = new Anthropic();

// Model selection — Opus for arc planning, Haiku for ticks, Sonnet for player-facing ARIA
const AGENT_MODELS = {
  director_arc: 'claude-opus-4-20250514',
  director: 'claude-haiku-4-5-20251001',
  systems: 'claude-haiku-4-5-20251001',
  aria: 'claude-sonnet-4-20250514',
  rex: 'claude-haiku-4-5-20251001',
  rex_ambient: 'claude-haiku-4-5-20251001',
  ship_ambient: 'claude-haiku-4-5-20251001',
};

// --- JSON Schemas for structured output agents ---

const DIRECTOR_ARC_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    theme: { type: 'string' },
    aria_secret: { type: 'string' },
    setup: {
      type: 'object',
      properties: {
        initial_damage: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              system: { type: 'string' },
              status: { type: 'string' },
              detail: { type: 'string' },
            },
            required: ['system', 'status', 'detail'],
            additionalProperties: false,
          },
        },
        item_placement: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              room: { type: 'string' },
            },
            required: ['id', 'room'],
            additionalProperties: false,
          },
        },
        initial_conditions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              system: { type: ['string', 'null'] },
              description: { type: 'string' },
              modifiers: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    target: { type: 'string' },
                    op: { type: 'string' },
                    value: { type: 'number' },
                  },
                  required: ['target', 'op', 'value'],
                  additionalProperties: false,
                },
              },
              duration: { type: ['number', 'null'] },
            },
            required: ['id', 'description', 'modifiers'],
            additionalProperties: false,
          },
        },
        lore_hooks: {
          type: 'object',
          properties: {
            nav_entry: { type: 'string' },
            comms_entry: {
              type: 'object',
              properties: {
                from: { type: 'string' },
                message: { type: 'string' },
              },
              required: ['from', 'message'],
              additionalProperties: false,
            },
            diary_seed: { type: 'string' },
          },
          required: ['nav_entry', 'comms_entry', 'diary_seed'],
          additionalProperties: false,
        },
        initial_evidence: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              room: { type: 'string' },
              description: { type: 'string' },
            },
            required: ['room', 'description'],
            additionalProperties: false,
          },
        },
        scanner_contacts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              description: { type: 'string' },
              bearing: { type: 'string' },
              distance: { type: 'string' },
            },
            required: ['id', 'description'],
            additionalProperties: false,
          },
        },
        viewport_description: { type: 'string' },
      },
      required: ['initial_damage', 'item_placement', 'initial_conditions', 'lore_hooks'],
      additionalProperties: false,
    },
    acts: {
      type: 'object',
      properties: {
        act1_setup: {
          type: 'object',
          properties: {
            time_range: { type: 'string' },
            tension: { type: 'string' },
            inciting_incident: { type: 'string' },
            point_of_no_return: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['time_range', 'tension', 'inciting_incident', 'point_of_no_return', 'description'],
          additionalProperties: false,
        },
        act2_confrontation: {
          type: 'object',
          properties: {
            time_range: { type: 'string' },
            tension: { type: 'string' },
            midpoint_reversal: { type: 'string' },
            try_fail_cycles: { type: 'array', items: { type: 'string' } },
            dark_moment: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['time_range', 'tension', 'midpoint_reversal', 'try_fail_cycles', 'dark_moment', 'description'],
          additionalProperties: false,
        },
        act3_resolution: {
          type: 'object',
          properties: {
            time_range: { type: 'string' },
            tension: { type: 'string' },
            climax: { type: 'string' },
            denouement: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['time_range', 'tension', 'climax', 'denouement', 'description'],
          additionalProperties: false,
        },
      },
      required: ['act1_setup', 'act2_confrontation', 'act3_resolution'],
      additionalProperties: false,
    },
  },
  required: ['title', 'theme', 'aria_secret', 'setup', 'acts'],
  additionalProperties: false,
};

const DIRECTOR_TICK_SCHEMA = {
  type: 'object',
  properties: {
    tension: { type: 'string' },
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          target: { type: 'string' },
          severity: { type: 'number' },
          description: { type: 'string' },
          delay_seconds: { type: 'number' },
          beat: { type: ['string', 'null'] },
        },
        required: ['type', 'target', 'severity', 'description', 'delay_seconds'],
        additionalProperties: false,
      },
    },
    narrative_note: { type: 'string' },
  },
  required: ['tension', 'events', 'narrative_note'],
  additionalProperties: false,
};

const SYSTEMS_SCHEMA = {
  type: 'object',
  properties: {
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          target_type: { type: 'string' },
          target_id: { type: 'string' },
          property: { type: 'string' },
          value: { type: ['string', 'number', 'boolean'] },
          description: { type: 'string' },
        },
        required: ['target_type', 'target_id', 'property', 'value', 'description'],
        additionalProperties: false,
      },
    },
    conditions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          system: { type: ['string', 'null'] },
          description: { type: 'string' },
          modifiers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                target: { type: 'string' },
                op: { type: 'string' },
                value: { type: 'number' },
              },
              required: ['target', 'op', 'value'],
              additionalProperties: false,
            },
          },
          duration: { type: ['number', 'null'] },
        },
        required: ['id', 'description', 'modifiers'],
        additionalProperties: false,
      },
    },
    remove_conditions: {
      type: 'array',
      items: { type: 'string' },
    },
    sensor_overrides: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          target: { type: 'string' },
          value: { type: 'number' },
          duration: { type: 'number' },
        },
        required: ['target', 'value', 'duration'],
        additionalProperties: false,
      },
    },
    evidence: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          room: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['room', 'description'],
        additionalProperties: false,
      },
    },
    dynamic_objects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          room: { type: 'string' },
          description: { type: 'string' },
          color: { type: 'string' },
          sensor_visible: { type: 'boolean' },
          actions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                action_id: { type: 'string' },
                label: { type: 'string' },
                result: { type: 'string' },
                effect: { type: ['string', 'null'] },
                condition_id: { type: ['string', 'null'] },
              },
              required: ['action_id', 'label', 'result'],
              additionalProperties: false,
            },
          },
        },
        required: ['id', 'name', 'room', 'description', 'actions'],
        additionalProperties: false,
      },
    },
    remove_objects: {
      type: 'array',
      items: { type: 'string' },
    },
    alert_message: { type: ['string', 'null'] },
    sound_effect: { type: ['string', 'null'] },
  },
  required: ['changes'],
  additionalProperties: false,
};

const REX_REPAIR_SCHEMA = {
  type: 'object',
  properties: {
    narration: { type: 'string' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          target: { type: 'string' },
          op: { type: 'string' },
          value: { type: ['string', 'number', 'boolean'] },
        },
        required: ['target', 'op', 'value'],
        additionalProperties: false,
      },
    },
    consume_item: { type: ['string', 'null'] },
    remove_conditions: { type: 'boolean' },
    success: { type: 'boolean' },
  },
  required: ['narration', 'changes', 'consume_item', 'remove_conditions', 'success'],
  additionalProperties: false,
};

// Map agent+schema combos
const JSON_SCHEMAS = {
  director_arc: DIRECTOR_ARC_SCHEMA,
  director_tick: DIRECTOR_TICK_SCHEMA,
  systems: SYSTEMS_SCHEMA,
  rex_repair: REX_REPAIR_SCHEMA,
};

// --- Logging ---
const LOGS_DIR = 'logs';
if (!existsSync(LOGS_DIR)) mkdirSync(LOGS_DIR);
const ERROR_FILE = 'errors.log';
writeFileSync(ERROR_FILE, `=== VESSEL Errors ${new Date().toISOString()} ===\n`);

let LOG_FILE;
function startNewLog() {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  LOG_FILE = `${LOGS_DIR}/game-${ts}.log`;
  writeFileSync(LOG_FILE, `=== VESSEL Session ${new Date().toISOString()} ===\n`);
  console.log(`New game log: ${LOG_FILE}`);
}
startNewLog();

function log(agent, direction, content) {
  const ts = new Date().toISOString().slice(11, 23);
  const full = typeof content === 'string' ? content : JSON.stringify(content);
  // Truncate INPUT to keep logs readable — full context is reconstructable from game state
  const logged = direction === 'INPUT' ? full.slice(0, 200) + (full.length > 200 ? '...' : '') : full;
  const line = `[${ts}] [${agent.toUpperCase()}] ${direction}: ${logged}\n`;
  appendFileSync(LOG_FILE, line);
  const preview = full.slice(0, 120);
  console.log(`[${agent}] ${direction}: ${preview}`);
}

// Cost tracking — per-session token totals
const TOKEN_COSTS = {
  // Per million tokens (USD)
  'claude-haiku-4-5-20251001':  { input: 0.80, output: 4.00, cache_read: 0.08, cache_create: 1.00 },
  'claude-sonnet-4-20250514': { input: 3.00, output: 15.00, cache_read: 0.30, cache_create: 3.75 },
  'claude-opus-4-20250514': { input: 15.00, output: 75.00, cache_read: 1.50, cache_create: 18.75 },
};
let sessionCost = 0;

// Conversation histories per agent
const conversations = {
  director_arc: [],
  director: [],
  aria: [],
  systems: [],
  rex: [],
  rex_ambient: [],
  ship_ambient: [],
};

const MAX_HISTORY = {
  director: 10,
  aria: 20,
  systems: 10,
  rex_ambient: 4,
  ship_ambient: 4,
};

app.post('/api/chat', async (req, res) => {
  const { agent, systemPrompt, messages, maxTokens, jsonSchema, temperature } = req.body;

  log(agent, 'INPUT', messages[messages.length - 1]?.content || '(no content)');

  try {
    const history = conversations[agent] || [];
    for (const msg of messages) {
      history.push(msg);
    }
    const max = MAX_HISTORY[agent] || 20;
    while (history.length > max) {
      history.shift();
    }
    conversations[agent] = history;

    const model = AGENT_MODELS[agent] || 'claude-haiku-4-5-20251001';

    // System prompt with cache_control for prompt caching
    const systemMessages = [
      {
        type: 'text',
        text: systemPrompt,
        cache_control: { type: 'ephemeral' },
      }
    ];

    const apiParams = {
      model,
      max_tokens: maxTokens || 300,
      system: systemMessages,
      messages: history,
    };
    if (temperature !== undefined) apiParams.temperature = temperature;

    // Use structured outputs for JSON agents — guaranteed valid JSON
    // Note: Opus models don't support output_config; they use prompt-based JSON instead
    const schema = jsonSchema ? JSON_SCHEMAS[jsonSchema] : null;
    if (schema && !model.includes('opus')) {
      apiParams.output_config = {
        format: {
          type: 'json_schema',
          schema,
        },
      };
    }

    const response = await client.messages.create(apiParams);

    const text = response.content[0].text;
    history.push({ role: 'assistant', content: text });

    // Log cache performance and calculate cost
    const usage = response.usage;
    const cacheInfo = usage.cache_creation_input_tokens
      ? `cache_create=${usage.cache_creation_input_tokens}`
      : usage.cache_read_input_tokens
        ? `cache_hit=${usage.cache_read_input_tokens}`
        : 'no_cache';
    // Accumulate cost
    const rates = TOKEN_COSTS[model] || TOKEN_COSTS['claude-haiku-4-5-20251001'];
    const callCost =
      (usage.input_tokens * rates.input / 1_000_000) +
      (usage.output_tokens * rates.output / 1_000_000) +
      ((usage.cache_read_input_tokens || 0) * rates.cache_read / 1_000_000) +
      ((usage.cache_creation_input_tokens || 0) * rates.cache_create / 1_000_000);
    sessionCost += callCost;

    const usageTag = `[${model} in=${usage.input_tokens} out=${usage.output_tokens} ${cacheInfo} $${callCost.toFixed(4)}]`;
    log(agent, 'OUTPUT', `${usageTag} ${text}`);
    res.json({ text, cost: sessionCost });
  } catch (err) {
    log(agent, 'ERROR', err.message);
    console.error('API error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Client-side error logging
app.post('/api/error', (req, res) => {
  const { source, message, stack, context } = req.body;
  const ts = new Date().toISOString().slice(11, 23);
  const entry = `[${ts}] [${source || 'CLIENT'}] ${message}\n${stack ? '  Stack: ' + stack + '\n' : ''}${context ? '  Context: ' + context + '\n' : ''}`;
  appendFileSync(ERROR_FILE, entry);
  console.error(`[CLIENT ERROR] ${message}`);
  res.json({ ok: true });
});

// ElevenLabs TTS endpoint
app.post('/api/tts', async (req, res) => {
  if (!ELEVENLABS_API_KEY) {
    return res.status(501).json({ error: 'No ElevenLabs API key configured' });
  }

  const { character, text } = req.body;
  if (!text || !character) {
    return res.status(400).json({ error: 'Missing character or text' });
  }

  const voiceId = ELEVENLABS_VOICES[character === 'ai' ? 'aria' : 'rex'];
  if (!voiceId) {
    return res.status(400).json({ error: 'Unknown character' });
  }

  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': ELEVENLABS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: text.slice(0, 500),
        model_id: 'eleven_turbo_v2_5',
        voice_settings: character === 'ai'
          ? { stability: 0.7, similarity_boost: 0.8, style: 0.2 }
          : { stability: 0.85, similarity_boost: 0.9, style: 0.1 },  // REX: high stability = more uniform/robotic
        speed: character === 'ai' ? 1.2 : 1.25,
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      log('tts', 'ERROR', `${response.status}: ${err.slice(0, 200)}`);
      return res.status(response.status).json({ error: 'TTS API error' });
    }

    res.set({
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'no-cache',
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    res.send(buffer);
  } catch (err) {
    log('tts', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Player message logging — so game logs include what the player said
app.post('/api/log', (req, res) => {
  const { source, message } = req.body;
  log(source || 'player', 'MESSAGE', message || '');
  res.json({ ok: true });
});

app.post('/api/reset', (req, res) => {
  conversations.director_arc = [];
  conversations.director = [];
  conversations.aria = [];
  conversations.systems = [];
  conversations.rex = [];
  conversations.rex_ambient = [];
  conversations.ship_ambient = [];
  sessionCost = 0;
  startNewLog();
  log('server', 'RESET', 'All conversations cleared — new log started');
  res.json({ ok: true });
});

app.get('/api/cost', (req, res) => {
  res.json({ cost: sessionCost });
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`VESSEL server running at http://localhost:${PORT}`);
  console.log(`Logging to ${LOG_FILE}`);
  console.log('Models:', JSON.stringify(AGENT_MODELS));
});
