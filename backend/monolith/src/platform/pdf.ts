import type { DocBlock, ReportDocument } from "../domain/report-document.ts";

/**
 * A small, dependency-free PDF writer for text reports (A4, Helvetica). It uses the PDF standard fonts, which every
 * reader has, so nothing is embedded. Those fonts cover Western characters only: the rupee sign is written as
 * "INR ", and characters outside Windows-1252 become "?". Enough for the Property Health Report; not a general
 * typesetter.
 */

const PAGE = { width: 595.28, height: 841.89, margin: 56 };
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;

/* Glyph widths (1/1000 em) for characters 32–126 from the Adobe font metrics of Helvetica and Helvetica-Bold. */
const REGULAR = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
/* Windows-1252 positions of the few typographic characters the report uses, with their widths [regular, bold]. */
const EXTRA: Record<string, [number, number, number]> = {
  "–": [0x96, 556, 556], // en dash
  "—": [0x97, 1000, 1000], // em dash
  "‘": [0x91, 222, 278],
  "’": [0x92, 222, 278],
  "“": [0x93, 333, 500],
  "”": [0x94, 333, 500],
  "•": [0x95, 350, 350], // bullet
  "·": [0xb7, 278, 278], // middle dot
  "…": [0x85, 1000, 1000],
};

type Font = "F1" | "F2";

/** Text as Windows-1252 bytes, with the rupee sign spelt out. */
export function encodeText(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.replace(/₹\s?/g, "INR ")) {
    const extra = EXTRA[ch];
    if (extra) out.push(extra[0]);
    else {
      const code = ch.codePointAt(0) ?? 63;
      out.push(code >= 32 && code <= 126 ? code : code >= 0xa0 && code <= 0xff ? code : 63);
    }
  }
  return out;
}

function charWidth(ch: string, font: Font): number {
  const extra = EXTRA[ch];
  if (extra) return font === "F2" ? extra[2] : extra[1];
  const code = ch.codePointAt(0) ?? 63;
  const table = font === "F2" ? BOLD : REGULAR;
  return table[code - 32] ?? 556;
}

export function textWidth(text: string, font: Font, size: number): number {
  let w = 0;
  for (const ch of text.replace(/₹\s?/g, "INR ")) w += charWidth(ch, font);
  return (w * size) / 1000;
}

/** Splits text into lines no wider than `width`. Long words are kept whole. */
export function wrap(text: string, font: Font, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, font, size) <= width || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

function pdfString(text: string): string {
  return `(${encodeText(text).map((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? `\\${String.fromCharCode(b)}` : b < 32 || b > 126 ? `\\${b.toString(8).padStart(3, "0")}` : String.fromCharCode(b))).join("")})`;
}

const GREY = "0.45 0.45 0.48";
const INK = "0.08 0.08 0.09";
const ACCENT = "0.23 0.51 0.96"; // the platform blue #3B82F6
const LINE = "0.82 0.82 0.84";

