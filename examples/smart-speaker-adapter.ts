/**
 * 示例适配器 1: 智能音箱
 *
 * 通过 DLNA/UPnP 协议控制智能音箱（小爱同学、天猫精灵、Echo 等）。
 * 支持 TTS 语音播放和设备状态监控。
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

export interface SmartSpeakerConfig {
  deviceId: string;
  deviceName?: string;
  /** DLNA device URL */
  dlnaUrl: string;
  /** Volume (0-100) */
  defaultVolume?: number;
}

// ── DLNA 客户端接口 ──────────────────────────────────────────────────────

export interface DLNAClient {
  connect(url: string): Promise<void>;
  disconnect(): Promise<void>;
  play(uri: string): Promise<void>;
  stop(): Promise<void>;
  setVolume(level: number): Promise<void>;
  getTransportInfo(): Promise<{ state: 'playing' | 'stopped' | 'paused'; volume: number }>;
  readonly connected: boolean;
}

// ── 适配器 ────────────────────────────────────────────────────────────────

export class SmartSpeakerAdapter extends DeviceAdapter {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly deviceType = 'speaker';

  readonly perceptionCapabilities: PerceptionEventType[] = [
    PerceptionEventTypes.DEVICE_STATE,
  ];

  readonly actionCapabilities: ActionType[] = [
    ActionTypes.SPEAK,
    ActionTypes.DEVICE,
  ];

  private _client: DLNAClient;
  private _config: SmartSpeakerConfig;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: SmartSpeakerConfig, client: DLNAClient) {
    super();
    this.deviceId = config.deviceId;
    this.deviceName = config.deviceName ?? 'Smart Speaker';
    this._config = config;
    this._client = client;
  }

  async connect(): Promise<void> {
    if (this._connected) return;
    await this._client.connect(this._config.dlnaUrl);
    this._connected = true;

    if (this._config.defaultVolume !== undefined) {
      await this._client.setVolume(this._config.defaultVolume);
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
    if (!this._connected) throw new Error('Speaker not connected');
    this._perceiving = true;

    // Poll transport state every 5s
    this._pollTimer = setInterval(async () => {
      try {
        const info = await this._client.getTransportInfo();
        const event = createPerceptionEvent(
          this.deviceId,
          PerceptionEventTypes.DEVICE_STATE,
          { state: info.state, volume: info.volume },
          1.0,
        );
        this.emitPerception(event);
      } catch {
        // Network error — skip this poll
      }
    }, 5000);
  }

  async stopPerception(): Promise<void> {
    this._perceiving = false;
    this._stopPolling();
  }

  async executeAction(action: ActionCommand): Promise<ActionResult> {
    if (!this._connected) {
      return { action_id: action.action_id, status: 'failed', error: 'Speaker not connected' };
    }

    const payload = action.payload as Record<string, unknown>;

    try {
      if (action.type === 'speak') {
        // TTS: 需要外部 TTS 服务生成音频 URL
        const audioUrl = payload.audio_url as string;
        if (!audioUrl) {
          return { action_id: action.action_id, status: 'rejected', error: 'No audio_url in speak payload' };
        }
        await this._client.play(audioUrl);
        return { action_id: action.action_id, status: 'executed', result: { playing: true } };
      }

      if (action.type === 'device') {
        const command = payload.command as string;
        if (command === 'stop') {
          await this._client.stop();
        } else if (command === 'set_volume') {
          await this._client.setVolume(payload.volume as number);
        } else {
          return { action_id: action.action_id, status: 'rejected', error: `Unknown command: ${command}` };
        }
        return { action_id: action.action_id, status: 'executed' };
      }

      return { action_id: action.action_id, status: 'rejected', error: `Unsupported: ${action.type}` };
    } catch (err) {
      return { action_id: action.action_id, status: 'failed', error: String(err) };
    }
  }

  private _stopPolling(): void {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }
}
