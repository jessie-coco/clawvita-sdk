/**
 * 示例适配器 3: 智能屏幕
 *
 * 通过 HTTP API 控制智能屏幕（小度在家、Echo Show、Nest Hub 等）。
 * 支持文字/图片/卡片内容展示和摄像头场景感知。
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

export interface SmartDisplayConfig {
  deviceId: string;
  deviceName?: string;
  /** HTTP API base URL */
  apiUrl: string;
  /** API token for authentication */
  apiToken?: string;
  /** Screen resolution */
  resolution?: { width: number; height: number };
  /** Has front camera */
  hasCamera?: boolean;
}

/** Content to display on the screen */
export interface DisplayContent {
  type: 'text' | 'image' | 'card' | 'webpage';
  title?: string;
  body?: string;
  imageUrl?: string;
  url?: string;
  /** Duration in seconds before returning to default screen (0 = persistent) */
  durationSec?: number;
}

// ── HTTP 客户端接口 ──────────────────────────────────────────────────────

export interface DisplayHttpClient {
  get(path: string): Promise<{ status: number; data: unknown }>;
  post(path: string, body?: unknown): Promise<{ status: number; data: unknown }>;
  readonly connected: boolean;
}

// ── 适配器 ────────────────────────────────────────────────────────────────

export class SmartDisplayAdapter extends DeviceAdapter {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly deviceType = 'display';

  private _config: SmartDisplayConfig;
  private _client: DisplayHttpClient;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;
  private _hasCamera: boolean;

  get perceptionCapabilities(): PerceptionEventType[] {
    const caps: PerceptionEventType[] = [PerceptionEventTypes.DEVICE_STATE];
    if (this._hasCamera) {
      caps.push(PerceptionEventTypes.SCENE);
    }
    return caps;
  }

  readonly actionCapabilities: ActionType[] = [
    ActionTypes.DISPLAY,
    ActionTypes.SPEAK,
    ActionTypes.DEVICE,
  ];

  constructor(config: SmartDisplayConfig, client: DisplayHttpClient) {
    super();
    this.deviceId = config.deviceId;
    this.deviceName = config.deviceName ?? 'Smart Display';
    this._config = config;
    this._client = client;
    this._hasCamera = config.hasCamera ?? false;
  }

  async connect(): Promise<void> {
    if (this._connected) return;

    // Verify display is reachable
    const res = await this._client.get('/api/status');
    if (res.status !== 200) {
      throw new Error(`Display API error: status ${res.status}`);
    }
    this._connected = true;
  }

  async disconnect(): Promise<void> {
    if (!this._connected) return;
    this._stopPolling();
    this._connected = false;
    this._perceiving = false;
  }

  async startPerception(types: PerceptionEventType[]): Promise<void> {
    if (!this._connected) throw new Error('Display not connected');
    this._perceiving = true;

    // Poll device state
    this._pollTimer = setInterval(async () => {
      try {
        const res = await this._client.get('/api/status');
        if (res.status === 200) {
          const data = res.data as Record<string, unknown>;
          const event = createPerceptionEvent(
            this.deviceId,
            PerceptionEventTypes.DEVICE_STATE,
            {
              screen_state: data.screen_state, // on/off/standby
              brightness: data.brightness,
              current_content: data.current_content,
              volume: data.volume,
            },
            1.0,
          );
          this.emitPerception(event);
        }
      } catch {
        // Skip on error
      }
    }, 5000);

    // Camera scene polling (if available and requested)
    if (this._hasCamera && types.includes(PerceptionEventTypes.SCENE)) {
      // Scene analysis typically done server-side via snapshot
      // The display sends snapshots periodically to the server
    }
  }

  async stopPerception(): Promise<void> {
    this._perceiving = false;
    this._stopPolling();
  }

  async executeAction(action: ActionCommand): Promise<ActionResult> {
    if (!this._connected) {
      return { action_id: action.action_id, status: 'failed', error: 'Display not connected' };
    }

    const payload = action.payload as Record<string, unknown>;

    try {
      // Display content
      if (action.type === 'display') {
        const content: DisplayContent = {
          type: (payload.content_type as DisplayContent['type']) ?? 'text',
          title: payload.title as string | undefined,
          body: payload.body as string | undefined,
          imageUrl: payload.image_url as string | undefined,
          url: payload.url as string | undefined,
          durationSec: (payload.duration_sec as number) ?? 10,
        };

        const res = await this._client.post('/api/display', content);
        if (res.status !== 200) {
          return { action_id: action.action_id, status: 'failed', error: `Display API returned ${res.status}` };
        }
        return { action_id: action.action_id, status: 'executed', result: { displayed: true } };
      }

      // TTS on display's speaker
      if (action.type === 'speak') {
        const text = payload.text as string;
        if (!text) {
          return { action_id: action.action_id, status: 'rejected', error: 'No text in speak payload' };
        }
        const res = await this._client.post('/api/tts', { text, language: payload.language ?? 'zh-CN' });
        if (res.status !== 200) {
          return { action_id: action.action_id, status: 'failed', error: `TTS API returned ${res.status}` };
        }
        return { action_id: action.action_id, status: 'executed' };
      }

      // Device control (brightness, volume, screen on/off)
      if (action.type === 'device') {
        const command = payload.command as string;

        if (command === 'set_brightness') {
          const level = Math.max(0, Math.min(100, Number(payload.level) || 0));
          await this._client.post('/api/brightness', { level });
          return { action_id: action.action_id, status: 'executed' };
        }

        if (command === 'set_volume') {
          const level = Math.max(0, Math.min(100, Number(payload.level) || 0));
          await this._client.post('/api/volume', { level });
          return { action_id: action.action_id, status: 'executed' };
        }

        if (command === 'screen_on' || command === 'screen_off') {
          await this._client.post('/api/screen', { state: command === 'screen_on' ? 'on' : 'off' });
          return { action_id: action.action_id, status: 'executed' };
        }

        return { action_id: action.action_id, status: 'rejected', error: `Unknown command: ${command}` };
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
