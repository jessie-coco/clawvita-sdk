# @clawvita/sdk

TypeScript SDK for building **"Works with ClawVita"** integrations — connect AI agents and physical devices to the ClawVita platform.

## Install

```bash
npm install @clawvita/sdk
```

> **Peer dependency:** Install `@types/ws` for TypeScript type support:
> ```bash
> npm install -D @types/ws
> ```

## Quick Start

### Agent Client — Connect an AI Agent

```ts
import { AgentClient } from '@clawvita/sdk';

const agent = new AgentClient({
  serverUrl: 'wss://your-server.com/clawvita/ws/agent',
  apiKey: 'cvak_your_api_key',
});

// Listen for perception events from the physical world
agent.on('perception', (event) => {
  console.log(`[${event.type}] ${JSON.stringify(event.payload)}`);
});

// React when connected
agent.on('connected', (info) => {
  console.log(`Connected as ${info.name} (${info.agentId})`);

  // Send an action to the physical world
  agent.sendAction({
    type: 'speak',
    payload: { text: 'Hello from my agent!', language: 'en' },
  });
});

await agent.connect();
```

### Device Adapter — Connect a Physical Device

```ts
import { DeviceAdapter, createPerceptionEvent, PerceptionEventTypes } from '@clawvita/sdk';
import type { PerceptionEventType, ActionType, ActionCommand, ActionResult } from '@clawvita/sdk';

class MyMotionSensor extends DeviceAdapter {
  readonly deviceId = 'motion-001';
  readonly deviceName = 'Hallway Motion Sensor';
  readonly deviceType = 'sensor';
  readonly perceptionCapabilities: PerceptionEventType[] = [PerceptionEventTypes.ACTIVITY];
  readonly actionCapabilities: ActionType[] = [];

  async connect() { this._connected = true; }
  async disconnect() { this._connected = false; }

  async startPerception() {
    this._perceiving = true;
    // Emit events when motion is detected
    this.emitPerception(createPerceptionEvent(
      this.deviceId,
      PerceptionEventTypes.ACTIVITY,
      { activity: 'walking', acceleration: { x: 0.1, y: 0.8, z: 0.2 } },
      0.92,
    ));
  }

  async stopPerception() { this._perceiving = false; }
  async executeAction(action: ActionCommand): Promise<ActionResult> {
    return { action_id: action.action_id, status: 'rejected', error: 'No actions supported' };
  }
}
```

## API Overview

### AgentClient

The agent-side WebSocket client. Connects to ClawVita, authenticates via API key, and provides a bidirectional event stream.

| Method | Description |
|--------|-------------|
| `connect()` | Connect and authenticate with the server |
| `disconnect()` | Gracefully disconnect (can reconnect later) |
| `destroy()` | Permanently destroy the client |
| `sendAction(action)` | Send an action command to the physical world |
| `subscribe(types)` | Subscribe to additional perception event types |
| `unsubscribe(types)` | Unsubscribe from perception event types |
| `on(event, listener)` | Register an event listener |
| `off(event, listener)` | Remove an event listener |
| `getState()` | Get connection state: `disconnected` \| `connecting` \| `connected` \| `reconnecting` |
| `getAgentId()` | Get agent ID (available after `connected` event) |

**Events:**

| Event | Callback Signature | Description |
|-------|-------------------|-------------|
| `perception` | `(event: PerceptionEvent) => void` | Incoming sensor data from devices |
| `connected` | `(info: { agentId, name, subscriptions }) => void` | Successfully authenticated |
| `disconnected` | `(reason: string) => void` | Connection lost |
| `error` | `(error: { code, message }) => void` | Error occurred |
| `stateChange` | `(state: ConnectionState) => void` | Connection state changed |

**Config:**

```ts
interface AgentClientConfig {
  serverUrl: string;           // WebSocket URL (wss:// required for non-localhost)
  apiKey: string;              // API key from agent registration
  autoReconnect?: boolean;     // Default: true
  initialBackoffMs?: number;   // Default: 1000
  maxBackoffMs?: number;       // Default: 30000
  maxReconnectAttempts?: number; // Default: 0 (unlimited)
}
```

### DeviceAdapter

Abstract base class for device integrations. Extend this to connect hardware to ClawVita.

