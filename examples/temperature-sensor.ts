/**
 * Example: Temperature Sensor Adapter
 *
 * Demonstrates how to build a Device Adapter using @clawvita/sdk.
 * This adapter simulates a temperature sensor that reads data every 5 seconds.
 *
 * Usage:
 *   import { TemperatureSensorAdapter } from './temperature-sensor.js';
 *   const sensor = new TemperatureSensorAdapter({ deviceId: 'temp-001' });
 *   sensor.onPerception((event) => console.log('Reading:', event));
 *   await sensor.connect();
 *   await sensor.startPerception(['environment']);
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

interface SensorConfig {
  deviceId: string;
  deviceName?: string;
  readIntervalMs?: number;
}

export class TemperatureSensorAdapter extends DeviceAdapter {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly deviceType = 'sensor';
  readonly perceptionCapabilities: PerceptionEventType[] = [
    PerceptionEventTypes.ENVIRONMENT,
  ];
  readonly actionCapabilities: ActionType[] = [ActionTypes.DEVICE];

  private _readInterval: ReturnType<typeof setInterval> | null = null;
  private _intervalMs: number;

  constructor(config: SensorConfig) {
    super();
    this.deviceId = config.deviceId;
    this.deviceName = config.deviceName ?? `Temp Sensor (${config.deviceId})`;
    this._intervalMs = config.readIntervalMs ?? 5000;
  }

  async connect(): Promise<void> {
    if (this._connected) return;
    // In a real adapter: open serial port, BLE connection, etc.
    this._connected = true;
  }

  async disconnect(): Promise<void> {
    if (!this._connected) return;
    await this.stopPerception();
    this._connected = false;
  }

  async startPerception(types: PerceptionEventType[]): Promise<void> {
    if (!this._connected) throw new Error('Not connected');

    for (const t of types) {
      if (!this.perceptionCapabilities.includes(t)) {
        throw new Error(`Unsupported perception type: ${t}`);
      }
    }

    this._perceiving = true;

    // Start polling sensor readings
    this._readInterval = setInterval(() => {
      if (!this._perceiving) return;

      // Simulate a temperature reading (replace with real sensor I/O)
      const temperature = 20 + Math.random() * 10;
      const humidity = 40 + Math.random() * 30;

      const event = createPerceptionEvent(
        this.deviceId,
        PerceptionEventTypes.ENVIRONMENT,
        {
          subtype: 'temperature',
          value: Math.round(temperature * 10) / 10,
          unit: '°C',
          snapshot: {
            temperature: { value: Math.round(temperature * 10) / 10, unit: '°C' },
            humidity: { value: Math.round(humidity * 10) / 10, unit: '%' },
          },
        },
        0.95,
      );

      this.emitPerception(event);
    }, this._intervalMs);
  }

  async stopPerception(): Promise<void> {
    this._perceiving = false;
    if (this._readInterval) {
      clearInterval(this._readInterval);
      this._readInterval = null;
    }
  }

  async executeAction(action: ActionCommand): Promise<ActionResult> {
    if (!this._connected) {
      return { action_id: action.action_id, status: 'failed', error: 'Not connected' };
    }

    const payload = action.payload as Record<string, unknown>;

    if (payload.command === 'calibrate') {
      // Simulate calibration
      return { action_id: action.action_id, status: 'executed', result: { calibrated: true } };
    }

    return {
      action_id: action.action_id,
      status: 'rejected',
      error: `Unknown command: ${payload.command}`,
    };
  }
}
