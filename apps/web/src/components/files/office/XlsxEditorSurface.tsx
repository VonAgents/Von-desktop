import { XlsxEditor } from "@betteroffice/xlsx-react";
import type { SpreadsheetFormulaIssue } from "@von/contracts";
import { AlertTriangleIcon } from "lucide-react";
import { useGT } from "gt-react";

/**
 * Real, live-formula Excel editor powered by @betteroffice/xlsx-react (Apache-2.0).
 * Runs 100% offline (`remoteFonts="off"`, bundled @betteroffice/fonts).
 * Toolbar stays hidden in view mode and reveals cleanly on Edit.
 */
export default function XlsxEditorSurface(props: {
  readonly bytes: Uint8Array | ArrayBuffer;
  readonly fileName: string;
  readonly editable: boolean;
  readonly formulaIssues?: ReadonlyArray<SpreadsheetFormulaIssue>;
  readonly onSave?: (bytes: Uint8Array) => void;
  readonly onError?: (cause: unknown) => void;
}) {
  const gt = useGT();
  const errorCount = (props.formulaIssues ?? []).filter(
    (i) => (i.severity ?? "error") === "error",
  ).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {errorCount > 0 ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-warning/40 bg-warning/10 px-3 py-1 text-2xs text-foreground">
          <AlertTriangleIcon className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>
            {gt("{count} formula issue(s) detected", { count: errorCount })}
            {props.formulaIssues?.[0]
              ? ` · ${props.formulaIssues[0].sheet}!${props.formulaIssues[0].cell}: ${props.formulaIssues[0].code}`
              : ""}
          </span>
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <XlsxEditor
          file={props.bytes}
          fileName={props.fileName}
          defaultFonts={true}
          remoteFonts="off"
          readOnly={!props.editable}
          showToolbar={props.editable}
          onSave={(bytes) => props.onSave?.(bytes)}
          onError={(err) => props.onError?.(err)}
        />
      </div>
    </div>
  );
}
