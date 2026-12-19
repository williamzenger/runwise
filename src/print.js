import { cargoLabel, requirements } from "./fleet.js";
import { formatTime } from "./utils.js";

// Use exact A4 points so printer margins and browser chrome cannot reflow a stop.
export async function runPdf({ title, driver, day, base, start, now, km, stops, breaks = [] }) {
  const { PDFDocument, StandardFonts, rgb, PageSizes } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle("Runwise · " + title + " · " + day);
  const regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.09, 0.14, 0.22),
    blue = rgb(0.1, 0.32, 0.75),
    muted = rgb(0.28, 0.34, 0.43),
    rule = rgb(0.78, 0.82, 0.88);
  const entries = stops.flat();
  const [width, height] = PageSizes.A4,
    pages = Math.max(1, Math.ceil(entries.length / 50));
  const chars = new Set(regular.getCharacterSet());
  for (let pageNo = 0; pageNo < pages; pageNo++) {
    const page = doc.addPage(PageSizes.A4);
    const rows = entries.slice(pageNo * 50, pageNo * 50 + 50);
    const pitch = Math.min(22, 696 / Math.max(1, rows.length)),
      size = Math.min(10, pitch * 0.62);
    const text = (value, x, y, sz, w, font = regular, color = ink) => {
      const s = String(value)
        .replace(/[\r\n\t]+/g, " ")
        .trim();
      if (!s) return;
      if ([...s].some((c) => !chars.has(c.codePointAt(0))) && typeof document !== "undefined") {
        // Keep names outside the standard PDF encoding legible using local system fonts.
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d");
        ctx.font = "56px sans-serif";
        canvas.width = Math.ceil(ctx.measureText(s).width) + 4;
        canvas.height = 80;
        ctx.font = "56px sans-serif";
        ctx.fillText(s, 2, 60);
        const scale = Math.min(sz / 56, w / canvas.width);
        images.push(
          doc.embedPng(canvas.toDataURL()).then((image) =>
            page.drawImage(image, {
              x,
              y: y - 20 * scale,
              width: canvas.width * scale,
              height: 80 * scale,
            }),
          ),
        );
        return;
      }
      const safe = [...s].map((c) => (chars.has(c.codePointAt(0)) ? c : "?")).join("");
      const actual = Math.min(sz, w / font.widthOfTextAtSize(safe, 1));
      page.drawText(safe, { x, y, size: actual, font, color });
    };
    const images = [];
    const line = (y) =>
      page.drawLine({
        start: { x: 23, y },
        end: { x: width - 23, y },
        color: rule,
        thickness: 0.42,
      });
    text("Runwise", 23, height - 39, 17, 90, bold, blue);
    text(title, 118, height - 38, 13, 247, bold);
    text(day, 383, height - 37, 10, 125, bold);
    text("Page " + (pageNo + 1) + " / " + pages, 520, height - 37, 9, 54, regular, muted);
    text(driver + "   /   " + base, 23, height - 59, 10, 235, bold);
    text(
      stops.length +
        " stops    /    " +
        km +
        " km    /    Depart " +
        formatTime(start) +
        "    /    Return " +
        formatTime(now),
      270,
      height - 59,
      10,
      300,
      bold,
    );
    page.drawRectangle({
      x: 23,
      y: height - 89,
      width: width - 46,
      height: 19,
      color: rgb(0.91, 0.94, 0.99),
    });
    for (const [label, x] of [
      ["Connote", 27],
      ["TASK", 94],
      ["ADDRESS  /  SUBURB", 126],
      ["FREIGHT", 305],
      ["SPECIAL REQUIREMENTS", 404],
    ])
      text(label, x, height - 83, 8, 170, bold, blue);
    rows.forEach((o, i) => {
      const mid = height - 89 - (i + 0.5) * pitch,
        y = mid - size * 0.34,
        g = [o],
        pickup = o.kind === "Pickup";
      const cargo = cargoLabel(g);
      const req = requirements(g);
      const special = [
        req,
        (o.start || o.end) && "Time window",
        (o.note || o.siteInstructions) && "Instructions",
      ]
        .filter(Boolean)
        .join(" · ");
      if (i % 2)
        page.drawRectangle({
          x: 23,
          y: mid - pitch / 2,
          width: 549,
          height: pitch - 0.4,
          color: rgb(0.96, 0.97, 0.99),
        });
      text(o.id, 27, y, size, 63, bold);
      text(pickup ? "PICK" : "DEL", 94, y, size - 0.5, 28, bold, pickup ? blue : muted);
      text(o.addr + ", " + o.sub + (o.postcode ? " " + o.postcode : ""), 126, y, size, 174);
      text(cargo, 305, y, size - 0.35, 94, bold);
      text(special || "–", 404, y, size - 0.4, 165, bold, special ? blue : muted);
      line(mid - pitch / 2);
    });
    text(
      "Check the digital run sheet for delivery windows, contacts and full instructions.",
      23,
      32,
      8,
      545,
      regular,
      muted,
    );
    if (breaks.length)
      text(
        "Planned breaks    " +
          breaks
            .map(
              (b) =>
                b.kind +
                " " +
                formatTime(b.at) +
                " - " +
                formatTime(b.at + b.minutes) +
                " (" +
                b.minutes +
                " min)",
            )
            .join("    /    "),
        23,
        20,
        8,
        545,
        bold,
        blue,
      );
    await Promise.all(images);
  }
  return doc.save();
}
