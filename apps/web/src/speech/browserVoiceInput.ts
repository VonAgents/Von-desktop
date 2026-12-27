import { cloudSpeechLanguages, effectiveSpeechLanguage } from "@von/shared/speech";
import {
  requireCloudSpeechKey,
  transcribeCloudPcm,
  getEnvironmentSpeechStatus,
  getEnvironmentSpeechStreamUrl,
  openSpeechStream,
  throwIfVoiceTranscriptionAborted,
  transcribeEnvironmentPcm,
  type VoiceInputErrorCode,
  VoiceTranscriptionError,
  type VoiceTranscriptionOptions,
} from "@von/client-runtime/voice-input";
import type { PreparedConnection } from "@von/client-runtime/connection";
import type {
  SpeechTranscriptionOptions,
  SpeechStreamText,
  EnvironmentSpeechStatus,
} from "@von/contracts";
import type { CloudSpeechModelId, CloudSpeechProvider } from "@von/contracts";
import * as Schema from "effect/Schema";

import { readAppleSpeechLocales, resolveAppleSpeechLocale } from "./appleSpeech";
import { createBrowserPcmCapture } from "./browserPcmCapture";
import { runEnvironmentSpeech } from "./runEnvironmentSpeech";
import { msg } from "gt-react";
import { m } from "../i18n/messages";

const isVoiceTranscriptionError = Schema.is(VoiceTranscriptionError);

export function createBrowserVoiceInputPlatform(input: {
  readonly prepared: PreparedConnection;
  readonly cloudProvider?: CloudSpeechProvider | undefined;
  /** The exact OpenRouter model the grant names; required with that provider. */
  readonly cloudModel?: CloudSpeechModelId | undefined;
  readonly hasAudioConsent: () => boolean;
  readonly getTranscriptionOptions: () => SpeechTranscriptionOptions;
  readonly getStatusListener?: () => ((status: EnvironmentSpeechStatus) => void) | undefined;
  readonly getStreamingEnabled: () => boolean;
  readonly getMicrophoneId: () => string | Promise<string>;
  readonly onLevel: (level: number) => void;
  readonly onDurationLimit: () => void;
  readonly onText: (text: SpeechStreamText) => void;
  readonly onError: (message: string, code?: VoiceInputErrorCode) => void;
}) {
  return createBrowserPcmCapture(input, async (options, canStream) => {
    const onStatus = input.getStatusListener?.();
    const recordingOptions = input.getTranscriptionOptions();
    const streamingEnabled = input.getStreamingEnabled();
    const transcribeRecording = async (
      uri: string,
      { signal: transcriptionSignal }: VoiceTranscriptionOptions,
    ) => {
      try {
        const response = await fetch(uri, { signal: transcriptionSignal });
        const pcm = new Uint8Array(await response.arrayBuffer());
        const result = await runEnvironmentSpeech(
          input.cloudProvider
            ? transcribeCloudPcm(
                input.prepared,
                input.cloudProvider,
                pcm,
                recordingOptions,
                input.hasAudioConsent,
                input.cloudModel,
              )
            : transcribeEnvironmentPcm(
                input.prepared,
                pcm,
                recordingOptions,
                input.hasAudioConsent,
              ),
          { signal: transcriptionSignal },
        );
        throwIfVoiceTranscriptionAborted(transcriptionSignal);
        return result.text;
      } catch (cause) {
        throwIfVoiceTranscriptionAborted(transcriptionSignal);
        if (isVoiceTranscriptionError(cause)) throw cause;
        throw new VoiceTranscriptionError({
          code: "transcription-failed",
          message: m(msg("Voice transcription failed. Try again.")),
          cause,
        });
      }
    };
    if (input.cloudProvider) {
      if (input.cloudProvider === "openrouter" && !input.cloudModel)
        throw new VoiceTranscriptionError({
          code: "unavailable",
          message: m(msg("Voice transcription model is unavailable.")),
        });
      await runEnvironmentSpeech(
        requireCloudSpeechKey(input.prepared, input.cloudProvider),
        options,
      );
      throwIfVoiceTranscriptionAborted(options.signal);
      return {
        locale: effectiveSpeechLanguage(cloudSpeechLanguages, recordingOptions.speechLanguage),
        transcribe: transcribeRecording,
      };
    }
    const status = await runEnvironmentSpeech(getEnvironmentSpeechStatus(input.prepared), options);
    throwIfVoiceTranscriptionAborted(options.signal);
    onStatus?.(status);
    throwIfVoiceTranscriptionAborted(options.signal);
    if (!status.supported)
      throw new VoiceTranscriptionError({ code: "unavailable", message: status.reason });
    if (status.state === "missing-model")
      throw new VoiceTranscriptionError({
        code: "unavailable",
        message: m(msg("Could not start voice input")),
      });
    const language = status.languages
      ? effectiveSpeechLanguage(
          {
            languages: status.languages,
            supportsLanguageDetection: status.supportsLanguageDetection ?? false,
          },
          recordingOptions.speechLanguage,
        )
      : "auto";
    const nativeStreaming = status.supportsStreaming && streamingEnabled;
    const batchLocale =
      status.supportsTranslation && recordingOptions.speechTranslateToEnglish ? "en" : language;
    const batch = { locale: batchLocale, transcribe: transcribeRecording };
    if (
      !canStream() ||
      (status.supportsStreaming ? !nativeStreaming : !status.supportsBufferedStreaming)
    ) {
      return batch;
    }
    const url = await runEnvironmentSpeech(getEnvironmentSpeechStreamUrl(input.prepared), options);
    if (!canStream()) return batch;
    return {
      locale: nativeStreaming ? language : batchLocale,
      transcribe: transcribeRecording,
      streaming: openSpeechStream({
        url,
        canSend: input.hasAudioConsent,
        options: recordingOptions,
        signal: options.signal,
        onText: input.onText,
        onError: (error) => input.onError(error.message),
      }),
    };
  });
}

