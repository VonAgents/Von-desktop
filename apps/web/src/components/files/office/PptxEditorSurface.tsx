import { PptxEditor } from "@betteroffice/pptx-react";

/**
 * Real, editable PowerPoint slide editor powered by @betteroffice/pptx-react (Apache-2.0).
 * Keeps master layouts, themes, fonts, and embedded images intact.
 * Toolbar stays hidden in view mode and reveals cleanly on Edit.
 */
export default function PptxEditorSurface(props: {
  readonly bytes: Uint8Array | ArrayBuffer;
  readonly fileName: string;
  readonly editable: boolean;
  readonly onSave?: (bytes: Uint8Array) => void;
  readonly onError?: (cause: unknown) => void;
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <PptxEditor
        file={props.bytes}
        fileName={props.fileName}
        fonts={[]}
        defaultFonts={true}
        readOnly={!props.editable}
        showToolbar={props.editable}
        onSave={(bytes) => props.onSave?.(bytes)}
        onError={(err) => props.onError?.(err)}
      />
    </div>
  );
}
