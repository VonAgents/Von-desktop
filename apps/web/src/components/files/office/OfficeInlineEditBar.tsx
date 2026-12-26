import { BotIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useGT } from "gt-react";

const QUICK_CHIPS: Readonly<
  Record<"docx" | "xlsx" | "pptx" | "csv" | "md", ReadonlyArray<string>>
> = {
  docx: ["Shorten", "Formal", "Fix grammar", "Redline"],
  md: ["Shorten", "Formal", "Fix grammar", "Tighten"],
  xlsx: ["Add formula", "Chart", "Clean up"],
  csv: ["Add formula", "Clean up"],
  pptx: ["Tighten", "Rewrite for client", "Speaker notes"],
};

export function OfficeInlineEditBar({
  format,
  selectionText,
  busy = false,
  onSubmit,
  onClose,
}: {
  readonly format: "docx" | "xlsx" | "pptx" | "csv" | "md";
  readonly selectionText: string;
  readonly busy?: boolean;
  readonly onSubmit: (instruction: string, trackChanges: boolean) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [instruction, setInstruction] = useState("");
  const chips = QUICK_CHIPS[format];

  const trigger = (text: string, trackChanges = format === "docx") => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    onSubmit(trimmed, trackChanges);
    setInstruction("");
  };

  return (
    <div
      data-office-inline-edit-bar="true"
      className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-popover/95 px-2.5 py-1.5 shadow-lg backdrop-blur-sm"
    >
      <BotIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
      <div className="flex flex-wrap items-center gap-1">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={busy}
            onClick={() => trigger(chip, chip === "Redline" || format === "docx")}
            className="rounded-full border border-border/70 bg-muted/50 px-2 py-0.5 text-2xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>
      <form
        className="flex min-w-44 flex-1 items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          trigger(instruction);
        }}
      >
        <input
          type="text"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          disabled={busy}
          placeholder={
            selectionText ? gt("Ask AI to edit selection…") : gt("Ask AI to edit this document…")
          }
          className="h-6 min-w-0 flex-1 rounded bg-background px-2 text-xs text-foreground outline-none ring-1 ring-border/70 focus:ring-primary"
        />
      </form>
      <button
        type="button"
        aria-label={gt("Dismiss AI edit bar")}
        onClick={onClose}
        className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <XIcon className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
}
