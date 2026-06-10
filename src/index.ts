/**
 * @clawvita/sdk — ClawVita SDK
 *
 * Connect AI agents and IoT devices to ClawVita's perception-intelligence-action pipeline.
 *
 * Agent quick start:
 * ```ts
 * import { AgentClient } from '@clawvita/sdk';
 *
 * const agent = new AgentClient({ serverUrl: 'wss://host/clawvita/ws/agent', apiKey: 'cvak_...' });
 * agent.on('perception', (event) => console.log(event));
 * await agent.connect();
 * ```
 *
 * Device quick start:
 * ```ts
 * import { DeviceAdapter, createPerceptionEvent } from '@clawvita/sdk';
 *
 * class MySensor extends DeviceAdapter {
 *   // ... implement lifecycle hooks
 * }
 * ```
 */

// ── Protocol Types ──────────────────────────────────────────────────────────
export {
  PROTOCOL_VERSION,
  PerceptionEventTypes,
  ActionTypes,
  isVersionCompatible,
  isRegisteredEventType,
  isRegisteredActionType,
  serializeEvent,
  deserializeEvent,
  serializeAction,
  deserializeAction,
} from './protocol/types.js';

export type {
  PerceptionEvent,
  PerceptionEventType,
  TranscriptPayload,
  ScenePayload,
  LocationPayload,
  ActivityPayload,
  ActionCommand,
  ActionResult,
  ActionType,
  ActionStatus,
  ActionPriority,
  SpeakPayload,
  DisplayPayload,
  NotifyPayload,
  DeviceInfo,
  WorldContext,
  Transport,
  TransportConfig,
  TransportMessage,
} from './protocol/types.js';

// ── Device Adapter ──────────────────────────────────────────────────────────
export { DeviceAdapter } from './device/device-adapter.js';
export type { PerceptionHandler } from './device/device-adapter.js';

// ── Perception Event Factory ────────────────────────────────────────────────
export { createPerceptionEvent } from './perception/perception-event.js';

// ── Action Command Factory ──────────────────────────────────────────────────
export {
  createSpeakAction,
  createDisplayAction,
  createNotifyAction,
  createDeviceAction,
} from './action/action-command.js';

// ── WebSocket Transport ─────────────────────────────────────────────────────
export { WebSocketTransportBase } from './transport/websocket-transport.js';
export type {
  WebSocketTransportConfig,
  ConnectionState as TransportConnectionState,
  StateChangeListener,
} from './transport/websocket-transport.js';

// ── Agent Client (Channel Plugin) ──────────────────────────────────────────
export { AgentClient } from './agent/agent-client.js';
export type {
  AgentClientConfig,
  AgentClientEvents,
  ConnectionState,
} from './agent/agent-client.js';
