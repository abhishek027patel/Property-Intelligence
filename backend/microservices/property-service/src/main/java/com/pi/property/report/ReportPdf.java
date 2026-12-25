package com.pi.property.report;

import com.pi.property.report.ReportDocument.Block;
import com.pi.property.report.ReportDocument.Bullets;
import com.pi.property.report.ReportDocument.Facts;
import com.pi.property.report.ReportDocument.Finding;
import com.pi.property.report.ReportDocument.Heading;
import com.pi.property.report.ReportDocument.Notice;
import com.pi.property.report.ReportDocument.Paragraph;
import com.pi.property.report.ReportDocument.Row;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * A small PDF writer for the report (A4, Helvetica): a port of backend/monolith/src/platform/pdf.ts that writes the same bytes
 * (packages/domain/test/vectors/report-document.json has the checksum). Only the fonts every reader has, so nothing is
 * embedded; the rupee sign is written "INR " and characters outside Windows-1252 become "?".
 */
public final class ReportPdf {
  private static final double WIDTH = 595.28, HEIGHT = 841.89, MARGIN = 56, CONTENT = WIDTH - MARGIN * 2;
  private static final Pattern RUPEE = Pattern.compile("₹\\s?", Pattern.UNICODE_CHARACTER_CLASS), SPACE = Pattern.compile("\\s+", Pattern.UNICODE_CHARACTER_CLASS);

  /** Glyph widths (1/1000 em) of characters 32 to 126, from the Adobe metrics of Helvetica and Helvetica-Bold. */
  private static final int[] REGULAR = {
      278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278,
      278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
      667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
      556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
  };
  private static final int[] BOLD = {
      278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333,
      333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722,
      667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611,
      611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
  };
  /** Windows-1252 position and widths (regular, bold) of the typographic characters a report uses. */
  private static final Map<Integer, int[]> EXTRA = Map.of(
      (int) '–', new int[] {0x96, 556, 556}, (int) '—', new int[] {0x97, 1000, 1000}, (int) '‘', new int[] {0x91, 222, 278},
      (int) '’', new int[] {0x92, 222, 278}, (int) '“', new int[] {0x93, 333, 500}, (int) '”', new int[] {0x94, 333, 500},
      (int) '•', new int[] {0x95, 350, 350}, (int) '·', new int[] {0xb7, 278, 278}, (int) '…', new int[] {0x85, 1000, 1000});

  private static final String GREY = "0.45 0.45 0.48", INK = "0.08 0.08 0.09", LINE = "0.82 0.82 0.84";
  private static final String ACCENT = "0.23 0.51 0.96"; // the platform blue #3B82F6

  private final List<List<String>> pages = new ArrayList<>();
  private List<String> ops;
  private double y;
  /** A heading moves to the next page with the start of what follows it (a finding needs more room). */
  private double keepWithNext;

  private ReportPdf() {}

  public static byte[] render(ReportDocument doc) {
    return new ReportPdf().layOut(doc);
  }

  private byte[] layOut(ReportDocument doc) {
    newPage();
    y -= 6;
    text(doc.title().toUpperCase(Locale.ROOT), MARGIN, true, 9, ACCENT);
    lines(doc.subtitle(), true, 18, INK, 24);
    y -= 10;
    rule(INK);
    y -= 6;
    List<Block> blocks = doc.blocks();
    for (int i = 0; i < blocks.size(); i++) {
      Block next = i + 1 < blocks.size() ? blocks.get(i + 1) : null;
      keepWithNext = next instanceof Finding ? 210 : next instanceof Facts ? 110 : 70;
      draw(blocks.get(i));
    }
    for (int i = 0; i < pages.size(); i++) {
      String label = doc.footer() + " · Page " + (i + 1) + " of " + pages.size();
      pages.get(i).add(LINE + " RG 0.6 w 56 48 m " + fixed(WIDTH - MARGIN) + " 48 l S");
      pages.get(i).add("BT " + GREY + " rg /F1 7.5 Tf 56 34 Td " + string(label) + " Tj ET");
    }
    return assemble(doc.title());
  }

  private void draw(Block block) {
    switch (block) {
      case Notice b -> {
        List<String> wrapped = wrap(b.text(), true, 10, CONTENT - 20);
        double h = wrapped.size() * 14 + 14;
        ensure(h + 8);
        y -= 8;
        ops.add("0.98 0.93 0.88 rg 56 " + fixed(y - h) + " " + fixed(CONTENT) + " " + fixed(h) + " re f");
        y -= 4;
        for (String l : wrapped) {
          y -= 14;
          text(l, MARGIN + 10, true, 10, "0.6 0.25 0.05");
        }
        y -= 10;
      }
      case Heading b -> {
        ensure(keepWithNext);
        y -= 18;
        lines(b.text(), true, 12.5, INK, 16);
        y -= 5;
        rule(LINE);
      }
      case Paragraph b -> {
        y -= 4;
        double size = b.muted() ? 9 : 10;
        lines(b.text(), false, size, b.muted() ? GREY : INK, size * 1.45);
      }
      case Bullets b -> {
        y -= 2;
        for (String item : b.items()) {
          boolean first = true;
          for (String l : wrap(item, false, 10, CONTENT - 14)) {
            ensure(14.5);
            y -= 14.5;
            if (first) text("•", MARGIN + 2, false, 10, ACCENT);
            text(l, MARGIN + 14, false, 10, INK);
            first = false;
          }
        }
      }
      case Facts b -> {
        y -= 4;
        facts(b.rows(), 130);
      }
      case Finding b -> {
        ensure(150); // keep a finding's heading with its first lines
        y -= 14;
        lines(b.title(), true, 11, INK, 15);
        lines(b.meta(), false, 8.5, GREY, 12);
        y -= 2;
        facts(b.rows(), 120);
        for (String p : b.paragraphs()) {
          y -= 3;
          lines(p, false, 10, INK, 10 * 1.45);
        }
        y -= 8;
        rule(LINE);
      }
    }
  }

