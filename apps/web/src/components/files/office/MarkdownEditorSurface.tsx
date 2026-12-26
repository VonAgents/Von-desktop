import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef } from "react";
import { useGT } from "gt-react";

function markdownToSimpleHtml(md: string): string {
  const esc = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  for (const line of lines) {
    const h = line.match(/^(#{1,3})\s+(.+)$/);
    if (h?.[1] && h[2]) {
      closeList();
      const lvl = h[1].length;
      out.push(`<h${lvl}>${esc(h[2])}</h${lvl}>`);
      continue;
    }
    const li = line.match(/^[-*]\s+(.+)$/);
    if (li?.[1]) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${esc(li[1])}</li>`);
      continue;
    }
    closeList();
    if (line.trim()) {
      out.push(`<p>${esc(line)}</p>`);
    }
  }
  closeList();
  return out.join("");
}

function simpleHtmlToMarkdown(html: string): string {
  return html
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "# $1\n\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "## $1\n\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "### $1\n\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<\/?(?:ul|ol)[^>]*>/gi, "\n")
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, "**$1**")
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, "*$1*")
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, "$1\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Instant WYSIWYG inline Markdown editor using already-installed @tiptap/react (MIT).
 * Debounces saves (~1.2s after last edit) and supports Cmd/Ctrl+S.
 */
export default function MarkdownEditorSurface({
  initialMarkdown,
  onSaveMarkdown,
}: {
  readonly initialMarkdown: string;
  readonly onSaveMarkdown: (markdown: string) => void;
}) {
  const gt = useGT();
  const debounceRef = useRef<number | null>(null);
  const saveRef = useRef(onSaveMarkdown);
  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- Keep latest save callback wired into Tiptap's debounced update handler and Cmd/Ctrl+S listener.
  useEffect(() => {
    saveRef.current = onSaveMarkdown;
  }, [onSaveMarkdown]);

  const editor = useEditor({
    extensions: [StarterKit],
    content: markdownToSimpleHtml(initialMarkdown),
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none min-h-full px-6 py-5 text-foreground focus:outline-none dark:prose-invert",
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        saveRef.current(simpleHtmlToMarkdown(ed.getHTML()));
      }, 1_200);
    },
  });

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- Register Cmd/Ctrl+S save shortcut and clean up pending debounce timer on unmount.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && editor) {
        e.preventDefault();
        if (debounceRef.current) window.clearTimeout(debounceRef.current);
        saveRef.current(simpleHtmlToMarkdown(editor.getHTML()));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [editor]);

  if (!editor) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div className="flex shrink-0 items-center gap-1 border-b border-border/60 bg-muted/25 px-3 py-1 text-2xs">
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`rounded px-2 py-0.5 font-semibold hover:bg-accent ${editor.isActive("bold") ? "bg-accent text-foreground" : "text-muted-foreground"}`}
        >
          B
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`rounded px-2 py-0.5 italic hover:bg-accent ${editor.isActive("italic") ? "bg-accent text-foreground" : "text-muted-foreground"}`}
        >
          I
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`rounded px-2 py-0.5 hover:bg-accent ${editor.isActive("heading", { level: 2 }) ? "bg-accent text-foreground" : "text-muted-foreground"}`}
        >
          H2
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`rounded px-2 py-0.5 hover:bg-accent ${editor.isActive("bulletList") ? "bg-accent text-foreground" : "text-muted-foreground"}`}
        >
          {gt("List")}
        </button>
        <button
          type="button"
          onClick={() => saveRef.current(simpleHtmlToMarkdown(editor.getHTML()))}
          className="ml-auto rounded bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20"
        >
          {gt("Save")}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
