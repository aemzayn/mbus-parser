// parse-mfgdata.js

const mfgHex =
  "1C504502FD17000004FD611100000004964E3B005C0A04964F3B005C0A04965E000000008407FD6198BA1B00C407FD61000000008408FD61F7AD1B00C408FD61010000008408A618861D0000";

const buf = Buffer.from(mfgHex, "hex");

// --- Basic DIF definitions (length and type)
const DIF_TYPES = {
  0x00: { name: "No data", len: 0 },
  0x01: { name: "8-bit integer", len: 1 },
  0x02: { name: "16-bit integer", len: 2 },
  0x03: { name: "24-bit integer", len: 3 },
  0x04: { name: "32-bit integer", len: 4 },
  0x05: { name: "32-bit real", len: 4 },
  0x06: { name: "48-bit integer", len: 6 },
  0x07: { name: "64-bit integer", len: 8 },
  0x09: { name: "6-digit BCD", len: 6 },
  0x0d: { name: "Variable length", len: -1 },
};

// --- Helper: convert bytes to uppercase hex string
const toHex = (b) =>
  [...b]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

/**
 * Parse one full M-Bus record (DIF/DIFE/VIF/VIFE/Data)
 */
function parseRecord(buf, offset) {
  let i = offset;
  const start = i;
  if (i >= buf.length) return null;

  // ---- DIF ----
  const dif = buf[i++];
  const difes = [];

  // ---- Read DIFEs if bit7 is set ----
  let current = dif;
  while (current & 0x80) {
    const dife = buf[i++];
    difes.push(dife);
    current = dife;
    if (!(dife & 0x80)) break; // stop if next bit7 is 0
  }

  if (i >= buf.length) return null;

  // ---- VIF ----
  const vif = buf[i++];
  const vifes = [];

  // ---- Read VIFEs if bit7 is set ----
  current = vif;
  while (current & 0x80) {
    const vife = buf[i++];
    vifes.push(vife);
    current = vife;
    if (!(vife & 0x80)) break;
  }

  if (i >= buf.length) return null;

  // ---- Determine length ----
  const difType = DIF_TYPES[dif & 0x0f];
  const len = difType ? difType.len : 0;

  // ---- Extract data ----
  const data = buf.slice(i, i + (len > 0 ? len : 0));
  i += len > 0 ? len : 0;

  return {
    next: i,
    offset: start,
    DIF: dif,
    DIFE: difes,
    VIF: vif,
    VIFE: vifes,
    Type: difType ? difType.name : "Unknown",
    Data: data,
  };
}

/**
 * Parse the full manufacturer data buffer
 */
function parseMfgData(buffer) {
  const records = [];
  let offset = 0;

  while (offset < buffer.length) {
    const rec = parseRecord(buffer, offset);
    if (!rec) break;

    records.push({
      Offset: rec.offset,
      DIF: "0x" + rec.DIF.toString(16).padStart(2, "0"),
      DIFE: rec.DIFE.map((b) => "0x" + b.toString(16).padStart(2, "0")),
      VIF: "0x" + rec.VIF.toString(16).padStart(2, "0"),
      VIFE: rec.VIFE.map((b) => "0x" + b.toString(16).padStart(2, "0")),
      Type: rec.Type,
      Data: toHex(rec.Data),
    });

    offset = rec.next;
  }

  return records;
}

// ---- Run it ----
const records = parseMfgData(buf);

console.log("=== Manufacturer DIF/VIF/DIFE/VIFE Records ===");
console.table(records);
