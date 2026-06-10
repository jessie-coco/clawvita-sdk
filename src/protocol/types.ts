/**
 * ClawVita Protocol v1.0 — Core Type Definitions
 *
 * Standard bidirectional protocol for Agent ↔ Physical World interaction.
 * Agent-agnostic: any Agent Runtime can connect via this protocol.
 */

// ─── Protocol Version ────────────────────────────────────────────────────────

export const PROTOCOL_VERSION = '1.0.0';

// ─── Event Types ─────────────────────────────────────────────────────────────

/**
 * Phase 0 perception event types.
 * New types can be registered for future phases.
 */
export const PerceptionEventTypes = {
  TRANSCRIPT: 'transcript',
  SCENE: 'scene',
  LOCATION: 'location',
  ACTIVITY: 'activity',
  ENVIRONMENT: 'environment',
  DEVICE_STATE: 'device_state',
  DIGITAL_CONTEXT: 'digital_context',
  DEVICE_CONNECTED: 'device_connected',
  DEVICE_DISCONNECTED: 'device_disconnected',
} as const;

export type PerceptionEventType = typeof PerceptionEventTypes[keyof typeof PerceptionEventTypes];

/**
 * Phase 0 action types.
 */
export const ActionTypes = {
  SPEAK: 'speak',
  DISPLAY: 'display',
  NOTIFY: 'notify',
  DEVICE: 'device',
  ACTUATOR: 'actuator',
  NAVIGATE: 'navigate',
} as const;

export type ActionType = typeof ActionTypes[keyof typeof ActionTypes];

// ─── Perception Events ───────────────────────────────────────────────────────

/**
 * Base perception event — all sensor data flowing from physical world to Agent.
 */
export interface PerceptionEvent {
  /** Unique event identifier */
  event_id: string;
  /** Source device identifier */
  device_id: string;
  /** Unix timestamp in milliseconds */
  timestamp: number;
  /** Event type — must be a registered PerceptionEventType */
  type: PerceptionEventType;
  /** Confidence score [0.0, 1.0] */
  confidence: number;
  /** Type-specific payload */
  payload: Record<string, unknown>;
}

/** Speech-to-text transcription result */
export interface TranscriptPayload {
  text: string;
  language: string;
  speaker_id?: string;
  is_partial: boolean;
}

/** Visual scene analysis result */
export interface ScenePayload {
  description: string;
  objects?: string[];
  text_ocr?: string;
  people?: string[];
}

/** GPS/location data */
export interface LocationPayload {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed?: number;
  bearing?: number;
  activity?: 'stationary' | 'walking' | 'running' | 'driving';
}

/** Motion/activity classification */
export interface ActivityPayload {
  activity: 'stationary' | 'walking' | 'running' | 'driving' | 'unknown';
  acceleration?: { x: number; y: number; z: number };
}

// ─── Action Commands ─────────────────────────────────────────────────────────

export type ActionPriority = 'normal' | 'urgent' | 'background';

/**
 * Base action command — instructions flowing from Agent to physical world.
 */
export interface ActionCommand {
  /** Unique action identifier */
  action_id: string;
  /** Unix timestamp in milliseconds */
  timestamp: number;
  /** Action type — must be a registered ActionType */
  type: ActionType;
  /** Target device (empty = current context device) */
  target_device?: string;
  /** Execution priority */
  priority: ActionPriority;
  /** Type-specific payload */
  payload: Record<string, unknown>;
}

/** Text-to-speech output */
export interface SpeakPayload {
  text: string;
  language?: string;
  emotion?: 'neutral' | 'happy' | 'sad' | 'urgent';
}

/** Screen display output */
export interface DisplayPayload {
  content_type: 'text' | 'image' | 'card';
  title?: string;
  body?: string;
  image_url?: string;
  actions?: Array<{ label: string; action_id: string }>;
}

/** Notification (vibration/LED/sound) */
export interface NotifyPayload {
  level: 'info' | 'warning' | 'critical';
  message?: string;
  vibrate?: boolean;
  sound?: boolean;
}

// ─── Action Results ──────────────────────────────────────────────────────────

export type ActionStatus = 'executed' | 'failed' | 'pending_confirmation' | 'rejected' | 'timeout';

/**
 * Result of an action execution.
 */
export interface ActionResult {
  /** Matches the action_id of the original command */
  action_id: string;
  /** Execution status */
  status: ActionStatus;
  /** Type-specific result data */
  result?: Record<string, unknown>;
  /** Error message if failed */
  error?: string;
}

// ─── World Context ───────────────────────────────────────────────────────────

export interface DeviceInfo {
  device_id: string;
  name: string;
  type: string;
  perception_capabilities: PerceptionEventType[];
  action_capabilities: ActionType[];
  status: 'online' | 'offline' | 'pairing';
}

/**
 * Aggregated world state snapshot — what the Agent can query about the physical world.
 */
