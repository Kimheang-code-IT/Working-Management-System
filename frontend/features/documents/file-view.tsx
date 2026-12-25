"use client";

import * as React from "react";
import { Download, File, Minus, Plus, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadDocument } from "@/features/documents/item-menu";
import {
  decodeText,
  openWorkbook,
  parseDelimited,
  prettyJson,
  previewKind,
  readSlides,
  readWord,
  type Grid,
  type Workbook,
  type WordBlock,
} from "@/lib/file-preview";
import { api, errorMessageOf } from "@/lib/api/api-client";
import type { DocumentItem } from "@/lib/api/types";
import { useText } from "@/lib/preferences";
import { cn } from "@/lib/utils";

type Content =
  | { type: "text"; text: string; cut: boolean }
  | { type: "grid"; grid: Grid }
  | { type: "workbook"; book: Workbook }
  | { type: "word"; blocks: WordBlock[]; cut: boolean }
  | { type: "slides"; slides: string[][]; cut: boolean };

/** Shows a file of any supported type. Fills its parent, which must be a flex column. */
export function FileView({ doc }: { doc: DocumentItem }) {
  return <LoadedFile key={doc.id} doc={doc} />;
}

/** Private files have no public address, so the contents are fetched with the session and shown from memory. */
function LoadedFile({ doc }: { doc: DocumentItem }) {
  const [file, setFile] = React.useState<{ src?: string; error?: string }>({});
  const { id } = doc;
  React.useEffect(() => {
    let src: string | undefined;
    let wanted = true;
    api.blob(`/documents/${id}/content`).then(
      (blob) => {
        if (!wanted) return;
        src = URL.createObjectURL(blob);
        setFile({ src });
      },
      (error) => wanted && setFile({ error: errorMessageOf(error) }),
    );
    return () => {
      wanted = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [id]);
  if (file.error) return <NoPreview doc={doc} title="No preview available" text={file.error} />;
  if (!file.src) return <Skeleton className="m-5 min-h-0 flex-1 rounded-lg" />;
  return <FileViewBody doc={doc} src={file.src} />;
}

function FileViewBody({ doc, src }: { doc: DocumentItem; src: string }) {
  const [broken, setBroken] = React.useState(false);
  const kind = previewKind({ name: doc.name, mimeType: doc.mime_type });
  const onError = () => setBroken(true);

  if (!broken) {
    if (kind === "pdf") {
      return <iframe src={`${src}#navpanes=0&view=FitH`} title={`Preview of ${doc.name}`} className="min-h-0 w-full flex-1" />;
    }
    if (kind === "image") return <ImageView doc={doc} src={src} onError={onError} />;
    if (kind === "video" || kind === "audio") {
      return (
        <>
          <PreviewBar doc={doc} />
          <div className="flex min-h-0 flex-1 items-center justify-center bg-[#282828] p-3">
            {kind === "video" ? (
              <video src={src} controls onError={onError} aria-label={doc.name} className="max-h-full max-w-full" />
            ) : (
              <audio src={src} controls onError={onError} aria-label={doc.name} className="w-full max-w-md" />
            )}
          </div>
        </>
      );
    }
    if (kind !== "none") return <ReadView doc={doc} src={src} />;
  }
  return <NoPreview doc={doc} title="This file can't be shown here" text="Download it to open it on your device." download />;
}

/** Loads the file and reads it in the browser. */
function ReadView({ doc, src }: { doc: DocumentItem; src: string }) {
  const [content, setContent] = React.useState<Content | null>(null);
  const [error, setError] = React.useState("");
  const { name, mime_type: mimeType } = doc;

  React.useEffect(() => {
    let wanted = true;
    const load = async (): Promise<Content> => {
      const response = await fetch(src);
      if (!response.ok) throw new Error("The file could not be loaded. Try again.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      const kind = previewKind({ name, mimeType });
      if (kind === "excel") return { type: "workbook", book: await openWorkbook(bytes) };
      if (kind === "word") return { type: "word", ...(await readWord(bytes)) };
      if (kind === "slides") return { type: "slides", ...(await readSlides(bytes)) };
      const { text, cut } = decodeText(bytes);
      if (kind === "table") {
        const grid = parseDelimited(text, name);
        return { type: "grid", grid: { ...grid, cut: grid.cut || cut } };
      }
      return { type: "text", text: kind === "json" && !cut ? prettyJson(text) : text, cut };
    };
    load().then(
      (loaded) => wanted && setContent(loaded),
      (reason) => wanted && setError(reason instanceof Error ? reason.message : "The file could not be read."),
    );
    return () => {
      wanted = false;
    };
  }, [src, name, mimeType]);

  if (error) return <NoPreview doc={doc} title="This file can't be shown here" text={error} download />;
  if (!content) return <Skeleton className="m-5 min-h-0 flex-1 rounded-lg" />;
  return <ContentView doc={doc} content={content} />;
}

function ContentView({ doc, content }: { doc: DocumentItem; content: Content }) {
  const [zoom, setZoom] = React.useState(100);
  if (content.type === "workbook") return <WorkbookView doc={doc} book={content.book} />;
  const cut = content.type === "grid" ? content.grid.cut : content.cut;

  return (
    <>
      <PreviewBar doc={doc} zoom={zoom} onZoom={setZoom} />
      <div role="group" aria-label="File content" tabIndex={0} className="min-h-0 flex-1 overflow-auto bg-background outline-none">
        <div style={{ zoom: zoom / 100 }}>
          {content.type === "grid" ? (
            <GridTable grid={content.grid} />
          ) : content.type === "text" ? (
            <pre
              className={cn("p-5 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]", /\.(txt|md|rtf)$/i.test(doc.name) && "font-sans")}
              lang="und"
            >
              {content.text || "This file is empty."}
            </pre>
          ) : content.type === "word" ? (
            <WordView blocks={content.blocks} />
          ) : (
            <SlidesView slides={content.slides} />
          )}
        </div>
      </div>
      {cut || content.type === "word" || content.type === "slides" ? (
        <Note>
          {content.type === "word" || content.type === "slides" ? "Text only. Pictures and page design are not shown. " : ""}
          {cut ? "Only the first part of this file is shown. Download it to see everything." : ""}
        </Note>
      ) : null}
    </>
  );
}

function WorkbookView({ doc, book }: { doc: DocumentItem; book: Workbook }) {
  const [zoom, setZoom] = React.useState(100);
  const [active, setActive] = React.useState(0);
  const [loaded, setLoaded] = React.useState<{ index: number; grid?: Grid; error?: string } | null>(null);

  React.useEffect(() => {
    let wanted = true;
    book.readSheet(active).then(
      (grid) => wanted && setLoaded({ index: active, grid }),
      (reason) => wanted && setLoaded({ index: active, error: reason instanceof Error ? reason.message : "This sheet could not be read." }),
    );
    return () => {
      wanted = false;
    };
  }, [book, active]);

  const sheet = loaded?.index === active ? loaded : null;
  return (
    <>
      <PreviewBar doc={doc} zoom={zoom} onZoom={setZoom} />
      <div role="group" aria-label={`Sheet ${book.sheets[active] ?? ""}`} tabIndex={0} className="min-h-0 flex-1 overflow-auto bg-background outline-none">
        {sheet?.grid ? (
          <div style={{ zoom: zoom / 100 }}>
            <GridTable grid={sheet.grid} />
          </div>
        ) : sheet?.error ? (
          <p className="p-5 text-sm">{sheet.error}</p>
        ) : (
          <Skeleton className="m-5 h-40 rounded-lg" />
        )}
      </div>
      {sheet?.grid?.cut ? <Note>Only the first rows and columns are shown. Download the file to see everything.</Note> : null}
      <div role="group" aria-label="Sheets" className="flex h-10 shrink-0 items-stretch overflow-x-auto border-t bg-muted/40">
        {book.sheets.map((name, index) => (
          <button
            key={index}
            type="button"
            aria-pressed={index === active}
            onClick={() => setActive(index)}
            className={cn(
              "max-w-48 shrink-0 truncate border-r px-4 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              index === active ? "bg-background font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground hover:text-foreground",
            )}
            lang="und"
          >
            {name}
          </button>
        ))}
      </div>
    </>
  );
}

/** 0 → A, 25 → Z, 26 → AA */
function columnName(index: number): string {
  return (index >= 26 ? columnName(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
}

function GridTable({ grid }: { grid: Grid }) {
  const columns = grid.rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (columns === 0) return <p className="p-5 text-sm text-muted-foreground">This sheet is empty.</p>;
  const head = "border-r border-b bg-muted px-2 py-1 text-center text-xs font-normal text-muted-foreground";
  return (
    <table className="border-separate border-spacing-0 text-sm" lang="und">
      <thead>
        <tr>
          <td className={cn(head, "sticky top-0 left-0 z-20")} />
          {Array.from({ length: columns }, (_, column) => (
            <th key={column} scope="col" className={cn(head, "sticky top-0 z-10 min-w-24")}>
              {columnName(column)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.rows.map((row, index) => (
          <tr key={index}>
            <th scope="row" className={cn(head, "sticky left-0 z-10 min-w-10")}>
              {index + 1}
            </th>
            {Array.from({ length: columns }, (_, column) => (
              <td
                key={column}
                className={cn(
                  "max-w-96 truncate border-r border-b px-2 py-1",
                  /^-?[\d,.]+%?$/.test(row[column] ?? "") && "text-right tabular-nums",
                )}
                title={(row[column] ?? "").length > 40 ? row[column] : undefined}
              >
                {row[column]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WordView({ blocks }: { blocks: WordBlock[] }) {
  if (blocks.length === 0) return <p className="p-5 text-sm text-muted-foreground">This document has no text.</p>;
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-8 text-sm leading-relaxed" lang="und">
      {blocks.map((block, index) =>
        block.type === "table" ? (
          <div key={index} className="overflow-x-auto">
            <table className="w-full border-collapse">
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="border px-2 py-1 align-top whitespace-pre-wrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p
            key={index}
            className={cn(
              "whitespace-pre-wrap",
              block.type === "heading" && "pt-2 text-lg font-semibold",
              block.type === "item" && "pl-5 before:-ml-4 before:mr-2 before:content-['•']",
            )}
          >
            {block.text}
          </p>
        ),
      )}
    </div>
  );
}

function SlidesView({ slides }: { slides: string[][] }) {
  return (
    <ol className="mx-auto max-w-3xl space-y-4 p-5" lang="und">
      {slides.map((lines, index) => (
        <li key={index} className="flex aspect-video flex-col gap-2 overflow-auto rounded-lg border p-6 text-sm">
          <span className="text-xs text-muted-foreground">Slide {index + 1}</span>
          {lines.length === 0 ? <span className="text-muted-foreground">No text on this slide.</span> : null}
          {lines.map((line, lineIndex) => (
            <p key={lineIndex} className={cn("whitespace-pre-wrap", lineIndex === 0 && "text-lg font-semibold")}>
              {line}
            </p>
          ))}
        </li>
      ))}
    </ol>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="shrink-0 border-t bg-background px-4 py-2 text-xs text-muted-foreground">{children}</p>;
}

function NoPreview({ doc, title, text, download }: { doc: DocumentItem; title: string; text: string; download?: boolean }) {
  const tx = useText();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <File className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{tx(title)}</p>
      <p className="text-xs text-muted-foreground">{tx(text)}</p>
      {download ? (
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void downloadDocument(doc)}>
          <Download className="size-4" />
          {tx("Download")}
        </Button>
      ) : null}
    </div>
  );
}

/** The browser gives PDFs a toolbar; this one looks the same for other files. */
function PreviewBar({
  doc,
  zoom,
  onZoom,
  onRotate,
}: {
  doc: DocumentItem;
  zoom?: number;
  onZoom?: (zoom: number) => void;
  onRotate?: () => void;
}) {
  const button = "text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15";
  return (
    <div role="toolbar" aria-label="Preview controls" className="flex h-14 shrink-0 items-center gap-1 bg-[#3c3c3c] px-4 text-white">
      <span className="flex-1" />
      {zoom !== undefined && onZoom ? (
        <>
          <Button variant="ghost" size="icon-sm" className={button} aria-label="Zoom out" title="Zoom out" disabled={zoom <= 25} onClick={() => onZoom(zoom - 25)}>
            <Minus className="size-4" />
          </Button>
          <span className="w-14 rounded-sm bg-black/50 py-1 text-center text-xs tabular-nums" aria-live="polite">
            {zoom}%
          </span>
          <Button variant="ghost" size="icon-sm" className={button} aria-label="Zoom in" title="Zoom in" disabled={zoom >= 300} onClick={() => onZoom(zoom + 25)}>
            <Plus className="size-4" />
          </Button>
        </>
      ) : null}
      {onRotate ? (
        <Button variant="ghost" size="icon-sm" className={button} aria-label="Rotate" title="Rotate" onClick={onRotate}>
          <RotateCw className="size-4" />
        </Button>
      ) : null}
      <span className="flex flex-1 justify-end">
        <Button variant="ghost" size="icon-sm" className={button} aria-label="Download" title="Download" onClick={() => void downloadDocument(doc)}>
          <Download className="size-4" />
        </Button>
      </span>
    </div>
  );
}

function ImageView({ doc, src, onError }: { doc: DocumentItem; src: string; onError: () => void }) {
  const [zoom, setZoom] = React.useState(100);
  const [turns, setTurns] = React.useState(0);
  /** Width divided by height, known once the image has loaded. */
  const [ratio, setRatio] = React.useState(1);
  const sideways = turns % 2 === 1;

  return (
    <>
      <PreviewBar doc={doc} zoom={zoom} onZoom={setZoom} onRotate={() => setTurns(turns + 1)} />
      <div role="group" aria-label="Image" tabIndex={0} className="flex min-h-0 flex-1 overflow-auto bg-[#282828] p-3 outline-none">
        {/* The box has the turned image's shape, so all of it can be scrolled to. */}
        <div className="relative m-auto shrink-0" style={{ width: `${zoom}%`, aspectRatio: sideways ? 1 / ratio : ratio }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={`Preview of ${doc.name}`}
            onError={onError}
            onLoad={({ currentTarget: image }) => {
              if (image.naturalHeight) setRatio(image.naturalWidth / image.naturalHeight);
            }}
            className="absolute top-1/2 left-1/2 max-w-none bg-white"
            style={{ width: sideways ? `${ratio * 100}%` : "100%", transform: `translate(-50%, -50%) rotate(${turns * 90}deg)` }}
          />
        </div>
      </div>
    </>
  );
}
