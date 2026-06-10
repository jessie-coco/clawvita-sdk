# Changelog

## 0.2.0 (2026-04-06)

### Added
- **Subpath exports**: `@clawvita/sdk/agent`, `@clawvita/sdk/device`, `@clawvita/sdk/protocol` for tree-shaking
- **`AgentClient.once()`**: One-time event listener that auto-removes after first call
- **`AgentClient.waitForState()`**: Promise-based helper to wait for a connection state with timeout
- Repository, homepage, and bugs fields in package.json

### Changed
- Package description updated to cover both Agent and Device use cases
- Version bumped from 0.1.0 to 0.2.0

## 0.1.0 (2026-04-04)

### Added
- `AgentClient` — WebSocket client for AI agents (auth, heartbeat, reconnect, subscribe/unsubscribe)
- `DeviceAdapter` — Abstract base class for device integrations
- `WebSocketTransportBase` — Platform-agnostic transport layer
- Protocol types v1.0.0 (perception events, action commands, world context)
- Perception event factory (`createPerceptionEvent`)
- Action command factories (`createSpeakAction`, `createDisplayAction`, `createNotifyAction`, `createDeviceAction`)
- 104 tests
