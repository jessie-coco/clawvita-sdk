/**
 * 示例适配器 2: 机械臂
 *
 * 通过 TCP/Modbus 协议控制工业机械臂。
 * 支持关节运动控制、位置感知、安全限位。
 *
 * 认证等级：Bronze ✅
 */

import type {
  PerceptionEvent,
  PerceptionEventType,
  ActionCommand,
  ActionResult,
  ActionType,
} from '../src/protocol/types.js';
import { PerceptionEventTypes, ActionTypes } from '../src/protocol/types.js';
import { DeviceAdapter } from '../src/device/device-adapter.js';
import { createPerceptionEvent } from '../src/perception/perception-event.js';

// ── 配置 ──────────────────────────────────────────────────────────────────

export interface RobotArmConfig {
  deviceId: string;
  deviceName?: string;
  /** Controller address (IP:port) */
  controllerAddress: string;
  /** Number of joints (default: 6) */
  joints?: number;
  /** Safety speed limit in mm/s (default: 500) */
  maxSpeed?: number;
}

/** Joint position in degrees */
export interface JointPositions {
  [joint: number]: number;
}

/** Cartesian position */
export interface CartesianPosition {
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

// ── 控制器客户端接口 ─────────────────────────────────────────────────────

export interface RobotArmClient {
  connect(address: string): Promise<void>;
  disconnect(): Promise<void>;
  /** Move joints to target positions */
  moveJoints(positions: JointPositions, speedPercent: number): Promise<void>;
  /** Move to Cartesian position */
  moveLinear(position: CartesianPosition, speedMmPerSec: number): Promise<void>;
  /** Emergency stop */
  emergencyStop(): Promise<void>;
  /** Home all joints */
  home(): Promise<void>;
  /** Read current joint positions */
  getJointPositions(): Promise<JointPositions>;
  /** Read current Cartesian position */
  getCartesianPosition(): Promise<CartesianPosition>;
  /** Read robot state */
  getState(): Promise<{ mode: 'idle' | 'moving' | 'error' | 'estopped'; errorCode?: number }>;
  onStateChange(handler: (state: Record<string, unknown>) => void): void;
  readonly connected: boolean;
}

// ── 适配器 ────────────────────────────────────────────────────────────────

export class RobotArmAdapter extends DeviceAdapter {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly deviceType = 'robot';

  readonly perceptionCapabilities: PerceptionEventType[] = [
    PerceptionEventTypes.DEVICE_STATE,
    PerceptionEventTypes.ACTIVITY,
  ];

  readonly actionCapabilities: ActionType[] = [
    ActionTypes.ACTUATOR,
    ActionTypes.DEVICE,
  ];

  private _client: RobotArmClient;
  private _config: Required<RobotArmConfig>;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;
  private _stateHandlerRegistered = false;

  /** Default joint angle limits in degrees (symmetric around 0) */
  static readonly JOINT_ANGLE_LIMIT = 360;

  constructor(config: RobotArmConfig, client: RobotArmClient) {
    super();
    this.deviceId = config.deviceId;
    this.deviceName = config.deviceName ?? 'Robot Arm';
    this._client = client;
    this._config = {
      ...config,
      joints: config.joints ?? 6,
      maxSpeed: config.maxSpeed ?? 500,
      deviceName: config.deviceName ?? 'Robot Arm',
    };
  }

  async connect(): Promise<void> {
    if (this._connected) return;
    await this._client.connect(this._config.controllerAddress);
    this._connected = true;

    // P1-2: register handler only once
    if (!this._stateHandlerRegistered) {
      this._client.onStateChange((state) => {
        if (!this._perceiving) return;
        const event = createPerceptionEvent(
          this.deviceId,
          PerceptionEventTypes.DEVICE_STATE,
          { robot_state: state },
          1.0,
        );
        this.emitPerception(event);
      });
      this._stateHandlerRegistered = true;
    }
  }

