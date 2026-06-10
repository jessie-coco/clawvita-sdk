/**
 * ClawVita Hello World — 完整示例
 *
 * 演示：Agent 连接 → 感知事件 → 世界上下文 → 动作执行 → 仲裁
 *
 * 运行: npx tsx examples/hello-world.ts
 */

import {
  AgentRegistry,
  WorldContextManager,
  ActionExecutor,
  ActionArbitrator,
  PerceptionFusion,
  createPerceptionEvent,
  createSpeakAction,
  createActionCommand,
  PerceptionEventTypes,
} from '../src/index.js';
import type { DeviceInfo } from '../src/index.js';

async function main() {
  console.log('=== ClawVita Hello World ===\n');

  // ── 1. 初始化核心组件 ────────────────────────────────────────────────
  const registry = new AgentRegistry();
  const world = new WorldContextManager();
  const fusion = new PerceptionFusion(world);
  const executor = new ActionExecutor(5000);
  const arbitrator = new ActionArbitrator();

  // ── 2. 注册设备 ─────────────────────────────────────────────────────
  const phone: DeviceInfo = {
    device_id: 'jelly-star-001',
    name: 'Jelly Star',
    type: 'phone',
    perception_capabilities: ['transcript', 'scene', 'location'],
    action_capabilities: ['speak', 'display'],
    status: 'online',
  };

  const iotSensor: DeviceInfo = {
    device_id: 'temp-sensor-001',
    name: '客厅温度计',
    type: 'sensor',
    perception_capabilities: ['environment'],
    action_capabilities: [],
    status: 'online',
  };

  fusion.connectDevice(phone);
  fusion.connectDevice(iotSensor);
  console.log('✓ 设备已注册:', fusion.getDeviceStates().map(d => d.device.name));

  // ── 3. 连接 Agent ──────────────────────────────────────────────────
  const handle = registry.connect('assistant-agent');
  registry.subscribe('assistant-agent', [
    PerceptionEventTypes.TRANSCRIPT,
    PerceptionEventTypes.ENVIRONMENT,
  ]);
  console.log('✓ Agent 已连接:', handle.agent_id);

  // ── 4. 模拟感知事件 ─────────────────────────────────────────────────
  const speechEvent = createPerceptionEvent(
    'jelly-star-001',
    PerceptionEventTypes.TRANSCRIPT,
    { text: '现在几度？', language: 'zh', is_partial: false },
    0.95,
  );

  const tempEvent = createPerceptionEvent(
    'temp-sensor-001',
    PerceptionEventTypes.ENVIRONMENT,
    { metric: 'temperature', value: 24.5, unit: '°C' },
    0.99,
  );

  fusion.ingest(speechEvent, phone);
  fusion.ingest(tempEvent, iotSensor);
  console.log('✓ 感知事件已注入:', fusion.timelineSize, '条');

  // ── 5. 查询世界上下文 ───────────────────────────────────────────────
  const ctx = fusion.getWorldContext();
  console.log('✓ 世界上下文:', {
    devices: ctx.available_devices.length,
    transcripts: ctx.perception_window.transcripts.length,
    deviceStates: ctx.perception_window.device_states.length,
  });

  // ── 6. Agent 决策并执行动作 ──────────────────────────────────────────
  executor.setHandler(async (action) => {
    console.log(`  → 执行: ${action.type}`, JSON.stringify(action.payload));
    return { success: true };
  });

  const speakAction = createSpeakAction(
    { text: '现在客厅温度是 24.5 度', language: 'zh', emotion: 'neutral' },
    'normal',
    'jelly-star-001',
  );

  const result = await executor.execute(speakAction);
  console.log('✓ 动作结果:', result.status);

  // ── 7. 多 Agent 仲裁演示 ────────────────────────────────────────────
  arbitrator.setDeviceStrategy('smart-light', 'priority');

  const agentA = createActionCommand('device', { command: 'on', brightness: 100 }, 'urgent', 'smart-light');
  const agentB = createActionCommand('device', { command: 'off' }, 'normal', 'smart-light');

  const arbA = arbitrator.arbitrate('agent-A', agentA);
  const arbB = arbitrator.arbitrate('agent-B', agentB);

  console.log('✓ 仲裁结果:');
  console.log(`  Agent A (urgent): ${arbA.decision}`);
  console.log(`  Agent B (normal): ${arbB.decision} → winner: ${arbB.winner_agent_id}`);

  console.log('\n=== Done ===');
}

main().catch(console.error);
