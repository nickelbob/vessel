import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import express from 'express';
import { appendFileSync, writeFileSync } from 'fs';

const app = express();
app.use(express.json());
app.use(express.static('.'));

const client = new Anthropic();

// Model selection — Haiku for background JSON agents, Sonnet for player-facing ARIA
const AGENT_MODELS = {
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
    tone: { type: 'string' },
    twist: { type: 'string' },
    win_condition: { type: 'string' },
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
      },
      required: ['initial_damage', 'item_placement', 'initial_conditions', 'lore_hooks'],
      additionalProperties: false,
    },
    acts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          time_range: { type: 'string' },
          tension: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['name', 'time_range', 'tension', 'description'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'theme', 'tone', 'twist', 'win_condition', 'aria_secret', 'setup', 'acts'],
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
const LOG_FILE = 'game.log';
const ERROR_FILE = 'errors.log';
writeFileSync(LOG_FILE, `=== VESSEL Session ${new Date().toISOString()} ===\n`);
writeFileSync(ERROR_FILE, `=== VESSEL Errors ${new Date().toISOString()} ===\n`);

function log(agent, direction, content) {
  const ts = new Date().toISOString().slice(11, 23);
  const line = `[${ts}] [${agent.toUpperCase()}] ${direction}: ${typeof content === 'string' ? content : JSON.stringify(content)}\n`;
  appendFileSync(LOG_FILE, line);
  const preview = typeof content === 'string' ? content.slice(0, 120) : JSON.stringify(content).slice(0, 120);
  console.log(`[${agent}] ${direction}: ${preview}`);
}

// Conversation histories per agent
const conversations = {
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
  const { agent, systemPrompt, messages, maxTokens, jsonSchema } = req.body;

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

    // Use structured outputs for JSON agents — guaranteed valid JSON
    const schema = jsonSchema ? JSON_SCHEMAS[jsonSchema] : null;
    if (schema) {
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

    // Log cache performance
    const usage = response.usage;
    const cacheInfo = usage.cache_creation_input_tokens
      ? `cache_create=${usage.cache_creation_input_tokens}`
      : usage.cache_read_input_tokens
        ? `cache_hit=${usage.cache_read_input_tokens}`
        : 'no_cache';
    log(agent, 'USAGE', `model=${model} in=${usage.input_tokens} out=${usage.output_tokens} ${cacheInfo}`);

    log(agent, 'OUTPUT', text);
    res.json({ text });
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

app.post('/api/reset', (req, res) => {
  conversations.director = [];
  conversations.aria = [];
  conversations.systems = [];
  conversations.rex = [];
  conversations.rex_ambient = [];
  conversations.ship_ambient = [];
  log('server', 'RESET', 'All conversations cleared');
  res.json({ ok: true });
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`VESSEL server running at http://localhost:${PORT}`);
  console.log(`Logging to ${LOG_FILE}`);
  console.log('Models:', JSON.stringify(AGENT_MODELS));
});