  async disconnect(): Promise<void> {
    if (!this._connected) return;
    this._stopPolling();
    await this._client.disconnect();
    this._connected = false;
    this._perceiving = false;
  }

  async startPerception(types: PerceptionEventType[]): Promise<void> {
    if (!this._connected) throw new Error('Robot arm not connected');
    this._perceiving = true;

    // Poll joint positions at 10Hz for activity tracking
    if (types.includes(PerceptionEventTypes.ACTIVITY)) {
      this._pollTimer = setInterval(async () => {
        try {
          const joints = await this._client.getJointPositions();
          const cartesian = await this._client.getCartesianPosition();
          const event = createPerceptionEvent(
            this.deviceId,
            PerceptionEventTypes.ACTIVITY,
            {
              activity: 'robot_motion',
              joints,
              cartesian,
            },
            1.0,
          );
          this.emitPerception(event);
        } catch {
          // Skip on error
        }
      }, 100);
    }
  }

  async stopPerception(): Promise<void> {
    this._perceiving = false;
    this._stopPolling();
  }

  async executeAction(action: ActionCommand): Promise<ActionResult> {
    if (!this._connected) {
      return { action_id: action.action_id, status: 'failed', error: 'Robot arm not connected' };
    }

    const payload = action.payload as Record<string, unknown>;

    try {
      if (action.type === 'actuator') {
        const command = payload.command as string;

        if (command === 'move_joints') {
          const positions = payload.positions as JointPositions;

          // P1-1: validate joint indices and angle ranges
          const validationError = this._validateJointPositions(positions);
          if (validationError) {
            return { action_id: action.action_id, status: 'rejected', error: validationError };
          }

          const speed = Math.min(
            (payload.speed_percent as number) ?? 50,
            100,
          );
          await this._client.moveJoints(positions, speed);
          return { action_id: action.action_id, status: 'executed' };
        }

        if (command === 'move_linear') {
          const position = payload.position as CartesianPosition;
          const speed = Math.min(
            (payload.speed_mm_per_sec as number) ?? 100,
            this._config.maxSpeed,
          );
          await this._client.moveLinear(position, speed);
          return { action_id: action.action_id, status: 'executed' };
        }

        if (command === 'home') {
          await this._client.home();
          return { action_id: action.action_id, status: 'executed' };
        }

        return { action_id: action.action_id, status: 'rejected', error: `Unknown actuator command: ${command}` };
      }

      if (action.type === 'device') {
        const command = payload.command as string;
        if (command === 'emergency_stop') {
          await this._client.emergencyStop();
          return { action_id: action.action_id, status: 'executed', result: { estopped: true } };
        }
        return { action_id: action.action_id, status: 'rejected', error: `Unknown device command: ${command}` };
      }

      return { action_id: action.action_id, status: 'rejected', error: `Unsupported: ${action.type}` };
    } catch (err) {
      return { action_id: action.action_id, status: 'failed', error: String(err) };
    }
  }

  /** Validate joint indices (0 to joints-1) and angle range */
  private _validateJointPositions(positions: JointPositions): string | null {
    if (!positions || typeof positions !== 'object') {
      return 'positions must be an object mapping joint index to angle';
    }
    for (const [key, angle] of Object.entries(positions)) {
      const joint = Number(key);
      if (isNaN(joint) || joint < 0 || joint >= this._config.joints || !Number.isInteger(joint)) {
        return `Invalid joint index ${key}: must be integer 0-${this._config.joints - 1}`;
      }
      if (typeof angle !== 'number' || isNaN(angle)) {
        return `Invalid angle for joint ${key}: must be a number`;
      }
      const limit = RobotArmAdapter.JOINT_ANGLE_LIMIT;
      if (angle < -limit || angle > limit) {
        return `Joint ${key} angle ${angle}° exceeds limit ±${limit}°`;
      }
    }
    return null;
  }

  private _stopPolling(): void {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }
}
