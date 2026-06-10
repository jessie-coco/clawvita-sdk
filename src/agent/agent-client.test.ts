import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';

// ── Track the latest mock WS instance ───────────────────────────────────
let lastWs: any;

vi.mock('ws', () => {
  const { EventEmitter } = require('events');

  class MockWebSocket extends EventEmitter {
    static OPEN = 1;
    static CLOSED = 3;

    readyState = 1; // OPEN
    sent: string[] = [];
    url: string;

    constructor(url: string) {
      super();
      this.url = url;
      lastWs = this;
      setTimeout(() => this.emit('open'), 0);
    }

    send(data: string) {
      this.sent.push(data);
    }

    close(_code?: number) {
      this.readyState = 3; // CLOSED
      this.emit('close', 1000, Buffer.from(''));
    }

    removeAllListeners() {
      super.removeAllListeners();
      return this;
    }

    /** Helper: simulate server sending a message */
    serverSend(msg: Record<string, unknown>) {
      this.emit('message', JSON.stringify(msg));
    }

    /** Helper: get parsed sent messages */
    get sentMessages() {
      return this.sent.map((s: string) => JSON.parse(s));
    }
  }

  return { default: MockWebSocket };
});

// Import *after* mock is installed
import { AgentClient } from './agent-client.js';
import type { ConnectionState } from './agent-client.js';

// ── Helpers ─────────────────────────────────────────────────────────────

const BASE_CONFIG = {
  serverUrl: 'wss://test.clawvita.local/ws/agent',
  apiKey: 'cvak_test_key_123',
};

function welcomeMsg(overrides: Record<string, unknown> = {}) {
  return {
    type: 'welcome',
    agent_id: 'agent_abc',
    payload: {
      name: 'TestAgent',
      subscriptions: ['transcript', 'scene'],
      protocol_version: '1.0.0',
    },
    timestamp: Date.now(),
    ...overrides,
  };
}

/** Connect a client and complete the auth handshake, returning the ws mock. */
async function connectClient(client: AgentClient): Promise<any> {
  const connectPromise = client.connect();
  // Wait for ws creation + open event
  await vi.waitFor(() => expect(lastWs).toBeDefined());
  await new Promise((r) => setTimeout(r, 10)); // let open fire
  // Server responds with welcome
  lastWs.serverSend(welcomeMsg());
  await connectPromise;
  return lastWs;
}

// ── Tests ───────────────────────────────────────────────────────────────

