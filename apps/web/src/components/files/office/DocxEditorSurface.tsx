import "@betteroffice/docx-react/styles.css";
import { DocxEditor, type EditorMode } from "@betteroffice/docx-react";
import type { DocxRedline } from "@von/contracts";
import { CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useGT } from "gt-react";

/**
 * Real, paginated, inline-editable Word editor powered by @betteroffice/docx-react (Apache-2.0).
 * Toolbar stays hidden in view mode and appears smoothly in edit mode.
 * Supports Word-compatible Track Changes / Redlines with Accept / Reject controls.
 */
export default function DocxEditorSurface(props: {
  readonly bytes: ArrayBuffer;
  readonly fileName: string;
  readonly editable: boolean;
  readonly redlines?: ReadonlyArray<DocxRedline>;
  readonly onSave?: (bytes: Uint8Array) => void;
  readonly onAcceptRedline?: (id: string) => void;
  readonly onRejectRedline?: (id: string) => void;
  readonly onError?: (cause: unknown) => void;
}) {
  const gt = useGT();
  const [suggesting, setSuggesting] = useState(false);
  const mode: EditorMode = !props.editable ? "viewing" : suggesting ? "suggesting" : "editing";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {props.editable && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-3 py-1 text-2xs">
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
              <input
                type="checkbox"
                checked={suggesting}
                onChange={(e) => setSuggesting(e.target.checked)}
                className="size-3 rounded accent-primary"
              />
              {gt("Track Changes")}
            </label>
          </div>
          {props.redlines && props.redlines.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">
                {gt("{count} redlines", { count: props.redlines.length })}
              </span>
              {props.onAcceptRedline ? (
                <button
                  type="button"
                  onClick={() => props.onAcceptRedline?.("all")}
                  className="inline-flex items-center gap-0.5 rounded bg-success/15 px-1.5 py-0.5 font-medium text-success hover:bg-success/25"
                >
                  <CheckIcon className="size-3" aria-hidden="true" />
                  {gt("Accept all")}
                </button>
              ) : null}
              {props.onRejectRedline ? (
                <button
                  type="button"
                  onClick={() => props.onRejectRedline?.("all")}
                  className="inline-flex items-center gap-0.5 rounded bg-destructive/15 px-1.5 py-0.5 font-medium text-destructive hover:bg-destructive/25"
                >
                  <XIcon className="size-3" aria-hidden="true" />
                  {gt("Reject all")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <DocxEditor
          documentBuffer={props.bytes}
          mode={mode}
          readOnly={!props.editable}
          showToolbar={props.editable}
          onSave={(buffer) => props.onSave?.(new Uint8Array(buffer))}
          onError={(err) => props.onError?.(err)}
        />
      </div>
    </div>
  );
}
