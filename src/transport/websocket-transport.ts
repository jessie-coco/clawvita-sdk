/**
 * WebSocket transport base for Device Adapters.
 *
 * Handles connection management, heartbeat, auto-reconnect with exponential
 * backoff, and protocol version negotiation. Device adapters use this to
 * communicate with the ClawVita server.
 */

import type {
  TransportConfig,
  TransportMessage,
} from '../protocol/types.js';
import { PROTOCOL_VERSION, isVersionCompatible } from '../protocol/types.js';

export interface WebSocketTransportConfig extends TransportConfig {
  url: string;
  compress?: boolean;
  heartbeatIntervalMs?: number;
  maxMissedHeartbeats?: number;
  autoReconnect?: boolean;
  initialBackoffMs?: number;
  maxBackoffMs?: number;
  maxReconnectAttempts?: number;
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
export type StateChangeListener = (state: ConnectionState) => void;

type MessageHandler = (message: TransportMessage) => void;

/**
 * Abstract WebSocket transport base.
 * Subclass and implement `_createSocket()` for your platform (Node.js or browser).
 */
export abstract class WebSocketTransportBase {
  protected _state: ConnectionState = 'disconnected';
  protected _config: WebSocketTransportConfig;
  private _handlers: MessageHandler[] = [];
  private _stateListeners: StateChangeListener[] = [];
  private _heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private _missedHeartbeats = 0;
  private _reconnectAttempts = 0;
  private _backoffMs: number;
  private _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private _connectResolve: (() => void) | null = null;
  private _connectReject: ((err: Error) => void) | null = null;
  private _serverVersion: string | null = null;
  private _versionNegotiationTimer: ReturnType<typeof setTimeout> | null = null;
  private _connectPromise: Promise<void> | null = null;

  constructor(config: WebSocketTransportConfig) {
    this._config = {
      heartbeatIntervalMs: 30_000,
      maxMissedHeartbeats: 3,
      autoReconnect: true,
      initialBackoffMs: 1_000,
      maxBackoffMs: 30_000,
      maxReconnectAttempts: 0,
      ...config,
      protocol_version: config.protocol_version ?? PROTOCOL_VERSION,
    };
    this._backoffMs = this._config.initialBackoffMs!;
  }

  get connected(): boolean {
    return this._state === 'connected';
  }

  get state(): ConnectionState {
    return this._state;
  }

  /** Platform-specific WebSocket creation. */
  protected abstract _createSocket(url: string): unknown;
  protected abstract _sendRaw(data: string): void;
  protected abstract _closeSocket(): void;
  protected abstract _isSocketOpen(): boolean;

  connect(): Promise<void> {
    if (this._state === 'connected') return Promise.resolve();
    // Return existing promise for concurrent callers — avoids hang when
    // _onOpen fires synchronously inside _createSocket (P2 #3).
    if (this._connectPromise) return this._connectPromise;

    this._connectPromise = new Promise<void>((resolve, reject) => {
      this._connectResolve = resolve;
      this._connectReject = reject;
      this._setState('connecting');
      this._createSocket(this._config.url);
    });
    return this._connectPromise;
  }

  async disconnect(): Promise<void> {
    this._clearTimers();

    // Reject any pending connect() promise
    if (this._connectReject) {
      this._connectReject(new Error('disconnect() called'));
      this._connectResolve = null;
      this._connectReject = null;
    }
    this._connectPromise = null;

    this._closeSocket();
    this._setState('disconnected');
    this._reconnectAttempts = 0;
  }

  async send(message: TransportMessage): Promise<void> {
    if (!this._isSocketOpen()) {
      throw new Error('WebSocket not connected');
    }
    const wire = JSON.stringify({
      type: 'transport',
      payload: message,
      timestamp: Date.now(),
    });
    this._sendRaw(wire);
  }

  onMessage(handler: MessageHandler): void {
    this._handlers.push(handler);
  }

  onStateChange(listener: StateChangeListener): void {
    this._stateListeners.push(listener);
  }

