/**
 * Example: Agent Client Connection
 *
 * Demonstrates how to connect an AI agent to ClawVita via WebSocket,
 * listen for perception events, and send action commands back.
 *
 * Run: npx tsx examples/agent-connection.ts
 *
 * Prerequisites:
 *   - A running ClawVita server
 *   - A registered agent with an API key (cvak_...)
 */

import { AgentClient } from '@clawvita/sdk';
import type { PerceptionEvent } from '@clawvita/sdk';

// ── Configuration ──────────────────────────────────────────────────────────

const SERVER_URL = process.env.CLAWVITA_URL ?? 'wss://localhost:3000/clawvita/ws/agent';
const API_KEY = process.env.CLAWVITA_API_KEY ?? 'cvak_your_api_key_here';

// ── Create Client ──────────────────────────────────────────────────────────

const agent = new AgentClient({
  serverUrl: SERVER_URL,
  apiKey: API_KEY,
  autoReconnect: true,
  maxReconnectAttempts: 5,       // Give up after 5 retries
  initialBackoffMs: 1000,        // Start with 1s delay
  maxBackoffMs: 15_000,          // Cap at 15s between retries
});

// ── Event Handlers ─────────────────────────────────────────────────────────

agent.on('connected', (info) => {
  console.log(`✓ Connected as "${info.name}" (agent: ${info.agentId})`);
  console.log(`  Subscriptions: ${info.subscriptions.join(', ')}`);

  // Subscribe to additional event types if needed
  agent.subscribe(['scene', 'location']);
});

agent.on('perception', (event: PerceptionEvent) => {
  console.log(`\n◉ Perception [${event.type}] from ${event.device_id}`);
  console.log(`  Confidence: ${event.confidence}`);
  console.log(`  Payload:`, JSON.stringify(event.payload, null, 2));

  // React to speech — simple echo bot
  if (event.type === 'transcript') {
    const text = (event.payload as { text?: string }).text;
    if (text && !(event.payload as { is_partial?: boolean }).is_partial) {
      console.log(`  → Responding to: "${text}"`);

      agent.sendAction({
        type: 'speak',
        payload: {
          text: `You said: ${text}`,
          language: 'en',
          emotion: 'neutral',
        },
      });
    }
  }

  // React to high-confidence scene changes
  if (event.type === 'scene' && event.confidence > 0.8) {
    const description = (event.payload as { description?: string }).description;
    console.log(`  → Scene detected: "${description}"`);

    agent.sendAction({
      type: 'display',
      payload: {
        content_type: 'card',
        title: 'Scene Update',
        body: description ?? 'Unknown scene',
      },
    });
  }
});

agent.on('stateChange', (state) => {
  console.log(`⚡ State: ${state}`);
});

agent.on('disconnected', (reason) => {
  console.log(`✗ Disconnected: ${reason}`);
});

agent.on('error', (error) => {
  console.error(`✗ Error [${error.code}]: ${error.message}`);
});

// ── Connect ────────────────────────────────────────────────────────────────

async function main() {
  console.log('ClawVita Agent Connection Example');
  console.log(`Server: ${SERVER_URL}\n`);

  try {
    await agent.connect();
    console.log('\nAgent is running. Press Ctrl+C to stop.\n');
  } catch (err) {
    console.error('Failed to connect:', err);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  agent.destroy();
  process.exit(0);
});

main();
