// parse-mbus.js
// Full M-Bus telegram DIF/DIFE/VIF/VIFE parser with raw value decoding

const packetHex = `
68ECEC6808007281131920A9090507170000000513A4118D4C854013C5727C4685804013C0098D4C85C04013A4118D
4C8580804013C5727C4685C0804013C0098D4C057C145D732F6D6D5B20797469636F6C65762D776F6C66DDAE9142053C
06CCE3440DFD110A3930303030323142303204260C5A000004A618871D000001FD1700046D0E157208057C026841E588
C440457C02684100008C42007C01255B0005FD6D0F1C504502FD17000004FD611100000004964E3B005C0A04964F3B00
5C0A04965E000000008407FD6198BA1B00C407FD61000000008408FD61F7AD1B00C408FD61010000008408A618861D0000
2816
`.replace(/\s+/g, ""); // remove spaces/newlines

const buf = Buffer.from(packetHex, "hex");

// --- DIF Type definitions (lengths in bytes) ---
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

// --- Helper: convert buffer to readable hex string ---
function toHex(b) {
  return [...b]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join(" ")
    .toUpperCase();
}

// --- Helper: decode BCD or integer values ---
function decodeValue(dataBuf, difType) {
  if (!dataBuf || dataBuf.length === 0) return null;

  switch (difType) {
    case "8-bit integer":
      return dataBuf.readInt8(0);
    case "16-bit integer":
      return dataBuf.readInt16LE(0);
    case "24-bit integer":
      return dataBuf[0] + (dataBuf[1] << 8) + (dataBuf[2] << 16);
    case "32-bit integer":
      return dataBuf.readInt32LE(0);
    case "32-bit real":
      return dataBuf.readFloatLE(0);
    case "48-bit integer":
    case "64-bit integer": {
      try {
        return dataBuf.readBigInt64LE
          ? Number(dataBuf.readBigInt64LE(0))
          : toHex(dataBuf);
      } catch (error) {
        console.error(error);
        return toHex(dataBuf);
      }
    }
    default:
      return toHex(dataBuf);
  }
}

// --- Parse DIF/DIFE/VIF/VIFE Records ---
function parseMbusFrame(buffer) {
  const records = [];
  let i = 0;

  // Skip M-Bus header (first 9 bytes: 68 LL LL 68 C A CI)
  if (buffer[0] === 0x68 && buffer[3] === 0x68) {
    i = 9;
  }

  while (i < buffer.length - 2) {
    // stop before checksum + 0x16
    const dif = buffer[i];
    if (dif === undefined || dif === 0x16) break;

    let difeList = [];
    let vifList = [];
    let difType = DIF_TYPES[dif & 0x0f];
    let len = difType ? difType.len : 0;

    // Handle DIFE (bit 7 == 1 means there is another DIFE)
    let cursor = i + 1;
    while (cursor < buffer.length && (buffer[cursor - 1] & 0x80) !== 0) {
      difeList.push(buffer[cursor]);
      cursor++;
    }

    // Now read VIF
    const vif = buffer[cursor];
    cursor++;
    vifList.push(vif);

    // Handle VIFE (bit 7 == 1)
    while (cursor < buffer.length && (buffer[cursor - 1] & 0x80) !== 0) {
      vifList.push(buffer[cursor]);
      cursor++;
    }

    // If VIF == 0xFD → manufacturer specific
    let isManufacturerSpecific = vif === 0xfd;

    // Read data bytes
    const dataStart = cursor;
    const dataEnd = cursor + (len > 0 ? len : 0);
    const data = buffer.slice(dataStart, dataEnd);
    const rawVal = decodeValue(data, difType ? difType.name : "Unknown");

    records.push({
      offset: i,
      DIF: "0x" + dif.toString(16).toUpperCase(),
      DIFE:
        difeList.map((x) => "0x" + x.toString(16).toUpperCase()).join(", ") ||
        "",
      VIF: "0x" + vif.toString(16).toUpperCase(),
      VIFE:
        vifList
          .slice(1)
          .map((x) => "0x" + x.toString(16).toUpperCase())
          .join(", ") || "",
      Type: difType ? difType.name : "Unknown",
      ManufacturerSpecific: isManufacturerSpecific ? "Yes" : "No",
      RawData: toHex(data),
      DecodedValue: rawVal,
    });

    // Move cursor forward
    i = dataEnd;
  }

  return records;
}

// --- Run parser ---
const records = parseMbusFrame(buf);

console.log("=== M-Bus DIF/DIFE/VIF/VIFE Records ===");
console.table(records);