export interface WorldContext {
  session_id: string;
  timestamp: number;
  scene: {
    location?: string;
    activity?: string;
    people?: string[];
  };
  environment?: Record<string, unknown>;
  perception_window: {
    transcripts: PerceptionEvent[];
    scenes: PerceptionEvent[];
    locations: PerceptionEvent[];
    activities: PerceptionEvent[];
    environments: PerceptionEvent[];
    device_states: PerceptionEvent[];
  };
  agent_actions: ActionCommand[];
  available_actions: ActionType[];
  available_devices: DeviceInfo[];
}

// ─── Protocol Interfaces ─────────────────────────────────────────────────────

/**
 * Downlink: Agent Runtime → ClawVita
 * Agent sends commands and queries to the physical world.
 */
export interface ClawVitaDownlink {
  executeAction(action: ActionCommand): Promise<ActionResult>;
  getWorldContext(): Promise<WorldContext>;
  subscribe(agentId: string, eventTypes: PerceptionEventType[]): void;
  unsubscribe(agentId: string): void;
  listDevices(): Promise<DeviceInfo[]>;
}

/**
 * Uplink: ClawVita → Agent Runtime
 * Physical world pushes events to the Agent.
 */
export interface ClawVitaUplink {
  onPerception(events: PerceptionEvent[]): void;
  onActionResult(result: ActionResult): void;
  onDeviceChange(event: PerceptionEvent): void;
  onAlert(alert: PerceptionEvent): void;
}

// ─── Transport Layer Abstraction ─────────────────────────────────────────────

/**
 * Transport layer interface — can be EventBus (Phase 0), WebSocket (Phase 1), or gRPC (Phase 3).
 */
export interface Transport {
  connect(config: TransportConfig): Promise<void>;
  disconnect(): Promise<void>;
  send(message: TransportMessage): Promise<void>;
  onMessage(handler: (message: TransportMessage) => void): void;
  readonly connected: boolean;
}

export interface TransportConfig {
  /** Protocol version for negotiation */
  protocol_version: string;
  /** Transport-specific config (URL, port, etc.) */
  [key: string]: unknown;
}

export interface TransportMessage {
  type: 'perception' | 'action' | 'action_result' | 'world_context' | 'subscribe' | 'device_info' | 'version_negotiation';
  payload: unknown;
  timestamp: number;
}

// ─── Version Negotiation ─────────────────────────────────────────────────────

export interface VersionNegotiation {
  client_version: string;
  server_version: string;
  negotiated_version: string;
  compatible: boolean;
}

/**
 * Check if two protocol versions are compatible.
 * Same major version = compatible (minor/patch differences are fine).
 */
export function isVersionCompatible(clientVersion: string, serverVersion: string): VersionNegotiation {
  const [clientMajor] = clientVersion.split('.').map(Number);
  const [serverMajor] = serverVersion.split('.').map(Number);

  const compatible = clientMajor === serverMajor;
  const negotiated = compatible
    ? `${Math.min(clientMajor, serverMajor)}.0.0`
    : '';

  return {
    client_version: clientVersion,
    server_version: serverVersion,
    negotiated_version: negotiated,
    compatible,
  };
}

// ─── Event Type Registry ─────────────────────────────────────────────────────

const registeredEventTypes = new Set<string>(Object.values(PerceptionEventTypes));
const registeredActionTypes = new Set<string>(Object.values(ActionTypes));

export function isRegisteredEventType(type: string): type is PerceptionEventType {
  return registeredEventTypes.has(type);
}

export function isRegisteredActionType(type: string): type is ActionType {
  return registeredActionTypes.has(type);
}

export function registerEventType(type: string): void {
  registeredEventTypes.add(type);
}

export function registerActionType(type: string): void {
  registeredActionTypes.add(type);
}

// ─── Serialization Helpers ───────────────────────────────────────────────────

export function serializeEvent(event: PerceptionEvent): string {
  return JSON.stringify(event);
}

export function deserializeEvent(json: string): PerceptionEvent {
  const parsed = JSON.parse(json) as PerceptionEvent;
  if (!parsed.event_id || !parsed.device_id || !parsed.type || parsed.timestamp === undefined) {
    throw new Error('Invalid PerceptionEvent: missing required fields');
  }
  if (!isRegisteredEventType(parsed.type)) {
    throw new Error(`Invalid PerceptionEvent: unknown type "${parsed.type}"`);
  }
  if (parsed.confidence < 0 || parsed.confidence > 1) {
    throw new Error(`Invalid PerceptionEvent: confidence must be [0, 1], got ${parsed.confidence}`);
  }
  return parsed;
}

export function serializeAction(action: ActionCommand): string {
  return JSON.stringify(action);
}

export function deserializeAction(json: string): ActionCommand {
  const parsed = JSON.parse(json) as ActionCommand;
  if (!parsed.action_id || !parsed.type || parsed.timestamp === undefined) {
    throw new Error('Invalid ActionCommand: missing required fields');
  }
  if (!isRegisteredActionType(parsed.type)) {
    throw new Error(`Invalid ActionCommand: unknown type "${parsed.type}"`);
  }
  return parsed;
}
