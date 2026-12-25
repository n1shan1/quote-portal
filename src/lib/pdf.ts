/** A small PDF writer: two built-in fonts, text, lines and shapes. Enough for a quote, without a library. */

const REGULAR = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
const BOLD = "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584".split(" ").map(Number);
// The characters where Windows-1252 differs from Latin-1.
const EXTRA: Record<string, number> = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };

const code = (char: string): number | null => {
  const at = char.codePointAt(0)!;
  return (at >= 32 && at < 127) || (at >= 160 && at < 256) ? at : EXTRA[char] ?? null;
};
/** The built-in fonts know Western European letters. Others lose their accent, or become a question mark. */
function bytes(text: string): number[] {
  return [...text.normalize("NFC")].map((char) => code(char) ?? code(char.normalize("NFD")[0]) ?? 63);
}
export const printable = (text: string) => [...text.normalize("NFC")].every((char) => code(char) !== null);

export type Font = "regular" | "bold";
export function width(text: string, size: number, font: Font = "regular"): number {
  const table = font === "bold" ? BOLD : REGULAR;
  return ([...text.normalize("NFC")].reduce((sum, char) => sum + (table[(char.normalize("NFD").codePointAt(0) ?? 0) - 32] ?? 556), 0) * size) / 1000;
}

export function wrap(text: string, size: number, room: number, font: Font = "regular"): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (line && width(`${line} ${word}`, size, font) > room) { lines.push(line); line = ""; }
    // A word that is longer than a line is cut.
    while (width(word, size, font) > room) {
      let end = word.length - 1;
      while (end > 1 && width(word.slice(0, end), size, font) > room) end--;
      lines.push(word.slice(0, end));
      word = word.slice(end);
    }
    line = line ? `${line} ${word}` : word;
  }
  return line ? [...lines, line] : lines;
}

export const PAGE = { width: 612, height: 792, margin: 54 };
const n = (value: number) => String(Math.round(value * 100) / 100);
const rgb = (hex: string) => [1, 3, 5].map((at) => n(parseInt(hex.slice(at, at + 2), 16) / 255)).join(" ");

/** Positions count from the top left corner, in points. */
export class Pdf {
  private pages: string[][] = [[]];
  constructor(private title: string) {}
  private get out() { return this.pages.at(-1)!; }
  page() { this.pages.push([]); }
  text(text: string, x: number, y: number, { size = 10, font = "regular", color = "#0c2f2a", right = false }: { size?: number; font?: Font; color?: string; right?: boolean } = {}) {
    const hex = bytes(text).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    this.out.push(`BT /${font === "bold" ? "B" : "R"} ${size} Tf ${rgb(color)} rg ${n(right ? x - width(text, size, font) : x)} ${n(PAGE.height - y)} Td <${hex}> Tj ET`);
  }
  shape(points: [number, number][], color: string) {
    this.out.push(`${rgb(color)} rg ${points.map(([x, y], at) => `${n(x)} ${n(PAGE.height - y)} ${at ? "l" : "m"}`).join(" ")} h f`);
  }
  rule(x: number, y: number, to: number, color = "#b9cfc8", thick = 0.75) {
    this.out.push(`${rgb(color)} RG ${thick} w ${n(x)} ${n(PAGE.height - y)} m ${n(to)} ${n(PAGE.height - y)} l S`);
  }
  /** Runs once at the end, when the number of pages is known. */
  footer(draw: (page: number, pages: number) => void) {
    const all = this.pages;
    all.forEach((page, at) => { this.pages = [page]; draw(at + 1, all.length); });
    this.pages = all;
  }
  bytes(): Uint8Array<ArrayBuffer> {
    const first = 6, count = this.pages.length;
    const title = `<feff${[...Buffer.from(this.title, "utf16le").swap16()].map((byte) => byte.toString(16).padStart(2, "0")).join("")}>`;
    const objects = [
      `<< /Type /Catalog /Pages 2 0 R /Lang (en-US) /ViewerPreferences << /DisplayDocTitle true >> >>`,
      `<< /Type /Pages /Count ${count} /Kids [${this.pages.map((_, at) => `${first + at * 2} 0 R`).join(" ")}] >>`,
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`,
      `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`,
      `<< /Title ${title} >>`,
      ...this.pages.flatMap((page, at) => {
        const stream = page.join("\n");
        return [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> /Contents ${first + at * 2 + 1} 0 R >>`,
          `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
        ];
      }),
    ];
    let body = "%PDF-1.7\n";
    const starts = objects.map((object, at) => { const start = body.length; body += `${at + 1} 0 obj\n${object}\nendobj\n`; return start; });
    const table = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${table}\n%%EOF\n`;
    return new Uint8Array(Buffer.from(body, "latin1"));
  }
}
