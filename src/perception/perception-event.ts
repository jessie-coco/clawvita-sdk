/**
 * #35 PerceptionEvent 基类
 *
 * Factory and base utilities for creating typed PerceptionEvents.
 * Provides sub-type factories (transcript, scene, location, activity),
 * auto-generated unique event_id, and validation.
 */

import type {
  PerceptionEvent,
  PerceptionEventType,
  TranscriptPayload,
  ScenePayload,
  LocationPayload,
  ActivityPayload,
} from '../protocol/types.js';
import { isRegisteredEventType } from '../protocol/types.js';

let counter = 0;

/** Generate a unique event ID: evt-<timestamp>-<counter> */
function generateEventId(): string {
  return `evt-${Date.now()}-${++counter}`;
}

/** Validate and create a PerceptionEvent. */
export function createPerceptionEvent(
  deviceId: string,
  type: PerceptionEventType,
  payload: Record<string, unknown>,
  confidence: number,
): PerceptionEvent {
  if (!isRegisteredEventType(type)) {
    throw new Error(`Unregistered perception event type: "${type}"`);
  }
  if (confidence < 0 || confidence > 1) {
    throw new Error(`Confidence must be in [0, 1], got ${confidence}`);
  }

  return {
    event_id: generateEventId(),
    device_id: deviceId,
    timestamp: Date.now(),
    type,
    confidence,
    payload,
  };
}

// ── Typed factory methods ─────────────────────────────────────────────────

export function createTranscriptEvent(
  deviceId: string,
  payload: TranscriptPayload,
  confidence = 1.0,
): PerceptionEvent {
  return createPerceptionEvent(deviceId, 'transcript', payload as unknown as Record<string, unknown>, confidence);
}

export function createSceneEvent(
  deviceId: string,
  payload: ScenePayload,
  confidence = 1.0,
): PerceptionEvent {
  return createPerceptionEvent(deviceId, 'scene', payload as unknown as Record<string, unknown>, confidence);
}

export function createLocationEvent(
  deviceId: string,
  payload: LocationPayload,
  confidence = 1.0,
): PerceptionEvent {
  return createPerceptionEvent(deviceId, 'location', payload as unknown as Record<string, unknown>, confidence);
}

export function createActivityEvent(
  deviceId: string,
  payload: ActivityPayload,
  confidence = 1.0,
): PerceptionEvent {
  return createPerceptionEvent(deviceId, 'activity', payload as unknown as Record<string, unknown>, confidence);
}
