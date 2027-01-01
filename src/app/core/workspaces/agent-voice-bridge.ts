/**
 * Re-exports `@qits/angular`'s shared browser Voice Live bridge, terminal slash command helper,
 * and root singleton `QitsAgentVoiceService` (qits-6046, qits-6089, qits-6140).
 */
export {
  AgentVoiceBridge,
  CLAUDE_NO_OPEN_HINT,
  filterVoiceLiveAgents,
  isVoiceLiveHarness,
  MIC_CLASSIFICATION_DELAY_MS,
  NO_OPEN_HINT,
  NO_OPEN_HINT_DELAY_MS,
  QitsAgentVoiceService,
  sendAgentTerminalCommand,
  SUPERSEDED_ERROR,
  VOICE_LIVE_TRACER_NAME,
  voiceLiveCommands,
  type QitsListedVoiceAgent,
  type QitsVoiceAgent,
  type QitsVoiceSessionOrigin,
  type QitsVoiceStartOptions,
  type QitsVoiceStopOptions,
  type SendAgentTerminalCommandOptions,
  type VoiceBridgeStartOptions,
  type VoiceBridgeState,
  type VoiceBridgeStopOptions,
  type VoiceLiveCommands,
  type VoiceLiveHarness,
} from '@qits/angular';
