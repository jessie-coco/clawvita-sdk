/**
 * Example: Smart Home Hub Adapter
 *
 * Demonstrates building a DeviceAdapter that bridges a smart home hub
 * (e.g. Home Assistant, SmartThings) to ClawVita. The adapter:
 *
 * 1. Reports environment sensor data as perception events
 * 2. Accepts device/actuator actions to control lights, thermostats, etc.
 *
 * This is a simulation — replace the mock SmartHomeAPI with your real
 * hub's REST/WebSocket client.
 *
 * Run: npx tsx examples/smart-home-adapter.ts
 */

import {
  DeviceAdapter,
  createPerceptionEvent,
  PerceptionEventTypes,
  ActionTypes,
} from '@clawvita/sdk';
import type {
  PerceptionEventType,
  ActionType,
  ActionCommand,
  ActionResult,
} from '@clawvita/sdk';

// ── Mock Smart Home API ────────────────────────────────────────────────────
// Replace this with your actual hub client (Home Assistant REST, MQTT, etc.)

interface SensorReading {
  temperature: number;
  humidity: number;
  lightLevel: number;
  motionDetected: boolean;
}

class SmartHomeAPI {
  private _connected = false;

  async connect(hubUrl: string): Promise<void> {
    // In production: establish connection to your hub
    console.log(`  [Hub] Connecting to ${hubUrl}...`);
    this._connected = true;
  }

  async disconnect(): Promise<void> {
    this._connected = false;
  }

  async getSensorData(): Promise<SensorReading> {
    // In production: query real sensors
    return {
      temperature: 22.5 + Math.random() * 3,
      humidity: 45 + Math.random() * 20,
      lightLevel: Math.round(Math.random() * 100),
      motionDetected: Math.random() > 0.7,
    };
  }

  async setLight(room: string, on: boolean, brightness?: number): Promise<void> {
    console.log(`  [Hub] Light ${room}: ${on ? 'ON' : 'OFF'}${brightness != null ? ` (${brightness}%)` : ''}`);
  }

  async setThermostat(target: number): Promise<void> {
    console.log(`  [Hub] Thermostat → ${target}°C`);
  }

  get connected() { return this._connected; }
}

// ── Smart Home Adapter ─────────────────────────────────────────────────────

interface SmartHomeConfig {
  deviceId: string;
  deviceName?: string;
  hubUrl: string;
  pollIntervalMs?: number;
}

export class SmartHomeAdapter extends DeviceAdapter {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly deviceType = 'hub';

  readonly perceptionCapabilities: PerceptionEventType[] = [
    PerceptionEventTypes.ENVIRONMENT,
    PerceptionEventTypes.ACTIVITY,
    PerceptionEventTypes.DEVICE_STATE,
  ];

  readonly actionCapabilities: ActionType[] = [
    ActionTypes.DEVICE,
    ActionTypes.ACTUATOR,
    ActionTypes.NOTIFY,
  ];

