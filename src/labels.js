import { types, requirements } from "./fleet.js";
const join = (...parts) => parts.filter(Boolean).join(" ");
function address(site) {
  return [site.addr, join(site.sub?.toUpperCase(), site.state, site.postcode)]
    .filter(Boolean)
    .join(", ");
}
export async function labelPdf(o, day, { company, depot = {}, preference } = {}) {
  const total = o.items.reduce((n, i) => n + i.q, 0);
  if (total > 500) throw Error("Maximum 500 labels per PDF.");
  if (!/^[ -~]+$/.test(o.id)) throw Error("This connote cannot be encoded as Code 128.");
  const [{ default: barcode }, { PDFDocument, StandardFonts, rgb }] = await Promise.all([
    import("jsbarcode"),
    import("pdf-lib"),
  ]);
  const doc = await PDFDocument.create(),
    regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const latin = new Set(regular.getCharacterSet());
  const encoded = {};
  barcode(encoded, o.id, { format: "CODE128", displayValue: false });
  const bits = encoded.encodings.map((e) => e.data).join("");
  // Ten modules of clear space on each side. Vector bars stay crisp on thermal stock.
  const module = Math.min(1.5, 258 / (bits.length + 20));
  const W = (100 * 72) / 25.4,
    H = (150 * 72) / 25.4,
    black = rgb(0, 0, 0),
    white = rgb(1, 1, 1);
  const pickup = o.kind === "Pickup";
  const notes = [requirements([o]), o.note, preference].filter(Boolean).join(" / ");
  const images = new Map();
  let n = 0;
  for (const item of o.items)
    for (let j = 0; j < item.q; j++) {
      const page = doc.addPage([W, H]);
      page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: white });
      const rect = (x, y, width, height) =>
        page.drawRectangle({ x, y: H - y - height, width, height, color: black });
      const rule = (y) => rect(13, y, W - 26, 0.9);
      async function text(
        value,
        x,
        baseline,
        size,
        width,
        font = regular,
        align = "left",
        color = black,
      ) {
        const s = String(value || "")
          .trim()
          .replace(/\s+/g, " ");
        if (!s) return;
        const aligned = (w) =>
          align === "right" ? x + width - w : align === "center" ? x + (width - w) / 2 : x;
        if ([...s].some((c) => !latin.has(c.codePointAt(0)))) {
          const key = s + font.name;
          if (!images.has(key)) {
            const canvas = document.createElement("canvas"),
              ctx = canvas.getContext("2d");
            const face = (font === bold ? "bold " : "") + "64px sans-serif";
            ctx.font = face;
            canvas.width = Math.min(12000, Math.ceil(ctx.measureText(s).width) + 6);
            canvas.height = 92;
            ctx.font = face;
            ctx.fillText(s, 2, 68, canvas.width - 4);
            images.set(key, await doc.embedPng(canvas.toDataURL()));
          }
          const image = images.get(key),
            scale = Math.min(size / 64, width / image.width);
          page.drawImage(image, {
            x: aligned(image.width * scale),
            y: H - baseline - 24 * scale,
            width: image.width * scale,
            height: image.height * scale,
          });
          return;
        }
        const actual = Math.min(size, width / font.widthOfTextAtSize(s, 1));
        page.drawText(s, {
          x: aligned(font.widthOfTextAtSize(s, actual)),
          y: H - baseline,
          size: actual,
          font,
          color,
        });
      }
      rect(13, 13, 86, 21);
      await text(pickup ? "PICK UP AT" : "SHIP TO", 13, 27, 11, 86, bold, "center", white);
      await text("PIECE   " + ++n + " / " + total, 105, 27, 12, W - 118, bold, "right");
      await text(o.sub.toUpperCase(), 13, 64, 27, W - 26, bold);
      await text(join(o.state, o.postcode), 13, 85, 17, W - 26, bold);
      await text(o.name, 13, 108, 14, W - 26, bold);
      await text(o.addr, 13, 126, 13, W - 26);
      await text(join(o.person, o.phone && "  /  " + o.phone), 13, 142, 10, W - 26);
      rule(153);
      await text(pickup ? "RETURN TO" : "FROM", 13, 168, 8, 52, bold);
      await text(company || "Depot", 70, 168, 10, W - 83, bold);
      await text(address(depot), 70, 182, 9, W - 83);
      rule(193);
      const cols = [
        [13, 77, "FREIGHT", types[item.type]],
        [98, 57, "WEIGHT", item.kg + " kg"],
        [163, W - 176, "DIMENSIONS", [item.l, item.w, item.h].join(" × ") + " cm"],
      ];
      for (const [x, w, label, value] of cols) {
        await text(label, x, 208, 8, w, bold);
        await text(value, x, 225, 11, w, bold);
      }
      rule(236);
      await text("HANDLING", 13, 251, 8, 75, bold);
      await text(day.split("-").reverse().join("/"), 115, 251, 9, W - 128, bold, "right");
      const words = notes.match(/.{1,45}(?:\s|$)|.{45}/gu) || [];
      await text(words[0] || "No special instructions", 13, 268, 11, W - 26, bold);
      await text(
        words.length > 2 ? "See digital run sheet for full instructions" : words[1],
        13,
        282,
        10,
        W - 26,
      );
      rule(293);
      for (const match of bits.matchAll(/1+/g))
        rect(
          (W - bits.length * module) / 2 + match.index * module,
          308,
          match[0].length * module,
          65,
        );
      await text(o.id, 13, 393, 15, W - 26, bold, "center");
      await text("CONNOTE", 13, 407, 8, W - 26, bold, "center");
    }
  return doc.save();
}