  /** Call from subclass when socket opens. */
  protected _onOpen(): void {
    this._setState('connected');
    this._reconnectAttempts = 0;
    this._backoffMs = this._config.initialBackoffMs!;
    this._startHeartbeat();
    this._sendVersionNegotiation();

    // Delay connect() resolution until version negotiation completes,
    // so serverVersion is available when the promise resolves (P2 #1).
    // Timeout fallback ensures connect() never hangs if server doesn't respond.
    if (this._connectResolve) {
      this._versionNegotiationTimer = setTimeout(() => {
        this._resolveConnect();
      }, 5_000);
    }
  }

  /** Call from subclass when socket receives a message. */
  protected _onMessage(data: string): void {
    try {
      const wire = JSON.parse(data) as { type: string; payload?: unknown };

      if (wire.type === 'heartbeat_ack') {
        this._missedHeartbeats = 0;
        return;
      }

      if (wire.type === 'heartbeat') {
        this._sendRaw(JSON.stringify({ type: 'heartbeat_ack', timestamp: Date.now() }));
        return;
      }

      if (wire.type === 'version_negotiation' && wire.payload) {
        const negotiation = wire.payload as { server_version?: string; compatible?: boolean };
        if (negotiation.server_version) {
          this._serverVersion = negotiation.server_version;
        }
        // Version received — resolve pending connect() so serverVersion is available (P2 #1)
        this._resolveConnect();
        return;
      }

      if (wire.type === 'transport' && wire.payload) {
        const msg = wire.payload as TransportMessage;
        for (const handler of this._handlers) {
          try { handler(msg); } catch { /* isolation */ }
        }
      }
    } catch {
      // Invalid message — ignore
    }
  }

  /** Call from subclass when socket closes. */
  protected _onClose(): void {
    this._clearTimers();

    // Reject pending connect() if socket closed before opening
    if (this._connectReject) {
      this._connectReject(new Error('WebSocket closed before connection established'));
      this._connectResolve = null;
      this._connectReject = null;
      this._connectPromise = null;
    }

    if (this._state === 'disconnected') return;

    if (this._config.autoReconnect) {
      const max = this._config.maxReconnectAttempts!;
      if (max > 0 && this._reconnectAttempts >= max) {
        this._setState('disconnected');
        return;
      }
      this._setState('reconnecting');
      this._scheduleReconnect();
    } else {
      this._setState('disconnected');
    }
  }

  /** Call from subclass when socket errors. */
  protected _onError(): void {
    // Error typically followed by close — handled in _onClose
  }

  private _setState(state: ConnectionState): void {
    if (this._state === state) return;
    this._state = state;
    for (const listener of this._stateListeners) {
      try { listener(state); } catch { /* isolation */ }
    }
  }

  private _startHeartbeat(): void {
    this._missedHeartbeats = 0;
    this._heartbeatTimer = setInterval(() => {
      if (!this._isSocketOpen()) return;

      this._missedHeartbeats++;
      if (this._missedHeartbeats > this._config.maxMissedHeartbeats!) {
        this._closeSocket();
        return;
      }

      this._sendRaw(JSON.stringify({ type: 'heartbeat', timestamp: Date.now() }));
    }, this._config.heartbeatIntervalMs!);
  }

  /** Send client version to server; server responds with its version for negotiation. */
  private _sendVersionNegotiation(): void {
    this._sendRaw(JSON.stringify({
      type: 'version_negotiation',
      payload: {
        client_version: PROTOCOL_VERSION,
      },
      timestamp: Date.now(),
    }));
  }

  /** Get the negotiated server version (available after version_negotiation response). */
  get serverVersion(): string | null {
    return this._serverVersion;
  }

  private _scheduleReconnect(): void {
    this._reconnectTimer = setTimeout(() => {
      this._reconnectAttempts++;
      this._backoffMs = Math.min(this._backoffMs * 2, this._config.maxBackoffMs!);
      void this.connect();
    }, this._backoffMs);
  }

  /** Resolve the pending connect() promise (idempotent). */
  private _resolveConnect(): void {
    if (this._versionNegotiationTimer) {
      clearTimeout(this._versionNegotiationTimer);
      this._versionNegotiationTimer = null;
    }
    if (this._connectResolve) {
      this._connectResolve();
      this._connectResolve = null;
      this._connectReject = null;
      this._connectPromise = null;
    }
  }

  private _clearTimers(): void {
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null; }
    if (this._versionNegotiationTimer) { clearTimeout(this._versionNegotiationTimer); this._versionNegotiationTimer = null; }
  }
}
