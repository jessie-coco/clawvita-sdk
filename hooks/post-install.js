#!/usr/bin/env node
import { execSync } from 'child_process';
import { dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sdkRoot = dirname(__dirname);

console.log('Installing clawvita-sdk dependencies...');
execSync('npm install --production', { cwd: sdkRoot, stdio: 'inherit' });
console.log('clawvita-sdk installed successfully.');
