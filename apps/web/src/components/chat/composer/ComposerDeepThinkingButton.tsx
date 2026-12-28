import { useGT } from "gt-react";
import { BrainIcon } from "lucide-react";

import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { toggleDeepThinkingEnabled, useDeepThinkingEnabled } from "./deepThinkingArms";

const keepFocus = (event: React.PointerEvent<HTMLButtonElement>) => {
  event.preventDefault();
};

/** Compact brain-icon toggle placed directly to the right of the voice button in Chat mode. */
export function ComposerDeepThinkingButton({
  threadKey,
  disabled = false,
}: {
  readonly threadKey: string;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const enabled = useDeepThinkingEnabled(threadKey);
  const label = enabled ? gt("Deep thinking on (3-10 min)") : gt("Deep thinking");

  return (
    <span
      className="oc-deep-thinking-toggle inline-flex shrink-0 rounded-full"
      data-active={enabled ? "true" : "false"}
    >
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            size="icon-sm-pill"
            variant="ghost-muted"
            aria-label={label}
            aria-pressed={enabled}
            disabled={disabled}
            onPointerDown={keepFocus}
            onClick={() => {
              if (disabled) return;
              toggleDeepThinkingEnabled(threadKey);
            }}
            className="shrink-0"
          />
        }
        label={label}
      >
        <BrainIcon />
      </SharedTooltipTrigger>
    </span>
  );
}
