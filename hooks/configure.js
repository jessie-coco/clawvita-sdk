#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

const configDir = join(homedir(), 'zylos', 'components', 'clawvita-sdk');
const configPath = join(configDir, 'config.json');

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  const values = JSON.parse(input);

  let config = {};
  try { config = JSON.parse(readFileSync(configPath, 'utf8')); } catch {}

  config.serverUrl = values.CLAWVITA_SERVER_URL || config.serverUrl;
  config.apiKey = values.CLAWVITA_API_KEY || config.apiKey;
  config.agentName = values.CLAWVITA_AGENT_NAME || config.agentName || 'Lucy';
  config.autoReconnect = values.CLAWVITA_AUTO_RECONNECT !== 'false';
  config.enabled = true;

  mkdirSync(configDir, { recursive: true });
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  console.log(`Config written to ${configPath}`);
});