async function waitForAppleSpeech<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  const aborted = Promise.withResolvers<never>();
  const onAbort = () => aborted.reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  try {
    return await Promise.race([request, aborted.promise]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

const APPLE_SPEECH_SAMPLE_RATE = 16_000;
const APPLE_SPEECH_MAX_PCM_BYTES =
  APPLE_SPEECH_SAMPLE_RATE * Float32Array.BYTES_PER_ELEMENT * 5 * 60;
const APPLE_SPEECH_MIN_PREVIEW_SAMPLES = APPLE_SPEECH_SAMPLE_RATE / 2;
const APPLE_SPEECH_INITIAL_PREVIEW_STEP_SAMPLES = APPLE_SPEECH_SAMPLE_RATE;
const APPLE_SPEECH_VOICE_RMS_THRESHOLD = 0.008;

function hasAppleSpeechVoiceEnergy(pcm: Float32Array): boolean {
  if (pcm.length === 0) return false;
  let energy = 0;
  for (let index = 0; index < pcm.length; index++) {
    const sample = pcm[index]!;
    energy += sample * sample;
  }
  return Math.sqrt(energy / pcm.length) >= APPLE_SPEECH_VOICE_RMS_THRESHOLD;
}

function concatAppleSpeechPcm(
  chunks: ReadonlyArray<Float32Array>,
  sampleCount: number,
): Uint8Array {
  const merged = new Float32Array(sampleCount);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
}

/**
 * Records like the environment path and transcribes on-device with Apple Speech on macOS.
 * Emits adaptive live preview updates while recording using the existing helper, then runs
 * one final transcription on stop for exact output.
 */
export function createAppleSpeechVoiceInputPlatform(input: {
  readonly hasAudioConsent: () => boolean;
  readonly getTranscriptionOptions: () => SpeechTranscriptionOptions;
  readonly getMicrophoneId: () => string | Promise<string>;
  readonly onLevel: (level: number) => void;
  readonly onDurationLimit: () => void;
  readonly onText: (text: SpeechStreamText) => void;
  readonly onError: (message: string, code?: VoiceInputErrorCode) => void;
}) {
  return createBrowserPcmCapture(input, async ({ signal }, canStream) => {
    const appleSpeech = window.desktopBridge?.appleSpeech;
    const { speechLanguage } = input.getTranscriptionOptions();
    // The packaged app pins `navigator.language` to en-US, so "auto" asks the OS.
    const system = window.desktopBridge?.getPreferredSystemLanguages?.() ?? [];
    if (!appleSpeech) throw new Error("Apple Speech is not available.");
    signal.throwIfAborted();
    const prepared = await waitForAppleSpeech(
      appleSpeech.prepare(
        resolveAppleSpeechLocale(readAppleSpeechLocales(), speechLanguage, system) ??
          navigator.language,
      ),
      signal,
    );
    throwIfVoiceTranscriptionAborted(signal);
    if (!prepared.ok) {
      if (prepared.code === "failed") throw new Error("Apple Speech could not prepare.");
      throw new VoiceTranscriptionError({
        code: prepared.code,
        message:
          prepared.code === "unsupported-locale"
            ? m(msg("Apple Speech does not support this language."))
            : m(msg("Apple Speech is not available on this Mac.")),
      });
    }
    const locale = prepared.value;
    const transcribeBatch = async (
      uri: string,
      { signal: transcriptionSignal }: VoiceTranscriptionOptions,
    ) => {
      const response = await fetch(uri, { signal: transcriptionSignal });
      const pcm = new Uint8Array(await response.arrayBuffer());
      throwIfVoiceTranscriptionAborted(transcriptionSignal);
      if (!input.hasAudioConsent())
        throw new VoiceTranscriptionError({
          code: "cancelled",
          message: m(msg("Voice transcription was cancelled.")),
        });
      const result = await waitForAppleSpeech(
        appleSpeech.transcribe({ locale, pcm }),
        transcriptionSignal,
      );
      throwIfVoiceTranscriptionAborted(transcriptionSignal);
      if (!result.ok) throw new Error("Apple Speech could not transcribe.");
      return result.value;
    };
    if (!canStream()) {
      return { locale, transcribe: transcribeBatch };
    }
    let chunks: Float32Array[] = [];
    let totalSamples = 0;
    let totalBytes = 0;
    let hasNewVoice = false;
    let inFlight = false;
    let finishing = false;
    let closed = false;
    let nextPreviewAt = APPLE_SPEECH_INITIAL_PREVIEW_STEP_SAMPLES;
    let lastPreviewText = "";
    let previewAbort: AbortController | null = null;
    const cancelPreview = () => {
      previewAbort?.abort();
      previewAbort = null;
    };
    const maybePreview = () => {
      if (
        closed ||
        finishing ||
        inFlight ||
        !hasNewVoice ||
        signal.aborted ||
        !input.hasAudioConsent() ||
        totalSamples < APPLE_SPEECH_MIN_PREVIEW_SAMPLES ||
        totalSamples < nextPreviewAt
      ) {
        return;
      }
      hasNewVoice = false;
      inFlight = true;
      const pcm = concatAppleSpeechPcm(chunks, totalSamples);
      const localAbort = new AbortController();
      previewAbort = localAbort;
      const onParentAbort = () => localAbort.abort(signal.reason);
      signal.addEventListener("abort", onParentAbort, { once: true });
      const startedAt = performance.now();
      void waitForAppleSpeech(appleSpeech.transcribe({ locale, pcm }), localAbort.signal)
        .then((result) => {
          if (closed || finishing || localAbort.signal.aborted || !input.hasAudioConsent()) return;
          const elapsedMs = performance.now() - startedAt;
          const stepSamples = Math.max(
            APPLE_SPEECH_INITIAL_PREVIEW_STEP_SAMPLES,
            Math.round(APPLE_SPEECH_SAMPLE_RATE * Math.min(6, (elapsedMs * 2.2) / 1000)),
          );
          nextPreviewAt = totalSamples + stepSamples;
          if (!result.ok) return;
          const text = result.value.trim();
          if (text && text !== lastPreviewText) {
            lastPreviewText = text;
            input.onText({ committed: "", tentative: text });
          }
        })
        .catch(() => undefined)
        .finally(() => {
          signal.removeEventListener("abort", onParentAbort);
          if (previewAbort === localAbort) previewAbort = null;
          inFlight = false;
        });
    };
    return {
      locale,
      transcribe: transcribeBatch,
      streaming: {
        feed: (chunk) => {
          if (closed || finishing) return;
          if (totalBytes + chunk.byteLength > APPLE_SPEECH_MAX_PCM_BYTES) return;
          chunks.push(chunk);
          totalSamples += chunk.length;
          totalBytes += chunk.byteLength;
          if (hasAppleSpeechVoiceEnergy(chunk)) hasNewVoice = true;
          maybePreview();
        },
        finish: async () => {
          finishing = true;
          cancelPreview();
          try {
            if (totalSamples === 0) return "";
            throwIfVoiceTranscriptionAborted(signal);
            if (!input.hasAudioConsent()) {
              throw new VoiceTranscriptionError({
                code: "cancelled",
                message: m(msg("Voice transcription was cancelled.")),
              });
            }
            const pcm = concatAppleSpeechPcm(chunks, totalSamples);
            const result = await waitForAppleSpeech(
              appleSpeech.transcribe({ locale, pcm }),
              signal,
            );
            throwIfVoiceTranscriptionAborted(signal);
            if (!result.ok) throw new Error("Apple Speech could not transcribe.");
            return result.value;
          } finally {
            closed = true;
            chunks = [];
            totalSamples = 0;
            totalBytes = 0;
          }
        },
        cancel: () => {
          closed = true;
          cancelPreview();
          chunks = [];
          totalSamples = 0;
          totalBytes = 0;
        },
      },
    };
  });
}
