/**
 * #106 Example Adapter Certification Tests
 *
 * Verifies that all 3 example adapters meet Bronze certification requirements.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SmartSpeakerAdapter, type DLNAClient } from './smart-speaker-adapter.js';
import { RobotArmAdapter, type RobotArmClient } from './robot-arm-adapter.js';
import { SmartDisplayAdapter, type DisplayHttpClient } from './smart-display-adapter.js';
import type { PerceptionEvent, ActionCommand } from '../src/protocol/types.js';

// ── Mock Factories ────────────────────────────────────────────────────────

function createMockDLNA(): DLNAClient {
  return {
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    play: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    setVolume: vi.fn().mockResolvedValue(undefined),
    getTransportInfo: vi.fn().mockResolvedValue({ state: 'stopped', volume: 50 }),
    connected: true,
  };
}

function createMockRobotArm(): RobotArmClient {
  return {
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    moveJoints: vi.fn().mockResolvedValue(undefined),
    moveLinear: vi.fn().mockResolvedValue(undefined),
    emergencyStop: vi.fn().mockResolvedValue(undefined),
    home: vi.fn().mockResolvedValue(undefined),
    getJointPositions: vi.fn().mockResolvedValue({ 0: 0, 1: 45, 2: -30, 3: 0, 4: 90, 5: 0 }),
    getCartesianPosition: vi.fn().mockResolvedValue({ x: 100, y: 200, z: 300, rx: 0, ry: 0, rz: 0 }),
    getState: vi.fn().mockResolvedValue({ mode: 'idle' }),
    onStateChange: vi.fn(),
    connected: true,
  };
}

function createMockDisplayHttp(): DisplayHttpClient {
  return {
    get: vi.fn().mockResolvedValue({ status: 200, data: { screen_state: 'on', brightness: 80 } }),
    post: vi.fn().mockResolvedValue({ status: 200, data: {} }),
    connected: true,
  };
}

function makeAction(overrides: Partial<ActionCommand> = {}): ActionCommand {
  return {
    action_id: `act-${Date.now()}`,
    timestamp: Date.now(),
    type: 'device',
    priority: 'normal',
    payload: {},
    ...overrides,
  };
}

// ── E1: Smart Speaker — Bronze Certification ──────────────────────────────

describe('E1: SmartSpeakerAdapter', () => {
  let client: ReturnType<typeof createMockDLNA>;
  let adapter: SmartSpeakerAdapter;

  beforeEach(async () => {
    client = createMockDLNA();
    adapter = new SmartSpeakerAdapter(
      { deviceId: 'speaker-1', deviceName: 'Living Room Speaker', dlnaUrl: 'http://speaker.local' },
      client,
    );
  });

  // B1: 接口合规
  it('B1-1: should extend DeviceAdapter', () => {
    expect(adapter.deviceType).toBe('speaker');
  });

  it('B1-3: should have unique deviceId', () => {
    expect(adapter.deviceId).toBe('speaker-1');
  });

  it('B1-5: should declare accurate capabilities', () => {
    expect(adapter.perceptionCapabilities).toContain('device_state');
    expect(adapter.actionCapabilities).toContain('speak');
    expect(adapter.actionCapabilities).toContain('device');
  });

  // B2: 连接管理
  it('B2-1: connect should be idempotent', async () => {
    await adapter.connect();
    await adapter.connect();
    expect(client.connect).toHaveBeenCalledTimes(1);
  });

  it('B2-2: disconnect should be idempotent', async () => {
    await adapter.connect();
    await adapter.disconnect();
    await adapter.disconnect();
    expect(client.disconnect).toHaveBeenCalledTimes(1);
  });

  it('B2-3: connected should be false after disconnect', async () => {
    await adapter.connect();
    expect(adapter.connected).toBe(true);
    await adapter.disconnect();
    expect(adapter.connected).toBe(false);
  });

  // B3: 感知
  it('B3-1: should emit perception events via onPerception', async () => {
    const events: PerceptionEvent[] = [];
    adapter.onPerception((e) => events.push(e));
    await adapter.connect();
    await adapter.startPerception(['device_state']);

    // Wait for one poll cycle
    await new Promise((r) => setTimeout(r, 5100));
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].type).toBe('device_state');

    await adapter.stopPerception();
  }, 10000);

  // B4: 动作
  it('B4-1: executeAction should return ActionResult', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'speak',
      payload: { audio_url: 'http://example.com/audio.mp3' },
    }));
    expect(result.status).toBe('executed');
  });

  it('B4-2: should reject unsupported action type', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({ type: 'navigate', payload: {} }));
    expect(result.status).toBe('rejected');
  });

  it('B4-4: should return failed when not connected', async () => {
    const result = await adapter.executeAction(makeAction());
    expect(result.status).toBe('failed');
    expect(result.error).toBeDefined();
  });

  it('should play audio via speak action', async () => {
    await adapter.connect();
    await adapter.executeAction(makeAction({
      type: 'speak',
      payload: { audio_url: 'http://example.com/tts.mp3' },
    }));
    expect(client.play).toHaveBeenCalledWith('http://example.com/tts.mp3');
  });

  it('should control volume via device action', async () => {
    await adapter.connect();
    await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'set_volume', volume: 75 },
    }));
    expect(client.setVolume).toHaveBeenCalledWith(75);
  });
});

// ── E2: Robot Arm — Bronze Certification ──────────────────────────────────

describe('E2: RobotArmAdapter', () => {
  let client: ReturnType<typeof createMockRobotArm>;
  let adapter: RobotArmAdapter;

  beforeEach(() => {
    client = createMockRobotArm();
    adapter = new RobotArmAdapter(
      { deviceId: 'arm-1', deviceName: 'Lab Robot', controllerAddress: '192.168.1.100:502' },
      client,
    );
  });

  // B1
  it('B1-1: should have correct type', () => {
    expect(adapter.deviceType).toBe('robot');
  });

  it('B1-5: should declare actuator capabilities', () => {
    expect(adapter.perceptionCapabilities).toContain('activity');
    expect(adapter.actionCapabilities).toContain('actuator');
  });

  // B2
  it('B2-1/B2-2: connect and disconnect are idempotent', async () => {
    await adapter.connect();
    await adapter.connect();
    expect(client.connect).toHaveBeenCalledTimes(1);
    await adapter.disconnect();
    await adapter.disconnect();
    expect(client.disconnect).toHaveBeenCalledTimes(1);
  });

  // B4
  it('B4-1: should execute move_joints command', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'move_joints', positions: { 0: 10, 1: 20 }, speed_percent: 30 },
    }));
    expect(result.status).toBe('executed');
    expect(client.moveJoints).toHaveBeenCalled();
  });

  it('B4-1: should execute move_linear command', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'move_linear', position: { x: 100, y: 200, z: 300 }, speed_mm_per_sec: 50 },
    }));
    expect(result.status).toBe('executed');
  });

  it('B4-1: should execute emergency_stop', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'emergency_stop' },
    }));
    expect(result.status).toBe('executed');
    expect(client.emergencyStop).toHaveBeenCalled();
  });

  it('B4-1: should execute home command', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'home' },
    }));
    expect(result.status).toBe('executed');
    expect(client.home).toHaveBeenCalled();
  });

  it('B4-2: should reject unknown actuator command', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'dance' },
    }));
    expect(result.status).toBe('rejected');
  });

  it('B4-4: should fail when not connected', async () => {
    const result = await adapter.executeAction(makeAction({ type: 'actuator', payload: { command: 'home' } }));
    expect(result.status).toBe('failed');
  });

  it('should cap speed to maxSpeed', async () => {
    await adapter.connect();
    await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'move_linear', position: { x: 0, y: 0, z: 0 }, speed_mm_per_sec: 9999 },
    }));
    const [, speed] = client.moveLinear.mock.calls[0];
    expect(speed).toBeLessThanOrEqual(500);
  });

  it('P1-1: should reject invalid joint index', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'move_joints', positions: { 99: 10 } },
    }));
    expect(result.status).toBe('rejected');
    expect(result.error).toContain('Invalid joint index');
  });

  it('P1-1: should reject out-of-range angle', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'actuator',
      payload: { command: 'move_joints', positions: { 0: 9999 } },
    }));
    expect(result.status).toBe('rejected');
    expect(result.error).toContain('exceeds limit');
  });
});

// ── E3: Smart Display — Bronze Certification ──────────────────────────────

describe('E3: SmartDisplayAdapter', () => {
  let client: ReturnType<typeof createMockDisplayHttp>;
  let adapter: SmartDisplayAdapter;

  beforeEach(() => {
    client = createMockDisplayHttp();
    adapter = new SmartDisplayAdapter(
      { deviceId: 'display-1', deviceName: 'Kitchen Display', apiUrl: 'http://display.local', hasCamera: true },
      client,
    );
  });

  // B1
  it('B1-1: should have correct type', () => {
    expect(adapter.deviceType).toBe('display');
  });

  it('B1-5: should include scene when hasCamera', () => {
    expect(adapter.perceptionCapabilities).toContain('scene');
    expect(adapter.actionCapabilities).toContain('display');
    expect(adapter.actionCapabilities).toContain('speak');
  });

  it('B1-5: should not include scene when no camera', () => {
    const noCamAdapter = new SmartDisplayAdapter(
      { deviceId: 'display-2', apiUrl: 'http://d2.local', hasCamera: false },
      client,
    );
    expect(noCamAdapter.perceptionCapabilities).not.toContain('scene');
  });

  // B2
  it('B2-1: connect idempotent', async () => {
    await adapter.connect();
    await adapter.connect();
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  it('B2-4: should throw when startPerception while disconnected', async () => {
    await expect(adapter.startPerception(['device_state'])).rejects.toThrow('not connected');
  });

  // B4: Actions
  it('B4-1: should display content', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'display',
      payload: { content_type: 'text', title: 'Hello', body: 'World' },
    }));
    expect(result.status).toBe('executed');
    expect(client.post).toHaveBeenCalledWith('/api/display', expect.objectContaining({ type: 'text', title: 'Hello' }));
  });

  it('B4-1: should speak via TTS', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'speak',
      payload: { text: '你好' },
    }));
    expect(result.status).toBe('executed');
    expect(client.post).toHaveBeenCalledWith('/api/tts', { text: '你好', language: 'zh-CN' });
  });

  it('B4-1: should control brightness', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'set_brightness', level: 60 },
    }));
    expect(result.status).toBe('executed');
  });

  it('B4-2: should reject unsupported action', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({ type: 'navigate', payload: {} }));
    expect(result.status).toBe('rejected');
  });

  it('B4-4: should fail when not connected', async () => {
    const result = await adapter.executeAction(makeAction({ type: 'display', payload: {} }));
    expect(result.status).toBe('failed');
  });

  it('should reject speak without text', async () => {
    await adapter.connect();
    const result = await adapter.executeAction(makeAction({
      type: 'speak',
      payload: {},
    }));
    expect(result.status).toBe('rejected');
  });

  it('P1-3: should clamp brightness and volume to 0-100', async () => {
    await adapter.connect();
    await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'set_brightness', level: 9999 },
    }));
    expect(client.post).toHaveBeenCalledWith('/api/brightness', { level: 100 });

    await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'set_volume', level: -50 },
    }));
    expect(client.post).toHaveBeenCalledWith('/api/volume', { level: 0 });
  });

  it('should control screen on/off', async () => {
    await adapter.connect();
    const onResult = await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'screen_on' },
    }));
    expect(onResult.status).toBe('executed');
    expect(client.post).toHaveBeenCalledWith('/api/screen', { state: 'on' });

    const offResult = await adapter.executeAction(makeAction({
      type: 'device',
      payload: { command: 'screen_off' },
    }));
    expect(offResult.status).toBe('executed');
  });
});
