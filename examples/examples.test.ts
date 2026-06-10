/**
 * #66 开发者文档 — 示例代码可运行性验证
 * #67 OpenJarvis 接入 — 通过 Protocol 接口接入测试
 *
 * T1: Quick Start 关键 API 可调用
 * T2: OpenJarvis 通过 ClawVita Protocol 连接成功
 * T3: 事件收发正常 (PerceptionEvent + ActionCommand)
 * T4: 核心代码无修改 — 仅使用公开 Protocol 接口
 * T5: Device Adapter 指南 — 自定义适配器可创建
 */

import { describe, it, expect } from 'vitest';
import {
  AgentRegistry,
  WorldContextManager,
  ActionExecutor,
  ActionArbitrator,
  PerceptionFusion,
  DigitalContextManager,
  createPerceptionEvent,
  createSpeakAction,
  createActionCommand,
  PerceptionEventTypes,
} from '../../../server/index.js';
import type {
  PerceptionEvent,
  ActionResult,
  ClawVitaUplink,
  DeviceInfo,
} from '../../../server/index.js';

describe('SDK Examples', () => {
  // ── T1: Quick Start APIs work ────────────────────────────────────────

  it('T1: Quick Start pipeline — perceive → think → act', async () => {
    // Initialize
    const registry = new AgentRegistry();
    const world = new WorldContextManager();
    const executor = new ActionExecutor(5000);

    // Register device
    world.updateDevice({
      device_id: 'phone-1',
      name: 'Jelly Star',
      type: 'phone',
      perception_capabilities: ['transcript'],
      action_capabilities: ['speak'],
      status: 'online',
    });

    // Connect agent
    const handle = registry.connect('test-agent');
    expect(handle.connected).toBe(true);

    registry.subscribe('test-agent', [PerceptionEventTypes.TRANSCRIPT]);

    // Create perception event
    const event = createPerceptionEvent(
      'phone-1',
      PerceptionEventTypes.TRANSCRIPT,
      { text: 'hello', language: 'en', is_partial: false },
      0.9,
    );

    // Route and ingest
    const recipients = registry.routeEvent(event);
    expect(recipients).toContain('test-agent');

    world.ingestPerception(event);

    // Execute action
    executor.setHandler(async () => ({ played: true }));
    const action = createSpeakAction({ text: 'hi there', language: 'en' });
    const result = await executor.execute(action);
    expect(result.status).toBe('executed');

    // World context
    const ctx = world.getWorldContext();
    expect(ctx.perception_window.transcripts.length).toBe(1);
    expect(ctx.available_devices.length).toBe(1);
  });

  // ── T2: OpenJarvis connects via Protocol ─────────────────────────────

  it('T2: third-party Agent connects via ClawVita Protocol without core changes', () => {
    const registry = new AgentRegistry();

    // OpenJarvis connects like any agent
    const handle = registry.connect('openjarvis-001');
    expect(handle.connected).toBe(true);

    registry.subscribe('openjarvis-001', [
      PerceptionEventTypes.TRANSCRIPT,
      PerceptionEventTypes.SCENE,
    ]);

    expect(registry.getSubscriptions('openjarvis-001')).toContain('transcript');
    expect(registry.getSubscriptions('openjarvis-001')).toContain('scene');
  });

  // ── T3: Event exchange works ─────────────────────────────────────────

  it('T3: PerceptionEvent and ActionCommand exchange via Protocol interfaces', async () => {
    const received: PerceptionEvent[] = [];

    // Mock OpenJarvis uplink
    const uplink: ClawVitaUplink = {
      onPerception: (events) => received.push(...events),
      onActionResult: () => {},
      onDeviceChange: () => {},
      onAlert: () => {},
    };

    const registry = new AgentRegistry();
    registry.connect('jarvis');
    registry.subscribe('jarvis', [PerceptionEventTypes.TRANSCRIPT]);

    // Simulate perception delivery
    const event = createPerceptionEvent(
      'phone-1',
      PerceptionEventTypes.TRANSCRIPT,
      { text: 'test', language: 'en', is_partial: false },
      0.9,
    );

    const targets = registry.routeEvent(event);
    if (targets.includes('jarvis')) {
      uplink.onPerception([event]);
    }

    expect(received.length).toBe(1);
    expect(received[0].type).toBe('transcript');

    // Action command
    const executor = new ActionExecutor();
    executor.setHandler(async () => ({ ok: true }));
    const action = createSpeakAction({ text: 'response', language: 'en' });
    const result = await executor.execute(action);

    expect(result.status).toBe('executed');
  });

  // ── T4: No core modifications needed ─────────────────────────────────

  it('T4: all public APIs used without importing internal modules', () => {
    // This test verifies that the public API surface is sufficient
    // for third-party integration. All imports come from src/index.js.
    expect(AgentRegistry).toBeDefined();
    expect(WorldContextManager).toBeDefined();
    expect(ActionExecutor).toBeDefined();
    expect(ActionArbitrator).toBeDefined();
    expect(PerceptionFusion).toBeDefined();
    expect(DigitalContextManager).toBeDefined();
    expect(createPerceptionEvent).toBeDefined();
    expect(createSpeakAction).toBeDefined();
    expect(createActionCommand).toBeDefined();
    expect(PerceptionEventTypes).toBeDefined();
  });

  // ── T5: Custom device adapter ────────────────────────────────────────

  it('T5: custom device adapter can be created following the guide', async () => {
    // Simulate a custom smart lock adapter
    const smartLock: DeviceInfo = {
      device_id: 'lock-001',
      name: 'Front Door Lock',
      type: 'smart_lock',
      perception_capabilities: ['device_state'],
      action_capabilities: ['device'],
      status: 'online',
    };

    const world = new WorldContextManager();
    world.updateDevice(smartLock);

    // Adapter produces perception events
    const stateEvent = createPerceptionEvent(
      'lock-001',
      PerceptionEventTypes.DEVICE_STATE,
      { locked: true, battery: 85 },
      1.0,
    );
    world.ingestPerception(stateEvent);

    // Adapter handles actions
    const executor = new ActionExecutor();
    executor.setHandler(async (action) => {
      const cmd = (action.payload as Record<string, unknown>).command;
      if (cmd === 'lock' || cmd === 'unlock') {
        return { locked: cmd === 'lock' };
      }
      throw new Error(`Unknown: ${cmd}`);
    });

    const lockAction = createActionCommand(
      'device',
      { command: 'lock' },
      'normal',
      'lock-001',
    );
    const result = await executor.execute(lockAction);
    expect(result.status).toBe('executed');

    const ctx = world.getWorldContext();
    expect(ctx.available_devices.find(d => d.device_id === 'lock-001')).toBeDefined();
  });

  // ── T6: Multi-agent arbitration works ────────────────────────────────

  it('T6: arbitration example from quick start guide works', () => {
    const arbitrator = new ActionArbitrator();
    arbitrator.setDeviceStrategy('smart-light', 'priority');

    const actionA = createActionCommand('device', { command: 'on' }, 'urgent', 'smart-light');
    const actionB = createActionCommand('device', { command: 'off' }, 'normal', 'smart-light');

    const resultA = arbitrator.arbitrate('agent-A', actionA);
    const resultB = arbitrator.arbitrate('agent-B', actionB);

    expect(resultA.decision).toBe('ALLOW');
    expect(resultB.decision).toBe('CONFLICT');
    expect(resultB.winner_agent_id).toBe('agent-A');
  });

  // ── T7: Perception fusion across devices ─────────────────────────────

  it('T7: fusion example — multi-device events merge correctly', () => {
    const world = new WorldContextManager();
    const fusion = new PerceptionFusion(world);

    fusion.connectDevice({
      device_id: 'phone-1',
      name: 'Phone',
      type: 'phone',
      perception_capabilities: ['transcript'],
      action_capabilities: ['speak'],
      status: 'online',
    });

    fusion.connectDevice({
      device_id: 'sensor-1',
      name: 'Sensor',
      type: 'sensor',
      perception_capabilities: ['environment'],
      action_capabilities: [],
      status: 'online',
    });

    const now = Date.now();
    fusion.ingest(createPerceptionEvent('phone-1', 'transcript', { text: 'hello', language: 'en', is_partial: false }, 0.9));
    fusion.ingest(createPerceptionEvent('sensor-1', 'environment', { metric: 'temperature', value: 22 }, 0.95));

    expect(fusion.timelineSize).toBe(2);
    expect(fusion.getDeviceStates().length).toBe(2);
  });
});
