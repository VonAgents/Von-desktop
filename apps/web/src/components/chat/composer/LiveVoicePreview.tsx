import { useEffect, useRef } from "react";
import { formatSpeechTranscript } from "@von/shared/speech";

interface VoiceToken {
  readonly key: string;
  readonly text: string;
  readonly isSpace: boolean;
}

function tokenizePreservingSpace(prefix: string, text: string): VoiceToken[] {
  const tokens: VoiceToken[] = [];
  const pattern = /\S+|\s+/g;
  let match: RegExpExecArray | null;
  let ordinal = 0;
  while ((match = pattern.exec(text)) !== null) {
    const value = match[0];
    tokens.push({
      // Key by token position so punctuation tweaks or word revisions don't re-fade existing text.
      key: `${prefix}:${ordinal++}`,
      text: value,
      isSpace: /^\s+$/.test(value),
    });
  }
  return tokens;
}

/**
 * Renders live formatted dictation text inside the composer with a smooth
 * per-word fade-in animation. Committed words sit at full contrast while
 * tentative words fade in slightly softer until confirmed.
 */
export function LiveVoicePreviewOverlay(props: {
  readonly existingText: string;
  readonly committed: string;
  readonly tentative: string;
  readonly language?: string | undefined;
}) {
  const formattedCommitted = props.committed.trim()
    ? formatSpeechTranscript(props.committed, props.language, undefined, { finalize: false })
    : "";
  const formattedTentative = props.tentative.trim()
    ? formatSpeechTranscript(props.tentative, props.language, undefined, { finalize: false })
    : "";
  const hasExisting = props.existingText.length > 0;
  const needsLeadingSpace =
    hasExisting &&
    !/\s$/.test(props.existingText) &&
    (formattedCommitted.length > 0 || formattedTentative.length > 0);
  const needsMidSpace = formattedCommitted.length > 0 && formattedTentative.length > 0;

  const committedTokens = tokenizePreservingSpace("c", formattedCommitted);
  const tentativeTokens = tokenizePreservingSpace("t", formattedTentative);
  const scrollRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- keeps the newest live dictated words scrolled into view inside the fixed-height composer overlay
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
  });

  return (
    <div
      ref={scrollRef}
      aria-live="polite"
      className="pointer-events-none absolute inset-0 overflow-y-auto bg-transparent whitespace-pre-wrap wrap-break-word font-(family-name:--font-composer,var(--font-sans)) text-(length:--font-size-prompt,var(--text-sm)) leading-relaxed text-foreground [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:pointer-coarse:text-(length:--font-size-prompt-touch)"
    >
      {hasExisting ? <span>{props.existingText}</span> : null}
      {needsLeadingSpace ? " " : null}
      {committedTokens.map((token) =>
        token.isSpace ? (
          <span key={token.key}>{token.text}</span>
        ) : (
          <span key={token.key} className="animate-von-voice-word inline">
            {token.text}
          </span>
        ),
      )}
      {needsMidSpace ? " " : null}
      {tentativeTokens.map((token) =>
        token.isSpace ? (
          <span key={token.key}>{token.text}</span>
        ) : (
          <span key={token.key} className="animate-von-voice-word inline text-foreground/65">
            {token.text}
          </span>
        ),
      )}
    </div>
  );
}
