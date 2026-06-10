/**
 * DeviceAdapter — abstract base class for "Works with ClawVita" devices.
 *
 * Extend this class to create a Device Adapter that connects physical hardware
 * to the ClawVita Agent. Implement the lifecycle hooks: connect, disconnect,
 * startPerception, stopPerception, executeAction.
 */

import type {
  PerceptionEvent,
  PerceptionEventType,
  ActionCommand,
  ActionResult,
  ActionType,
  DeviceInfo,
} from '../protocol/types.js';

export type PerceptionHandler = (event: PerceptionEvent) => void;

export abstract class DeviceAdapter {
  /** Unique device identifier */
  abstract readonly deviceId: string;
  /** Human-readable device name */
  abstract readonly deviceName: string;
  /** Device type (e.g. 'phone', 'speaker', 'camera', 'sensor', 'wearable') */
  abstract readonly deviceType: string;
  /** Perception event types this device can produce */
  abstract readonly perceptionCapabilities: PerceptionEventType[];
  /** Action types this device can execute */
  abstract readonly actionCapabilities: ActionType[];

  protected _connected = false;
  protected _perceiving = false;
  protected perceptionHandlers: PerceptionHandler[] = [];

  get connected(): boolean {
    return this._connected;
  }

  get isPerceiving(): boolean {
    return this._perceiving;
  }

  /** Connect to the physical device. Must be idempotent. */
  abstract connect(): Promise<void>;

  /** Disconnect from the device. Must be idempotent. */
  abstract disconnect(): Promise<void>;

  /** Start producing perception events of the given types. */
  abstract startPerception(types: PerceptionEventType[]): Promise<void>;

  /** Stop producing perception events. */
  abstract stopPerception(): Promise<void>;

  /** Execute an action command on the device. */
  abstract executeAction(action: ActionCommand): Promise<ActionResult>;

  /** Register a handler for perception events from this device. */
  onPerception(handler: PerceptionHandler): void {
    this.perceptionHandlers.push(handler);
  }

  /** Emit a perception event to all registered handlers. */
  protected emitPerception(event: PerceptionEvent): void {
    for (const handler of this.perceptionHandlers) {
      try {
        handler(event);
      } catch {
        // Error isolation — one handler's failure doesn't affect others
      }
    }
  }

  /** Serialize this adapter's state as a DeviceInfo object. */
  toDeviceInfo(): DeviceInfo {
    return {
      device_id: this.deviceId,
      name: this.deviceName,
      type: this.deviceType,
      perception_capabilities: [...this.perceptionCapabilities],
      action_capabilities: [...this.actionCapabilities],
      status: this._connected ? 'online' : 'offline',
    };
  }
}