  private void newPage() {
    ops = new ArrayList<>();
    pages.add(ops);
    y = HEIGHT - MARGIN;
  }

  private void ensure(double height) {
    if (y - height < MARGIN + 24) newPage();
  }

  private void text(String line, double x, boolean bold, double size, String color) {
    ops.add("BT " + color + " rg /" + (bold ? "F2" : "F1") + " " + plain(size) + " Tf " + fixed(x) + " " + fixed(y) + " Td " + string(line) + " Tj ET");
  }

  private void lines(String content, boolean bold, double size, String color, double leading) {
    for (String line : wrap(content, bold, size, CONTENT)) {
      ensure(leading);
      y -= leading;
      text(line, MARGIN, bold, size, color);
    }
  }

  private void rule(String color) {
    ops.add(color + " RG 0.6 w 56 " + fixed(y) + " m " + fixed(WIDTH - MARGIN) + " " + fixed(y) + " l S");
  }

  private void facts(List<Row> rows, double labelWidth) {
    for (Row row : rows) {
      List<String> value = wrap(row.value(), false, 9.5, CONTENT - labelWidth);
      ensure(value.size() * 13.5 + 4);
      y -= 13.5;
      text(row.label(), MARGIN, true, 9.5, GREY);
      for (int i = 0; i < value.size(); i++) {
        if (i > 0) y -= 13.5;
        text(value.get(i), MARGIN + labelWidth, false, 9.5, INK);
      }
      y -= 3;
    }
  }

  /** The objects, the cross-reference table and the trailer. */
  private byte[] assemble(String title) {
    List<String> objects = new ArrayList<>();
    // 1 catalog, 2 pages, 3 regular font, 4 bold font, 5 info, then a page and a content stream per page.
    objects.add("<< /Type /Catalog /Pages 2 0 R >>");
    objects.add("<< /Type /Pages /Kids [" + IntStream.range(0, pages.size()).mapToObj(i -> (6 + i * 2) + " 0 R").collect(Collectors.joining(" "))
        + "] /Count " + pages.size() + " >>");
    objects.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    objects.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    objects.add("<< /Title " + string(title) + " /Producer (Property Intelligence) >>");
    for (int i = 0; i < pages.size(); i++) {
      String content = String.join("\n", pages.get(i));
      objects.add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (7 + i * 2) + " 0 R >>");
      objects.add("<< /Length " + content.length() + " >>\nstream\n" + content + "\nendstream");
    }
    // Everything is one byte per character: text outside ASCII is written as octal escapes.
    StringBuilder out = new StringBuilder("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"), xref = new StringBuilder("xref\n0 " + (objects.size() + 1) + "\n0000000000 65535 f \n");
    for (int i = 0; i < objects.size(); i++) {
      xref.append(String.format(Locale.ROOT, "%010d 00000 n \n", out.length()));
      out.append(i + 1).append(" 0 obj\n").append(objects.get(i)).append("\nendobj\n");
    }
    int start = out.length();
    out.append(xref).append("trailer\n<< /Size ").append(objects.size() + 1).append(" /Root 1 0 R /Info 5 0 R >>\nstartxref\n").append(start).append("\n%%EOF\n");
    return out.toString().getBytes(StandardCharsets.ISO_8859_1);
  }

  private static String spelt(String text) {
    return RUPEE.matcher(text).replaceAll("INR ");
  }

  private static String string(String text) {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    spelt(text).codePoints().map(c -> EXTRA.containsKey(c) ? EXTRA.get(c)[0] : (c >= 32 && c <= 126) || (c >= 0xa0 && c <= 0xff) ? c : 63).forEach(bytes::write);
    StringBuilder out = new StringBuilder("(");
    for (byte b : bytes.toByteArray()) {
      int c = b & 0xff;
      if (c == '(' || c == ')' || c == '\\') out.append('\\').append((char) c);
      else if (c > 126) out.append(String.format(Locale.ROOT, "\\%03o", c));
      else out.append((char) c);
    }
    return out.append(')').toString();
  }

  private static double width(String text, boolean bold, double size) {
    double w = 0;
    for (int c : spelt(text).codePoints().toArray()) {
      int[] extra = EXTRA.get(c);
      w += extra != null ? extra[bold ? 2 : 1] : c >= 32 && c <= 126 ? (bold ? BOLD : REGULAR)[c - 32] : 556;
    }
    return w * size / 1000;
  }

  /** Lines no wider than {@code width}. Long words are kept whole. */
  static List<String> wrap(String text, boolean bold, double size, double width) {
    List<String> lines = new ArrayList<>();
    for (String paragraph : text.split("\n", -1)) {
      String line = "";
      for (String word : SPACE.split(paragraph)) {
        if (word.isEmpty()) continue;
        String next = line.isEmpty() ? word : line + " " + word;
        if (width(next, bold, size) <= width || line.isEmpty()) line = next;
        else {
          lines.add(line);
          line = word;
        }
      }
      lines.add(line);
    }
    return lines;
  }

  private static String fixed(double n) {
    return new BigDecimal(n).setScale(2, RoundingMode.HALF_UP).toPlainString();
  }

  private static String plain(double n) {
    return n == Math.rint(n) ? String.valueOf((long) n) : String.valueOf(n);
  }
}