/** Lays out the report on A4 pages and returns the PDF file. */
export function renderReportPdf(doc: ReportDocument): Buffer {
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = 0;

  const newPage = () => {
    ops = [];
    pages.push(ops);
    y = PAGE.height - PAGE.margin;
  };
  const ensure = (height: number) => {
    if (y - height < PAGE.margin + 24) newPage();
  };
  const text = (line: string, x: number, font: Font, size: number, color = INK) => {
    ops.push(`BT ${color} rg /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfString(line)} Tj ET`);
  };
  const lines = (content: string, font: Font, size: number, opts: { x?: number; width?: number; color?: string; leading?: number } = {}) => {
    const x = opts.x ?? PAGE.margin;
    const leading = opts.leading ?? size * 1.45;
    for (const line of wrap(content, font, size, opts.width ?? CONTENT_WIDTH)) {
      ensure(leading);
      y -= leading;
      text(line, x, font, size, opts.color);
    }
  };
  const rule = (color = LINE) => {
    ops.push(`${color} RG 0.6 w ${PAGE.margin} ${y.toFixed(2)} m ${(PAGE.width - PAGE.margin).toFixed(2)} ${y.toFixed(2)} l S`);
  };
  const facts = (rows: [string, string][], labelWidth = 130) => {
    for (const [label, value] of rows) {
      const valueLines = wrap(value, "F1", 9.5, CONTENT_WIDTH - labelWidth);
      ensure(valueLines.length * 13.5 + 4);
      y -= 13.5;
      text(label, PAGE.margin, "F2", 9.5, GREY);
      valueLines.forEach((v, i) => {
        if (i > 0) y -= 13.5;
        text(v, PAGE.margin + labelWidth, "F1", 9.5);
      });
      y -= 3;
    }
  };

  newPage();
  // Title block
  y -= 6;
  text(doc.title.toUpperCase(), PAGE.margin, "F2", 9, ACCENT);
  lines(doc.subtitle, "F2", 18, { leading: 24 });
  y -= 10;
  rule(INK);
  y -= 6;

  const render: Record<DocBlock["kind"], (b: never) => void> = {
    notice: (b: Extract<DocBlock, { kind: "notice" }>) => {
      const wrapped = wrap(b.text, "F2", 10, CONTENT_WIDTH - 20);
      const h = wrapped.length * 14 + 14;
      ensure(h + 8);
      y -= 8;
      ops.push(`0.98 0.93 0.88 rg ${PAGE.margin} ${(y - h).toFixed(2)} ${CONTENT_WIDTH.toFixed(2)} ${h.toFixed(2)} re f`);
      y -= 4;
      for (const l of wrapped) {
        y -= 14;
        text(l, PAGE.margin + 10, "F2", 10, "0.6 0.25 0.05");
      }
      y -= 10;
    },
    heading: (b: Extract<DocBlock, { kind: "heading" }>) => {
      ensure(keepWithNext);
      y -= 18;
      lines(b.text, "F2", 12.5, { leading: 16 });
      y -= 5;
      rule();
    },
    paragraph: (b: Extract<DocBlock, { kind: "paragraph" }>) => {
      y -= 4;
      lines(b.text, "F1", b.muted ? 9 : 10, { color: b.muted ? GREY : INK });
    },
    bullets: (b: Extract<DocBlock, { kind: "bullets" }>) => {
      y -= 2;
      for (const item of b.items) {
        const wrapped = wrap(item, "F1", 10, CONTENT_WIDTH - 14);
        wrapped.forEach((l, i) => {
          ensure(14.5);
          y -= 14.5;
          if (i === 0) text("•", PAGE.margin + 2, "F1", 10, ACCENT);
          text(l, PAGE.margin + 14, "F1", 10);
        });
      }
    },
    facts: (b: Extract<DocBlock, { kind: "facts" }>) => {
      y -= 4;
      facts(b.rows);
    },
    finding: (b: Extract<DocBlock, { kind: "finding" }>) => {
      ensure(150); // keep a finding's heading with its first lines
      y -= 14;
      lines(b.title, "F2", 11, { leading: 15 });
      lines(b.meta, "F1", 8.5, { color: GREY, leading: 12 });
      y -= 2;
      facts(b.rows, 120);
      for (const p of b.paragraphs) {
        y -= 3;
        lines(p, "F1", 10);
      }
      y -= 8;
      rule();
    },
  };
  // A heading moves to the next page with the start of what follows it (a finding needs more room).
  let keepWithNext = 60;
  doc.blocks.forEach((block, i) => {
    const next = doc.blocks[i + 1];
    keepWithNext = next?.kind === "finding" ? 210 : next?.kind === "facts" ? 110 : 70;
    (render[block.kind] as (b: DocBlock) => void)(block);
  });

  // Footer on every page: what this is, and page n of N.
  pages.forEach((pageOps, i) => {
    const label = `${doc.footer} · Page ${i + 1} of ${pages.length}`;
    pageOps.push(`${LINE} RG 0.6 w ${PAGE.margin} ${PAGE.margin - 8} m ${(PAGE.width - PAGE.margin).toFixed(2)} ${PAGE.margin - 8} l S`);
    pageOps.push(`BT ${GREY} rg /F1 7.5 Tf ${PAGE.margin} ${PAGE.margin - 22} Td ${pdfString(label)} Tj ET`);
  });

  return assemble(pages, doc.title);
}

/** Writes the PDF objects, the cross-reference table and the trailer. */
function assemble(pages: string[][], title: string): Buffer {
  const objects: (string | Buffer)[] = [];
  const add = (body: string | Buffer) => objects.push(body);
  // 1 catalog, 2 pages, 3 regular font, 4 bold font, 5 info, then a page and a content stream per page.
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const pageIds = pages.map((_, i) => 6 + i * 2);
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  add(`<< /Title ${pdfString(title)} /Producer (Property Intelligence) >>`);
  for (const [i, ops] of pages.entries()) {
    const content = Buffer.from(ops.join("\n"), "latin1");
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`);
    add(Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, "latin1"), content, Buffer.from("\nendstream", "latin1")]));
  }

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let offset = chunks[0]!.length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(offset);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), typeof body === "string" ? Buffer.from(body, "latin1") : body, Buffer.from("\nendobj\n", "latin1")]);
    chunks.push(chunk);
    offset += chunk.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n", ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${offset}\n%%EOF\n`, "latin1"));
  return Buffer.concat(chunks);
}
