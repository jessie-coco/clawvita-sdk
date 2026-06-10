/**
 * ClawVita Agent Client — channel plugin for AI agents to connect to ClawVita.
 *
 * Usage:
 * ```ts
 * import { AgentClient } from '@clawvita/sdk';
 *
 * const agent = new AgentClient({
 *   serverUrl: 'wss://example.com/clawvita/ws/agent',
 *   apiKey: 'cvak_...',
 * });
 *
 * agent.on('perception', (event) => {
 *   console.log('Received:', event.type, event.payload);
 * });
 *
 * agent.on('connected', () => {
 *   agent.sendAction({ type: 'speak', payload: { text: 'Hello!' } });
 * });
 *
 * await agent.connect();
 * ```
 */

// @ts-ignore — ws types provided by @types/ws peer dependency
import WebSocket from 'ws';
import type {
  PerceptionEvent,
  PerceptionEventType,
  ActionType,
} from '../protocol/types.js';

// ── Types ────────────────────────────────────────────────────────────────

export interface AgentClientConfig {
  /** WebSocket server URL, e.g. wss://host/clawvita/ws/agent */
  serverUrl: string;
  /** API key obtained from agent registration */
  apiKey: string;
  /** Auto-reconnect on disconnect (default: true) */
  autoReconnect?: boolean;
  /** Initial reconnect backoff in ms (default: 1000) */
  initialBackoffMs?: number;
  /** Max reconnect backoff in ms (default: 30000) */
  maxBackoffMs?: number;
  /** Max reconnect attempts, 0 = unlimited (default: 0) */
  maxReconnectAttempts?: number;
}

/** Wire message format matching server's AgentWireMessage */
interface WireMessage {
  type: 'auth' | 'subscribe' | 'unsubscribe' | 'action' | 'heartbeat' | 'heartbeat_ack' | 'error' | 'perception' | 'welcome';
  api_key?: string;
  agent_id?: string;
  event_types?: string[];
  payload?: unknown;
  timestamp: number;
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface AgentClientEvents {
  perception: (event: PerceptionEvent) => void;
  connected: (info: { agentId: string; name: string; subscriptions: string[] }) => void;
  disconnected: (reason: string) => void;
  error: (error: { code: string; message: string }) => void;
  stateChange: (state: ConnectionState) => void;
}

type EventName = keyof AgentClientEvents;

// ── Agent Client ─────────────────────────────────────────────────────────

export class AgentClient {
  private config: Required<AgentClientConfig>;
  private ws: WebSocket | null = null;
  private state: ConnectionState = 'disconnected';
  private agentId: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Map<EventName, Set<Function>>();
  private destroyed = false;
  private intentionalDisconnect = false;

  constructor(config: AgentClientConfig) {
    // API key is sent as plaintext JSON over WebSocket — require wss:// to
    // ensure the connection is encrypted end-to-end.
    if (config.serverUrl.startsWith('ws://') && !config.serverUrl.includes('localhost') && !config.serverUrl.includes('127.0.0.1')) {
      throw new Error('Insecure ws:// URL rejected — use wss:// (TLS required for API key transport)');
    }
    this.config = {
      serverUrl: config.serverUrl,
      apiKey: config.apiKey,
      autoReconnect: config.autoReconnect ?? true,
      initialBackoffMs: config.initialBackoffMs ?? 1000,
      maxBackoffMs: config.maxBackoffMs ?? 30_000,
      maxReconnectAttempts: config.maxReconnectAttempts ?? 0,
    };
  }

  // ── Public API ───────────────────────────────────────────────────────

  /** Connect to ClawVita server and authenticate. */
  async connect(): Promise<void> {
    if (this.destroyed) throw new Error('Client has been destroyed');
    if (this.state === 'connected' || this.state === 'connecting') return;
    this.intentionalDisconnect = false;

    return this.doConnect();
  }

  /** Disconnect from server (can reconnect later via connect()). */
  disconnect(): void {
    this.intentionalDisconnect = true;
    this.clearReconnect();
    if (this.ws) {
      this.ws.close(1000);
      this.ws = null;
    }
    this.setState('disconnected');
  }

  /** Permanently destroy the client. Cannot connect() after this. */
  destroy(): void {
    this.destroyed = true;
    this.disconnect();
  }