  private _hub: SmartHomeAPI;
  private _config: SmartHomeConfig;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: SmartHomeConfig) {
    super();
    this.deviceId = config.deviceId;
    this.deviceName = config.deviceName ?? 'Smart Home Hub';
    this._config = config;
    this._hub = new SmartHomeAPI();
  }

  async connect(): Promise<void> {
    if (this._connected) return;
    await this._hub.connect(this._config.hubUrl);
    this._connected = true;
  }

  async disconnect(): Promise<void> {
    if (!this._connected) return;
    await this.stopPerception();
    await this._hub.disconnect();
    this._connected = false;
  }

  async startPerception(types: PerceptionEventType[]): Promise<void> {
    if (!this._connected) throw new Error('Hub not connected');
    this._perceiving = true;

    const interval = this._config.pollIntervalMs ?? 5000;

    this._pollTimer = setInterval(async () => {
      if (!this._perceiving) return;

      try {
        const data = await this._hub.getSensorData();

        // Emit environment reading
        this.emitPerception(createPerceptionEvent(
          this.deviceId,
          PerceptionEventTypes.ENVIRONMENT,
          {
            subtype: 'climate',
            snapshot: {
              temperature: { value: Math.round(data.temperature * 10) / 10, unit: '°C' },
              humidity: { value: Math.round(data.humidity * 10) / 10, unit: '%' },
              light_level: { value: data.lightLevel, unit: 'lux' },
            },
          },
          0.95,
        ));

        // Emit motion activity when detected
        if (data.motionDetected) {
          this.emitPerception(createPerceptionEvent(
            this.deviceId,
            PerceptionEventTypes.ACTIVITY,
            { activity: 'walking', source: 'motion_sensor' },
            0.85,
          ));
        }
      } catch {
        // Sensor read failed — skip this cycle
      }
    }, interval);
  }

  async stopPerception(): Promise<void> {
    this._perceiving = false;
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  async executeAction(action: ActionCommand): Promise<ActionResult> {
    if (!this._connected) {
      return { action_id: action.action_id, status: 'failed', error: 'Hub not connected' };
    }

    const payload = action.payload as Record<string, unknown>;

    try {
      switch (action.type) {
        case 'device': {
          const target = payload.target as string;
          const command = payload.command as string;

          if (target === 'light') {
            await this._hub.setLight(
              (payload.room as string) ?? 'living_room',
              command === 'on',
              payload.brightness as number | undefined,
            );
            return { action_id: action.action_id, status: 'executed' };
          }

          if (target === 'thermostat') {
            await this._hub.setThermostat(payload.temperature as number);
            return { action_id: action.action_id, status: 'executed' };
          }

          return { action_id: action.action_id, status: 'rejected', error: `Unknown target: ${target}` };
        }

        case 'actuator': {
          // Forward generic actuator commands to the hub
          console.log(`  [Hub] Actuator:`, payload);
          return { action_id: action.action_id, status: 'executed' };
        }

        case 'notify': {
          const level = payload.level as string;
          const message = payload.message as string;
          console.log(`  [Hub] Notification (${level}): ${message}`);
          return { action_id: action.action_id, status: 'executed' };
        }

        default:
          return { action_id: action.action_id, status: 'rejected', error: `Unsupported: ${action.type}` };
      }
    } catch (err) {
      return { action_id: action.action_id, status: 'failed', error: String(err) };
    }
  }
}

// ── Demo ───────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Smart Home Adapter Demo ===\n');

  // 1. Create and connect the adapter
  const hub = new SmartHomeAdapter({
    deviceId: 'hub-001',
    deviceName: 'Home Assistant Hub',
    hubUrl: 'http://homeassistant.local:8123',
    pollIntervalMs: 3000,
  });

  // 2. Listen for perception events
  hub.onPerception((event) => {
    console.log(`\n◉ [${event.type}] confidence=${event.confidence}`);
    console.log(`  ${JSON.stringify(event.payload)}`);
  });

  // 3. Connect and start sensing
  await hub.connect();
  console.log('✓ Hub connected');
  console.log(`  Device info:`, hub.toDeviceInfo());

  await hub.startPerception([
    PerceptionEventTypes.ENVIRONMENT,
    PerceptionEventTypes.ACTIVITY,
  ]);
  console.log('✓ Perception started (polling every 3s)\n');

  // 4. Simulate agent sending actions after a few readings
  setTimeout(async () => {
    console.log('\n--- Agent sends actions ---');

    // Turn on living room light
    const lightResult = await hub.executeAction({
      action_id: 'act-demo-1',
      timestamp: Date.now(),
      type: 'device',
      priority: 'normal',
      payload: { target: 'light', command: 'on', room: 'living_room', brightness: 80 },
    });
    console.log(`  Light result: ${lightResult.status}`);

    // Set thermostat
    const thermoResult = await hub.executeAction({
      action_id: 'act-demo-2',
      timestamp: Date.now(),
      type: 'device',
      priority: 'normal',
      payload: { target: 'thermostat', command: 'set', temperature: 23 },
    });
    console.log(`  Thermostat result: ${thermoResult.status}`);
  }, 5000);

  // 5. Stop after 12 seconds
  setTimeout(async () => {
    console.log('\n--- Shutting down ---');
    await hub.disconnect();
    console.log('✓ Hub disconnected');
  }, 12_000);
}

main().catch(console.error);
