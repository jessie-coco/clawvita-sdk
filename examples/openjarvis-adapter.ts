/**
 * OpenJarvis Agent Runtime 接入示例
 *
 * 演示如何将第三方 Agent Runtime (OpenJarvis) 通过 ClawVita Protocol 接入。
 * 不需要修改 ClawVita 核心代码 — 仅使用公开的 Protocol 接口。
 *
 * 运行: npx tsx examples/openjarvis-adapter.ts
 */

import {
  AgentRegistry,
  WorldContextManager,
  ActionExecutor,
  createPerceptionEvent,
  createSpeakAction,
  PerceptionEventTypes,
} from '../src/index.js';
import type {
  PerceptionEvent,
  ActionCommand,
  ActionResult,
  ClawVitaUplink,
  ClawVitaDownlink,
  DeviceInfo,
} from '../src/index.js';

// ── 模拟 OpenJarvis Agent Runtime ──────────────────────────────────────────

class OpenJarvisRuntime implements ClawVitaUplink {
  private name: string;
  private actionLog: string[] = [];

  constructor(name = 'openjarvis-001') {
    this.name = name;
  }

  // ClawVitaUplink — 接收来自 ClawVita 的回调
  onPerception(events: PerceptionEvent[]): void {
    for (const event of events) {
      console.log(`  [${this.name}] 收到感知: ${event.type} — `, event.payload);

      // OpenJarvis 内部处理逻辑
      if (event.type === 'transcript') {
        const text = (event.payload as Record<string, unknown>).text as string;
        console.log(`  [${this.name}] 语义理解: "${text}"`);
      }
    }
  }

  onActionResult(result: ActionResult): void {
    console.log(`  [${this.name}] 动作结果: ${result.action_id} → ${result.status}`);
    this.actionLog.push(`${result.action_id}:${result.status}`);
  }

  onDeviceChange(event: PerceptionEvent): void {
    console.log(`  [${this.name}] 设备变化: ${event.device_id} — ${event.type}`);
  }

  onAlert(alert: PerceptionEvent): void {
    console.log(`  [${this.name}] 告警: ${alert.type} — `, alert.payload);
  }

  getActionLog(): string[] {
    return [...this.actionLog];
  }
}

// ── ClawVita Server (Protocol 桥接层) ──────────────────────────────────────

class ClawVitaServer implements ClawVitaDownlink {
  private registry: AgentRegistry;
  private world: WorldContextManager;
  private executor: ActionExecutor;
  private uplinks = new Map<string, ClawVitaUplink>();

  constructor() {
    this.registry = new AgentRegistry();
    this.world = new WorldContextManager();
    this.executor = new ActionExecutor(5000);
    this.executor.setHandler(async (action) => {
      console.log(`  [server] 执行动作: ${action.type}`);
      return { success: true };
    });
  }

  // 注册设备
  registerDevice(device: DeviceInfo): void {
    this.world.updateDevice(device);
  }

  // Agent 连接
  connectAgent(agentId: string, uplink: ClawVitaUplink): void {
    this.registry.connect(agentId);
    this.uplinks.set(agentId, uplink);
  }

  // 注入感知事件并分发
  injectPerception(event: PerceptionEvent): void {
    this.world.ingestPerception(event);
    const recipients = this.registry.routeEvent(event);

    for (const agentId of recipients) {
      const uplink = this.uplinks.get(agentId);
      if (uplink) {
        uplink.onPerception([event]);
      }
    }
  }

  // ClawVitaDownlink 实现
  async executeAction(action: ActionCommand): Promise<ActionResult> {
    const result = await this.executor.execute(action);

    // 通知所有连接的 Agent
    for (const [, uplink] of this.uplinks) {
      uplink.onActionResult(result);
    }

    return result;
  }

  async getWorldContext() {
    return this.world.getWorldContext();
  }

  subscribe(agentId: string, eventTypes: PerceptionEvent['type'][]): void {
    this.registry.subscribe(agentId, eventTypes);
  }

  unsubscribe(agentId: string): void {
    this.registry.disconnect(agentId);
    this.uplinks.delete(agentId);
  }

  async listDevices() {
    const ctx = await this.getWorldContext();
    return ctx.available_devices;
  }
}

// ── Demo ──────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== OpenJarvis × ClawVita 接入示例 ===\n');

  // 1. 启动 ClawVita Server
  const server = new ClawVitaServer();
  server.registerDevice({
    device_id: 'jelly-001',
    name: 'Jelly Star',
    type: 'phone',
    perception_capabilities: ['transcript', 'scene'],
    action_capabilities: ['speak', 'display'],
    status: 'online',
  });

  // 2. OpenJarvis 连接
  const jarvis = new OpenJarvisRuntime('openjarvis-001');
  server.connectAgent('openjarvis-001', jarvis);
  server.subscribe('openjarvis-001', [
    PerceptionEventTypes.TRANSCRIPT,
    PerceptionEventTypes.SCENE,
  ]);
  console.log('✓ OpenJarvis 已通过 ClawVita Protocol 连接\n');

  // 3. 模拟感知事件 → OpenJarvis 接收
  console.log('--- 感知事件分发 ---');
  const speechEvent = createPerceptionEvent(
    'jelly-001',
    PerceptionEventTypes.TRANSCRIPT,
    { text: '明天天气怎么样？', language: 'zh', is_partial: false },
    0.92,
  );
  server.injectPerception(speechEvent);

  // 4. OpenJarvis 发出动作指令
  console.log('\n--- 动作执行 ---');
  const action = createSpeakAction(
    { text: '明天北京多云，最高 25 度', language: 'zh' },
    'normal',
    'jelly-001',
  );
  const result = await server.executeAction(action);
  console.log(`✓ 动作完成: ${result.status}`);

  // 5. 验证
  console.log('\n--- 验证 ---');
  const ctx = await server.getWorldContext();
  console.log(`✓ WorldContext: ${ctx.available_devices.length} 设备, ${ctx.perception_window.transcripts.length} 条语音`);
  console.log(`✓ OpenJarvis 动作日志: ${jarvis.getActionLog()}`);
  console.log(`✓ 核心代码零修改 — 全部通过 Protocol 接口接入`);

  console.log('\n=== Done ===');
}

main().catch(console.error);
