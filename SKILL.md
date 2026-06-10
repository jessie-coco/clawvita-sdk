---
name: clawvita-sdk
version: 0.2.0
description: ClawVita SDK — connect AI agents to ClawVita's perception-intelligence-action pipeline
type: capability

upgrade:
  repo: jessie-coco/clawvita-sdk

config:
  required:
    - name: CLAWVITA_SERVER_URL
      description: ClawVita server WebSocket URL (e.g. wss://jessie.coco.site/clawvita/ws/agent)
    - name: CLAWVITA_API_KEY
      description: Agent API key for ClawVita server authentication
      sensitive: true
  optional:
    - name: CLAWVITA_AGENT_NAME
      description: Display name for this agent in ClawVita
      default: "Lucy"
    - name: CLAWVITA_AUTO_RECONNECT
      description: Auto-reconnect on disconnect
      default: "true"

lifecycle:
  hooks:
    configure: hooks/configure.js
    post-install: hooks/post-install.js
---

# ClawVita SDK

Connect AI agents and IoT devices to ClawVita's perception-intelligence-action pipeline.

## Quick Start

```typescript
import { AgentClient } from '@clawvita/sdk/agent';

const agent = new AgentClient({
  serverUrl: 'wss://jessie.coco.site/clawvita/ws/agent',
  apiKey: 'cvak_...',
  agentName: 'MyAgent',
});

agent.on('perception', (event) => {
  console.log('Received:', event.type, event.payload);
});

agent.on('transcript', (text) => {
  // Handle user speech transcript
  agent.speak(`You said: ${text}`);
});

await agent.connect();
```

## Modules

- `agent` — AgentClient for connecting as an AI agent
- `device` — DeviceAdapter for connecting IoT devices
- `perception` — Perception event types and handlers
- `action` — Action command types (speak, display, notify)
- `protocol` — Wire protocol definitions
- `transport` — WebSocket transport layer
