/**
 * Action command factory methods for SDK consumers.
 */

import type {
  ActionCommand,
  ActionType,
  ActionPriority,
  SpeakPayload,
  DisplayPayload,
  NotifyPayload,
} from '../protocol/types.js';
import { isRegisteredActionType } from '../protocol/types.js';

let counter = 0;

function generateActionId(): string {
  return `act-${Date.now()}-${++counter}`;
}

export function createActionCommand(
  type: ActionType,
  payload: Record<string, unknown>,
  priority: ActionPriority = 'normal',
  targetDevice?: string,
): ActionCommand {
  if (!isRegisteredActionType(type)) {
    throw new Error(`Unregistered action type: "${type}"`);
  }

  return {
    action_id: generateActionId(),
    timestamp: Date.now(),
    type,
    target_device: targetDevice,
    priority,
    payload,
  };
}

export function createSpeakAction(
  payload: SpeakPayload,
  priority: ActionPriority = 'normal',
  targetDevice?: string,
): ActionCommand {
  return createActionCommand('speak', payload as unknown as Record<string, unknown>, priority, targetDevice);
}

export function createDisplayAction(
  payload: DisplayPayload,
  priority: ActionPriority = 'normal',
  targetDevice?: string,
): ActionCommand {
  return createActionCommand('display', payload as unknown as Record<string, unknown>, priority, targetDevice);
}

export function createNotifyAction(
  payload: NotifyPayload,
  priority: ActionPriority = 'normal',
  targetDevice?: string,
): ActionCommand {
  return createActionCommand('notify', payload as unknown as Record<string, unknown>, priority, targetDevice);
}

export function createDeviceAction(
  payload: Record<string, unknown>,
  priority: ActionPriority = 'normal',
  targetDevice?: string,
): ActionCommand {
  return createActionCommand('device', payload, priority, targetDevice);
}