describe('AgentClient', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    lastWs = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ── 1. Construction ───────────────────────────────────────────────

  describe('construction', () => {
    it('applies default config values', () => {
      const client = new AgentClient(BASE_CONFIG);
      expect(client.getState()).toBe('disconnected');
      expect(client.getAgentId()).toBeNull();
    });

    it('accepts custom config values', () => {
      const client = new AgentClient({
        ...BASE_CONFIG,
        autoReconnect: false,
        initialBackoffMs: 500,
        maxBackoffMs: 10_000,
        maxReconnectAttempts: 3,
      });
      expect(client.getState()).toBe('disconnected');
    });

    it('rejects insecure ws:// URLs (non-localhost)', () => {
      expect(() => new AgentClient({
        serverUrl: 'ws://remote.example.com/ws/agent',
        apiKey: 'cvak_test',
      })).toThrow('Insecure ws://');
    });

    it('allows ws:// for localhost development', () => {
      expect(() => new AgentClient({
        serverUrl: 'ws://localhost:8080/ws/agent',
        apiKey: 'cvak_test',
      })).not.toThrow();
    });
  });

  // ── 2. Connection ─────────────────────────────────────────────────

  describe('connection', () => {
    it('sends auth message on WebSocket open', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const p = client.connect();
      await vi.waitFor(() => expect(lastWs).toBeDefined());
      await new Promise((r) => setTimeout(r, 10));

      const authMsg = lastWs.sentMessages[0];
      expect(authMsg.type).toBe('auth');
      expect(authMsg.api_key).toBe('cvak_test_key_123');
      expect(authMsg.timestamp).toBeTypeOf('number');

      // Complete handshake so promise resolves
      lastWs.serverSend(welcomeMsg());
      await p;
    });

    it('transitions to connected on welcome', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const states: ConnectionState[] = [];
      client.on('stateChange', (s) => states.push(s));

      await connectClient(client);

      expect(states).toContain('connecting');
      expect(states).toContain('connected');
      expect(client.getState()).toBe('connected');
    });

    it('is a no-op when already connected', async () => {
      const client = new AgentClient(BASE_CONFIG);
      await connectClient(client);
      await client.connect();
      expect(client.getState()).toBe('connected');
    });
  });

  // ── 3. Authentication ─────────────────────────────────────────────

  describe('authentication', () => {
    it('resolves connect() on successful welcome', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const connectedInfo = vi.fn();
      client.on('connected', connectedInfo);

      await connectClient(client);

      expect(connectedInfo).toHaveBeenCalledWith({
        agentId: 'agent_abc',
        name: 'TestAgent',
        subscriptions: ['transcript', 'scene'],
      });
      expect(client.getAgentId()).toBe('agent_abc');
    });

    it('emits error on auth failure from server', async () => {
      const client = new AgentClient({ ...BASE_CONFIG, autoReconnect: false });
      const errorFn = vi.fn();
      client.on('error', errorFn);

      const p = client.connect();
      await vi.waitFor(() => expect(lastWs).toBeDefined());
      await new Promise((r) => setTimeout(r, 10));

      // Server sends auth error
      lastWs.serverSend({
        type: 'error',
        payload: { code: 'auth_failed', message: 'Invalid API key' },
        timestamp: Date.now(),
      });

      expect(errorFn).toHaveBeenCalledWith({ code: 'auth_failed', message: 'Invalid API key' });

      // Server then closes the connection — emit a ws-level error first so
      // the connect() promise rejects, then fire close.
      lastWs.emit('error', new Error('auth_failed'));
      lastWs.readyState = 3;
      lastWs.emit('close', 1008, Buffer.from('auth failed'));
      await p.catch(() => {});
    });
  });

  // ── 4. Heartbeat ──────────────────────────────────────────────────

  describe('heartbeat', () => {
    it('auto-responds heartbeat_ack to heartbeat', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const ws = await connectClient(client);

      const sentBefore = ws.sent.length;
      ws.serverSend({ type: 'heartbeat', timestamp: Date.now() });

      const ack = ws.sentMessages[ws.sentMessages.length - 1];
      expect(ack.type).toBe('heartbeat_ack');
      expect(ack.timestamp).toBeTypeOf('number');
      expect(ws.sent.length).toBe(sentBefore + 1);
    });
  });

  // ── 5. Perception events ──────────────────────────────────────────

  describe('perception events', () => {
    it('emits perception event with correct payload', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const handler = vi.fn();
      client.on('perception', handler);
      const ws = await connectClient(client);

      const perceptionPayload = {
        event_id: 'evt_001',
        device_id: 'dev_cam1',
        timestamp: Date.now(),
        type: 'transcript',
        confidence: 0.95,
        payload: { text: 'Hello world' },
      };

      ws.serverSend({
        type: 'perception',
        payload: perceptionPayload,
        timestamp: Date.now(),
      });

      expect(handler).toHaveBeenCalledOnce();
      expect(handler).toHaveBeenCalledWith(perceptionPayload);
    });
  });

  // ── 6. Actions ────────────────────────────────────────────────────

  describe('sendAction', () => {
    it('generates action_id and sends correct wire format', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const ws = await connectClient(client);

      client.sendAction({
        type: 'speak',
        payload: { text: 'Hello!' },
        priority: 'high',
      });

      const actionMsg = ws.sentMessages[ws.sentMessages.length - 1];
      expect(actionMsg.type).toBe('action');
      expect(actionMsg.payload.action_id).toMatch(/^act_/);
      expect(actionMsg.payload.type).toBe('speak');
      expect(actionMsg.payload.payload).toEqual({ text: 'Hello!' });
      expect(actionMsg.payload.priority).toBe('high');
      expect(actionMsg.payload.timestamp).toBeTypeOf('number');
      expect(actionMsg.timestamp).toBeTypeOf('number');
    });

    it('does nothing when WebSocket is not open', () => {
      const client = new AgentClient(BASE_CONFIG);
      expect(() =>
        client.sendAction({ type: 'speak', payload: { text: 'test' } })
      ).not.toThrow();
    });
  });

  // ── 7. Subscriptions ──────────────────────────────────────────────

  describe('subscribe / unsubscribe', () => {
    it('sends subscribe wire message', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const ws = await connectClient(client);

      client.subscribe(['location', 'activity'] as any);

      const msg = ws.sentMessages[ws.sentMessages.length - 1];
      expect(msg.type).toBe('subscribe');
      expect(msg.event_types).toEqual(['location', 'activity']);
      expect(msg.timestamp).toBeTypeOf('number');
    });

    it('sends unsubscribe wire message', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const ws = await connectClient(client);

      client.unsubscribe(['scene'] as any);

      const msg = ws.sentMessages[ws.sentMessages.length - 1];
      expect(msg.type).toBe('unsubscribe');
      expect(msg.event_types).toEqual(['scene']);
    });
  });

  // ── 8. Reconnection ──────────────────────────────────────────────

  describe('reconnection', () => {
    it('auto-reconnects on unexpected disconnect', async () => {
      const client = new AgentClient({
        ...BASE_CONFIG,
        initialBackoffMs: 100,
      });

      const ws = await connectClient(client);
      const oldWs = ws;

      // Simulate unexpected close
      ws.readyState = 3;
      ws.emit('close', 1006, Buffer.from('connection lost'));

      expect(client.getState()).toBe('disconnected');

      // Advance past backoff
      await vi.advanceTimersByTimeAsync(150);

      // A new WebSocket should have been created
      expect(lastWs).not.toBe(oldWs);
      expect(lastWs.url).toBe(BASE_CONFIG.serverUrl);
    });

    it('uses exponential backoff', async () => {
      const client = new AgentClient({
        ...BASE_CONFIG,
        initialBackoffMs: 100,
        maxBackoffMs: 10_000,
        maxReconnectAttempts: 5,
      });

      const ws1 = await connectClient(client);

      // First disconnect — backoff = 100ms (initialBackoffMs * 2^0)
      ws1.readyState = 3;
      ws1.emit('close', 1006, Buffer.from(''));

      // At 50ms, should NOT have reconnected yet
      await vi.advanceTimersByTimeAsync(50);
      const wsAt50 = lastWs;

      // At 110ms, should have reconnected (backoff was 100ms)
      await vi.advanceTimersByTimeAsync(60);
      expect(lastWs).not.toBe(ws1);

      // ws2 fails immediately
      const ws2 = lastWs;
      ws2.emit('error', new Error('fail'));
      ws2.emit('close', 1006, Buffer.from(''));

      // Second reconnect — backoff = 200ms (initialBackoffMs * 2^1)
      await vi.advanceTimersByTimeAsync(150);
      const wsAt150 = lastWs;
      expect(wsAt150).toBe(ws2); // should NOT have reconnected yet at 150ms

      await vi.advanceTimersByTimeAsync(60); // total 210ms
      expect(lastWs).not.toBe(ws2); // NOW it should have reconnected
    });

    it('stops after max reconnect attempts', async () => {
      const client = new AgentClient({
        ...BASE_CONFIG,
        initialBackoffMs: 50,
        maxReconnectAttempts: 2,
      });
      const errorFn = vi.fn();
      client.on('error', errorFn);

      const ws = await connectClient(client);

      // Disconnect #1 (attempt 1)
      ws.readyState = 3;
      ws.emit('close', 1006, Buffer.from(''));
      await vi.advanceTimersByTimeAsync(60);
      const ws2 = lastWs;
      ws2.emit('error', new Error('fail'));
      ws2.emit('close', 1006, Buffer.from(''));

      // Disconnect #2 (attempt 2)
      await vi.advanceTimersByTimeAsync(120);
      const ws3 = lastWs;
      ws3.emit('error', new Error('fail'));
      ws3.emit('close', 1006, Buffer.from(''));

      // Should have hit max attempts — no more reconnects
      await vi.advanceTimersByTimeAsync(500);

      expect(errorFn).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'max_reconnect' })
      );
    });
  });

  // ── 9. State management ───────────────────────────────────────────

  describe('state management', () => {
    it('tracks state transitions through lifecycle', async () => {
      const client = new AgentClient({ ...BASE_CONFIG, autoReconnect: false });
      const states: ConnectionState[] = [];
      client.on('stateChange', (s) => states.push(s));

      expect(client.getState()).toBe('disconnected');

      const ws = await connectClient(client);
      expect(client.getState()).toBe('connected');

      client.disconnect();
      expect(client.getState()).toBe('disconnected');

      expect(states).toEqual(['connecting', 'connected', 'disconnected']);
    });

    it('uses reconnecting state on reconnect attempts', async () => {
      const client = new AgentClient({
        ...BASE_CONFIG,
        initialBackoffMs: 50,
      });
      const states: ConnectionState[] = [];
      client.on('stateChange', (s) => states.push(s));

      const ws = await connectClient(client);

      ws.readyState = 3;
      ws.emit('close', 1006, Buffer.from(''));

      await vi.advanceTimersByTimeAsync(60);

      expect(states).toContain('reconnecting');
    });
  });

  // ── 10. Disconnect / Destroy ───────────────────────────────────────

  describe('disconnect / destroy', () => {
    it('disconnect sets state and prevents reconnect', async () => {
      const client = new AgentClient(BASE_CONFIG);
      await connectClient(client);

      client.disconnect();
      expect(client.getState()).toBe('disconnected');

      // Advance timers — should not attempt reconnect (reconnect timer cleared)
      await vi.advanceTimersByTimeAsync(60_000);
      expect(client.getState()).toBe('disconnected');
    });

    it('can reconnect after disconnect (non-destructive)', async () => {
      const client = new AgentClient({ ...BASE_CONFIG, autoReconnect: false });
      await connectClient(client);

      client.disconnect();
      expect(client.getState()).toBe('disconnected');

      // Should be able to connect again
      const p = client.connect();
      await vi.waitFor(() => expect(lastWs).toBeDefined());
      await new Promise((r) => setTimeout(r, 10));
      lastWs.serverSend(welcomeMsg());
      await p;
      expect(client.getState()).toBe('connected');
    });

    it('throws on connect after destroy()', async () => {
      const client = new AgentClient(BASE_CONFIG);
      client.destroy();

      await expect(client.connect()).rejects.toThrow('Client has been destroyed');
    });
  });

  // ── 11. Error handling ────────────────────────────────────────────

  describe('error handling', () => {
    it('forwards server error messages to error listeners', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const errorFn = vi.fn();
      client.on('error', errorFn);
      const ws = await connectClient(client);

      ws.serverSend({
        type: 'error',
        payload: { code: 'rate_limit', message: 'Too many requests' },
        timestamp: Date.now(),
      });

      expect(errorFn).toHaveBeenCalledWith({
        code: 'rate_limit',
        message: 'Too many requests',
      });
    });

    it('does not double-settle promise when error fires after welcome', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const errorFn = vi.fn();
      client.on('error', errorFn);

      const p = client.connect();
      await vi.waitFor(() => expect(lastWs).toBeDefined());
      await new Promise((r) => setTimeout(r, 10));

      // Welcome arrives — promise resolves
      lastWs.serverSend(welcomeMsg());
      await p;
      expect(client.getState()).toBe('connected');

      // Error fires after welcome — should emit error event but NOT reject
      lastWs.emit('error', new Error('late error'));

      expect(errorFn).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'ws_error', message: 'late error' })
      );
      // If double-settlement occurred, this test would fail with unhandled rejection
    });

    it('emits ws_error on WebSocket error event', async () => {
      const client = new AgentClient({ ...BASE_CONFIG, autoReconnect: false });
      const errorFn = vi.fn();
      client.on('error', errorFn);

      const p = client.connect();
      await vi.waitFor(() => expect(lastWs).toBeDefined());
      await new Promise((r) => setTimeout(r, 10));

      lastWs.emit('error', new Error('ECONNREFUSED'));
      lastWs.emit('close', 1006, Buffer.from(''));
      await p.catch(() => {});

      expect(errorFn).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'ws_error', message: 'ECONNREFUSED' })
      );
    });

    it('emits disconnected event with reason on close', async () => {
      const client = new AgentClient({ ...BASE_CONFIG, autoReconnect: false });
      const disconnectFn = vi.fn();
      client.on('disconnected', disconnectFn);
      const ws = await connectClient(client);

      ws.readyState = 3;
      ws.emit('close', 1006, Buffer.from('server shutdown'));

      expect(disconnectFn).toHaveBeenCalledWith('server shutdown');
    });
  });

  // ── 12. Event system ──────────────────────────────────────────────

  describe('event system', () => {
    it('on() registers listeners and off() removes them', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const handler = vi.fn();

      client.on('perception', handler);
      const ws = await connectClient(client);

      ws.serverSend({
        type: 'perception',
        payload: { event_id: 'e1', device_id: 'd1', timestamp: 1, type: 'transcript', confidence: 1, payload: {} },
        timestamp: Date.now(),
      });

      expect(handler).toHaveBeenCalledOnce();

      client.off('perception', handler);

      ws.serverSend({
        type: 'perception',
        payload: { event_id: 'e2', device_id: 'd1', timestamp: 2, type: 'transcript', confidence: 1, payload: {} },
        timestamp: Date.now(),
      });

      expect(handler).toHaveBeenCalledOnce();
    });

    it('supports multiple listeners for the same event', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const h1 = vi.fn();
      const h2 = vi.fn();
      client.on('perception', h1);
      client.on('perception', h2);

      const ws = await connectClient(client);
      ws.serverSend({
        type: 'perception',
        payload: { event_id: 'e1', device_id: 'd1', timestamp: 1, type: 'scene', confidence: 0.8, payload: {} },
        timestamp: Date.now(),
      });

      expect(h1).toHaveBeenCalledOnce();
      expect(h2).toHaveBeenCalledOnce();
    });

    it('on() returns this for chaining', () => {
      const client = new AgentClient(BASE_CONFIG);
      const result = client.on('connected', () => {});
      expect(result).toBe(client);
    });

    it('once() fires listener only once then auto-removes', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const handler = vi.fn();
      client.once('perception', handler);

      const ws = await connectClient(client);

      ws.serverSend({
        type: 'perception',
        payload: { event_id: 'e1', device_id: 'd1', timestamp: 1, type: 'transcript', confidence: 1, payload: {} },
        timestamp: Date.now(),
      });

      ws.serverSend({
        type: 'perception',
        payload: { event_id: 'e2', device_id: 'd1', timestamp: 2, type: 'transcript', confidence: 1, payload: {} },
        timestamp: Date.now(),
      });

      expect(handler).toHaveBeenCalledOnce();
    });

    it('once() returns this for chaining', () => {
      const client = new AgentClient(BASE_CONFIG);
      const result = client.once('connected', () => {});
      expect(result).toBe(client);
    });
  });

  // ── 13. waitForState ──────────────────────────────────────────────

  describe('waitForState', () => {
    it('resolves immediately if already in target state', async () => {
      const client = new AgentClient(BASE_CONFIG);
      await client.waitForState('disconnected');
      // No timeout — should resolve instantly
    });

    it('resolves when target state is reached', async () => {
      const client = new AgentClient(BASE_CONFIG);
      const p = client.waitForState('connected', 5000);

      await connectClient(client);
      await p; // should resolve after welcome handshake
    });

    it('rejects on timeout', async () => {
      const client = new AgentClient({ ...BASE_CONFIG, autoReconnect: false });
      const p = client.waitForState('connected', 100);

      // Attach catch handler before advancing timers to avoid unhandled rejection
      const result = p.catch((e: Error) => e);

      await vi.advanceTimersByTimeAsync(150);

      const err = await result;
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toContain('Timed out waiting for state "connected"');
    });
  });
});