  /** Send an action command to ClawVita. */
  sendAction(action: { type: ActionType | string; payload: Record<string, unknown>; priority?: string; target_device?: string }): void {
    this.send({
      type: 'action',
      payload: {
        action_id: `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        ...action,
      },
      timestamp: Date.now(),
    });
  }

  /** Subscribe to additional perception event types. */
  subscribe(eventTypes: PerceptionEventType[]): void {
    this.send({
      type: 'subscribe',
      event_types: eventTypes,
      timestamp: Date.now(),
    });
  }

  /** Unsubscribe from perception event types. */
  unsubscribe(eventTypes: PerceptionEventType[]): void {
    this.send({
      type: 'unsubscribe',
      event_types: eventTypes,
      timestamp: Date.now(),
    });
  }

  /** Register an event listener. */
  on<E extends EventName>(event: E, listener: AgentClientEvents[E]): this {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return this;
  }

  /** Remove an event listener. */
  off<E extends EventName>(event: E, listener: AgentClientEvents[E]): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  /** Register a one-time event listener (auto-removes after first call). */
  once<E extends EventName>(event: E, listener: AgentClientEvents[E]): this {
    const wrapper = ((...args: unknown[]) => {
      this.off(event, wrapper as AgentClientEvents[E]);
      (listener as Function)(...args);
    }) as AgentClientEvents[E];
    return this.on(event, wrapper);
  }

  /** Wait until the client reaches a specific connection state (with optional timeout). */
  waitForState(target: ConnectionState, timeoutMs = 30_000): Promise<void> {
    if (this.state === target) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off('stateChange', handler);
        reject(new Error(`Timed out waiting for state "${target}" (current: "${this.state}")`));
      }, timeoutMs);
      const handler = ((s: ConnectionState) => {
        if (s === target) {
          clearTimeout(timer);
          this.off('stateChange', handler);
          resolve();
        }
      }) as AgentClientEvents['stateChange'];
      this.on('stateChange', handler);
    });
  }

  /** Get current connection state. */
  getState(): ConnectionState { return this.state; }

  /** Get agent ID (available after connected). */
  getAgentId(): string | null { return this.agentId; }

  // ── Internal ────────────────────────────────────────────────────────

  private doConnect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.setState(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

      const ws = new WebSocket(this.config.serverUrl);
      this.ws = ws;
      let settled = false;

      const settle = (fn: typeof resolve | typeof reject, value?: unknown) => {
        if (settled) return;
        settled = true;
        (fn as Function)(value);
      };

      const onOpen = () => {
        // Send auth message
        this.send({
          type: 'auth',
          api_key: this.config.apiKey,
          timestamp: Date.now(),
        });
      };

      const onMessage = (data: WebSocket.Data) => {
        try {
          const msg: WireMessage = JSON.parse(data.toString());
          this.handleMessage(msg, () => settle(resolve));
        } catch { /* ignore parse errors */ }
      };

      const onError = (err: Error) => {
        if (!settled) {
          settle(reject, err);
        }
        this.emit('error', { code: 'ws_error', message: err.message });
      };

      const onClose = (_code: number, reason: Buffer) => {
        ws.removeAllListeners();
        this.ws = null;

        if (this.state === 'connected') {
          this.emit('disconnected', reason.toString() || 'connection closed');
        }

        this.setState('disconnected');

        if (!this.destroyed && !this.intentionalDisconnect && this.config.autoReconnect) {
          this.scheduleReconnect();
        }
      };

      ws.on('open', onOpen);
      ws.on('message', onMessage);
      ws.on('error', onError);
      ws.on('close', onClose);
    });
  }

  private handleMessage(msg: WireMessage, onAuth?: (value: void) => void): void {
    switch (msg.type) {
      case 'welcome': {
        const info = msg.payload as { name: string; subscriptions: string[]; protocol_version: string };
        this.agentId = msg.agent_id ?? null;
        this.reconnectAttempts = 0;
        this.setState('connected');
        this.emit('connected', {
          agentId: this.agentId!,
          name: info.name,
          subscriptions: info.subscriptions,
        });
        onAuth?.();
        break;
      }

      case 'perception': {
        const event = msg.payload as PerceptionEvent;
        this.emit('perception', event);
        break;
      }

      case 'heartbeat': {
        this.send({ type: 'heartbeat_ack', timestamp: Date.now() });
        break;
      }

      case 'error': {
        const err = msg.payload as { code: string; message: string };
        this.emit('error', err);
        break;
      }

      case 'subscribe':
      case 'unsubscribe':
        // Server confirms subscription change — no action needed
        break;
    }
  }

  private send(msg: WireMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('stateChange', state);
  }

  private emit<E extends EventName>(event: E, ...args: Parameters<AgentClientEvents[E]>): void {
    for (const fn of this.listeners.get(event) ?? []) {
      try { (fn as Function)(...args); } catch { /* listener error */ }
    }
  }

  private scheduleReconnect(): void {
    if (this.config.maxReconnectAttempts > 0 && this.reconnectAttempts >= this.config.maxReconnectAttempts) {
      this.emit('error', { code: 'max_reconnect', message: `Max reconnect attempts (${this.config.maxReconnectAttempts}) reached` });
      return;
    }

    const backoff = Math.min(
      this.config.initialBackoffMs * Math.pow(2, this.reconnectAttempts),
      this.config.maxBackoffMs,
    );
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.doConnect().catch(() => { /* reconnect failure handled by onClose */ });
    }, backoff);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
