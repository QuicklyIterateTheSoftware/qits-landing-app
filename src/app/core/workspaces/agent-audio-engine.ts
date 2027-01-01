/**
 * Re-exports `@qits/angular`'s shared Web Audio microphone capture and speaker playback engine
 * (qits-6046, qits-6140). `AGENT_AUDIO_ENGINE_FACTORY` is the same token as
 * `QITS_AGENT_AUDIO_ENGINE_FACTORY`.
 */
export {
  AGENT_AUDIO_ENGINE_FACTORY,
  AgentAudioError,
  BrowserAgentAudioEngine,
  classifyMediaError,
  FALLBACK_AUDIO_CONSTRAINTS,
  PREFERRED_AUDIO_CONSTRAINTS,
  QITS_AGENT_AUDIO_ENGINE_FACTORY,
  type AgentAudioEngine,
  type AgentAudioEngineFactory,
  type AgentAudioErrorDetails,
  type AgentAudioErrorKind,
  type ClassifyMediaErrorOptions,
} from '@qits/angular';
