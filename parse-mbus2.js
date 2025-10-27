const fs = require("fs");
const path = require("path");

// parse-mbus-safe.js
// Robust M-Bus telegram DIF/DIFE/VIF/VIFE parser with bounds checking

const packetHex = `
68ecec6808007281131920a90905079500000005133b75904c854013c5727c4685804013586d904c85c040133b75904c8580804013c5727c4685c0804013586d904c057c145d732f6d6d5b20797469636f6c65762d776f6c66ff8db842053c003615450dfd110a3930303030323142303204266d5a000004a618871d000001fd1700046d0e167608057c026841115cc540457c02684100008c42007c01255b0005fd6d8d06504502fd17000004fd611100000004964e3b005c0a04964f3b005c0a04965e000000008407fd6198ba1b00c407fd61000000008408fd61f7ad1b00c408fd61010000008408a618861d00003016
`.replace(/\s+/g, "");

const buf = Buffer.from(packetHex, "hex");

// --- DIF Type definitions ---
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
  0x0a: { name: "Variable length", len: -1 },
};

// --- Helper: hex string ---
function toHex(b) {
  return [...b]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join(" ")
    .toUpperCase();
}

// --- Helper: decode basic value safely ---
function decodeValue(dataBuf, difType) {
  try {
    if (!dataBuf || dataBuf.length === 0) return null;
    switch (difType) {
      case "8-bit integer":
        return dataBuf.readInt8(0);
      case "16-bit integer":
        return dataBuf.length >= 2 ? dataBuf.readInt16LE(0) : null;
      case "24-bit integer":
        return dataBuf.length >= 3
          ? dataBuf[0] + (dataBuf[1] << 8) + (dataBuf[2] << 16)
          : null;
      case "32-bit integer":
        return dataBuf.length >= 4 ? dataBuf.readInt32LE(0) : null;
      case "32-bit real":
        return dataBuf.length >= 4 ? dataBuf.readFloatLE(0) : null;
      case "48-bit integer":
      case "64-bit integer":
        if (dataBuf.length >= 8 && dataBuf.readBigInt64LE)
          return Number(dataBuf.readBigInt64LE(0));
        return toHex(dataBuf);
      default:
        return toHex(dataBuf);
    }
  } catch {
    return toHex(dataBuf);
  }
}

// --- Parser ---
function parseMbusFrame(buffer) {
  const records = [];
  let i = 0;

  // Skip standard M-Bus header (if present)
  if (buffer[0] === 0x68 && buffer[3] === 0x68) i = 9;

  while (i < buffer.length - 2) {
    const dif = buffer[i];
    if (dif === undefined || dif === 0x16) break;

    let difeList = [];
    let vifList = [];
    const difType = DIF_TYPES[dif & 0x0f];
    const len = difType ? difType.len : 0;

    let cursor = i + 1;

    // Collect DIFE (bit7 continuation)
    while (cursor < buffer.length && (buffer[cursor - 1] & 0x80) !== 0) {
      difeList.push(buffer[cursor]);
      cursor++;
    }

    // Get VIF
    const vif = buffer[cursor];
    if (vif === undefined) break;
    cursor++;
    vifList.push(vif);

    // Collect VIFE (bit7 continuation)
    while (cursor < buffer.length && (buffer[cursor - 1] & 0x80) !== 0) {
      vifList.push(buffer[cursor]);
      cursor++;
    }

    const isManufacturerSpecific = vif === 0xfd;

    // Compute available data length
    const remaining = buffer.length - cursor - 2; // exclude checksum and 0x16
    const dataLen =
      len > 0 && len <= remaining ? len : Math.min(len, remaining);

    const data =
      dataLen > 0 ? buffer.slice(cursor, cursor + dataLen) : Buffer.alloc(0);
    const rawVal = decodeValue(data, difType ? difType.name : "Unknown");
    if (rawVal != null) {
      records.push({
        offset: i,
        DIF: "0x" + dif.toString(16).padStart(2, "0").toUpperCase(),
        DIFE:
          difeList
            .map((x) => "0x" + x.toString(16).padStart(2, "0").toUpperCase())
            .join(", ") || "",
        VIF: "0x" + vif.toString(16).padStart(2, "0").toUpperCase(),
        VIFE:
          vifList
            .slice(1)
            .map((x) => "0x" + x.toString(16).padStart(2, "0").toUpperCase())
            .join(", ") || "",
        Type: difType ? difType.name : "Unknown",
        ManufacturerSpecific: isManufacturerSpecific ? "Yes" : "No",
        RawData: toHex(data),
        DecodedValue: rawVal,
      });
    }

    i = cursor + (dataLen > 0 ? dataLen : 0);
  }

  return records;
}

// --- Run parser ---
const records = parseMbusFrame(buf);
console.log("=== M-Bus DIF/DIFE/VIF/VIFE Records ===");
console.table(records);

let exportFile = false;
if (exportFile) {
  const outFile = path.join(__dirname, `mbus_${Date.now()}.csv`);

  let content;
  if (!records || records.length === 0) {
    content = "No M-Bus records found\n";
  } else {
    const headers = Object.keys(records[0]);

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return "";
      const s = String(val);
      // Escape double quotes by doubling them, wrap field in quotes
      return '"' + s.replace(/"/g, '""') + '"';
    };

    const headerLine = headers.map((h) => escapeCsv(h)).join(",");
    const rows = records
      .map((r) => headers.map((h) => escapeCsv(r[h])).join(","))
      .join("\n");

    content = headerLine + "\n" + rows + "\n";
  }

  fs.writeFileSync(outFile, content, "utf8");
  console.log("Exported", (records || []).length, "records to", outFile);
}