| Property / Method | Description |
|-------------------|-------------|
| `deviceId` | Unique device identifier (abstract) |
| `deviceName` | Human-readable name (abstract) |
| `deviceType` | Type: `phone`, `speaker`, `camera`, `sensor`, `wearable`, etc. (abstract) |
| `perceptionCapabilities` | Event types this device can produce (abstract) |
| `actionCapabilities` | Action types this device can execute (abstract) |
| `connect()` | Connect to the physical device (abstract) |
| `disconnect()` | Disconnect from the device (abstract) |
| `startPerception(types)` | Start producing perception events (abstract) |
| `stopPerception()` | Stop producing events (abstract) |
| `executeAction(action)` | Execute an action command (abstract) |
| `onPerception(handler)` | Register a perception event handler |
| `emitPerception(event)` | Emit a perception event (protected, call from subclass) |
| `connected` | Whether the device is currently connected |
| `isPerceiving` | Whether the device is currently producing events |
| `toDeviceInfo()` | Serialize device state as `DeviceInfo` |

### Protocol Types

**Perception Events** — sensor data flowing from physical world to agent:

| Type | Constant | Payload |
|------|----------|---------|
| Speech transcription | `PerceptionEventTypes.TRANSCRIPT` | `{ text, language, speaker_id?, is_partial }` |
| Visual scene | `PerceptionEventTypes.SCENE` | `{ description, objects?, text_ocr?, people? }` |
| GPS location | `PerceptionEventTypes.LOCATION` | `{ latitude, longitude, accuracy, speed?, bearing?, activity? }` |
| Motion/activity | `PerceptionEventTypes.ACTIVITY` | `{ activity, acceleration? }` |
| Environment data | `PerceptionEventTypes.ENVIRONMENT` | `{ metric, value, unit }` |
| Device state change | `PerceptionEventTypes.DEVICE_STATE` | (device-specific) |
| Device connected | `PerceptionEventTypes.DEVICE_CONNECTED` | (device info) |
| Device disconnected | `PerceptionEventTypes.DEVICE_DISCONNECTED` | (device info) |

**Action Commands** — instructions flowing from agent to physical world:

| Type | Constant | Payload |
|------|----------|---------|
| Text-to-speech | `ActionTypes.SPEAK` | `{ text, language?, emotion? }` |
| Screen display | `ActionTypes.DISPLAY` | `{ content_type, title?, body?, image_url?, actions? }` |
| Notification | `ActionTypes.NOTIFY` | `{ level, message?, vibrate?, sound? }` |
| Device control | `ActionTypes.DEVICE` | (device-specific) |
| Actuator control | `ActionTypes.ACTUATOR` | (device-specific) |
| Navigation | `ActionTypes.NAVIGATE` | (device-specific) |

### Factory Functions

```ts
// Perception events
createPerceptionEvent(deviceId, type, payload, confidence)

// Action commands
createSpeakAction(payload, priority?, targetDevice?)
createDisplayAction(payload, priority?, targetDevice?)
createNotifyAction(payload, priority?, targetDevice?)
createDeviceAction(payload, priority?, targetDevice?)
```

## Examples

See the [`examples/`](./examples/) directory:

| Example | Description |
|---------|-------------|
| [`agent-connection.ts`](./examples/agent-connection.ts) | AgentClient: connect, listen for events, send actions |
| [`smart-home-adapter.ts`](./examples/smart-home-adapter.ts) | DeviceAdapter: smart home hub with sensors + actuators |
| [`temperature-sensor.ts`](./examples/temperature-sensor.ts) | DeviceAdapter: simple polling sensor |
| [`smart-speaker-adapter.ts`](./examples/smart-speaker-adapter.ts) | DeviceAdapter: DLNA smart speaker |
| [`hello-world.ts`](./examples/hello-world.ts) | Full demo: devices, agents, perception, actions, arbitration |

Run any example:
```bash
npx tsx examples/agent-connection.ts
```

## Protocol Version

Current protocol version: **1.0.0**

Version compatibility follows semver major — clients and servers with the same major version are compatible. Use `isVersionCompatible()` to check:

```ts
import { isVersionCompatible } from '@clawvita/sdk';

const result = isVersionCompatible('1.0.0', '1.2.0');
// { compatible: true, negotiated_version: '1.0.0', ... }
```

## License

MIT
