const HEX_REGEX = /^[0-9A-F]+$/;

interface CanFrame {
  readonly canId: string;
  readonly data: Uint8Array;
}

function hexToBytes(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    const byteVal = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    out[i] = Number.isNaN(byteVal) ? 0 : byteVal & 0xff;
  }
  return out;
}

function parseCan11BitFrame(line: string): CanFrame | null {
  // 3 hex chars for 11-bit CAN ID (e.g., 7E8/7E9) + 1..8 data bytes (2..16 hex chars)
  if (line.length < 5 || line.length > 19 || line.length % 2 === 0) {
    return null;
  }
  if (!HEX_REGEX.test(line)) {
    return null;
  }
  const canId = line.slice(0, 3);
  const dataHex = line.slice(3);
  return {
    canId,
    data: hexToBytes(dataHex),
  };
}

function assembleIsoTpFrames(frames: ReadonlyArray<Uint8Array>): Uint8Array | null {
  const firstFrame = frames[0];
  if (!firstFrame || firstFrame.length === 0) {
    return null;
  }

  const firstByte = firstFrame[0];
  if (firstByte === undefined) {
    return null;
  }
  const pciType = firstByte & 0xf0;

  // 0x00: Single Frame (SF), lower nibble holds payload length (1..7)
  if (pciType === 0x00) {
    const length = firstByte & 0x0f;
    if (length <= 0 || firstFrame.length < 1 + length) {
      return null;
    }
    return firstFrame.slice(1, 1 + length);
  }

  // 0x10: First Frame (FF), 12-bit total length in [0] low nibble + [1]
  if (pciType === 0x10) {
    const secondByte = firstFrame[1];
    if (firstFrame.length < 3 || secondByte === undefined) {
      return null;
    }
    const totalLength = ((firstByte & 0x0f) << 8) | (secondByte & 0xff);
    if (totalLength <= 0 || totalLength > 4095) {
      return null;
    }

    const buffer: number[] = [];
    for (let i = 2; i < firstFrame.length; i += 1) {
      const val = firstFrame[i];
      if (val !== undefined) {
        buffer.push(val);
      }
    }

    // 0x20: Consecutive Frames (CF), sequence nibble starts at 1 and increments mod 16
    let expectedSeq = 1;
    for (let frameIdx = 1; frameIdx < frames.length; frameIdx += 1) {
      const frame = frames[frameIdx];
      if (!frame || frame.length < 2) {
        continue;
      }
      const pci = frame[0];
      if (pci === undefined || (pci & 0xf0) !== 0x20) {
        return null;
      }
      if ((pci & 0x0f) !== expectedSeq) {
        return null;
      }
      expectedSeq = (expectedSeq + 1) & 0x0f;
      for (let i = 1; i < frame.length; i += 1) {
        const val = frame[i];
        if (val !== undefined) {
          buffer.push(val);
        }
      }
    }

    if (buffer.length < totalLength) {
      return null;
    }
    return Uint8Array.from(buffer.slice(0, totalLength));
  }

  return null;
}

function assembleColonFormat(lines: ReadonlyArray<string>): Uint8Array | null {
  let declaredLength: number | null = null;
  const chunks: Uint8Array[] = [];

  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) {
      if (line.length >= 2 && line.length <= 4 && HEX_REGEX.test(line)) {
        const parsedLen = Number.parseInt(line, 16);
        if (!Number.isNaN(parsedLen)) {
          declaredLength = parsedLen;
        }
      }
    } else {
      const seqPart = line.slice(0, colonIdx);
      if (seqPart.length === 0 || Number.isNaN(Number.parseInt(seqPart, 16))) {
        continue;
      }
      const hexPart = line.slice(colonIdx + 1);
      if (hexPart.length >= 2 && hexPart.length % 2 === 0 && HEX_REGEX.test(hexPart)) {
        chunks.push(hexToBytes(hexPart));
      }
    }
  }

  if (chunks.length === 0) {
    return null;
  }

  const combined: number[] = [];
  for (const chunk of chunks) {
    for (const byteVal of chunk) {
      combined.push(byteVal);
    }
  }

  if (declaredLength !== null && combined.length < declaredLength) {
    return null;
  }
  const finalSize =
    declaredLength !== null ? Math.min(declaredLength, combined.length) : combined.length;
  if (finalSize <= 0) {
    return null;
  }
  return Uint8Array.from(combined.slice(0, finalSize));
}

export const IsoTpAssembler = {
  /**
   * Assembles clean OBD/UDS payload bytes (without CAN ID or ISO-TP PCI header bytes).
   * Supports 11-bit CAN frames with ATH1 (SF and MF 10 xx / 21 / 22),
   * ELM327 colon-formatted multi-frame responses (0: / 1: / 2:), and headerless hex strings.
   */
  assemble(rawResponse: string, expectedCanId: string | null = null): Uint8Array | null {
    const lines = rawResponse
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .map((line) => line.replace(/\s+/g, "").trim().toUpperCase())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      return null;
    }

    if (lines.some((line) => line.includes(":"))) {
      return assembleColonFormat(lines);
    }

    const framedLines: CanFrame[] = [];
    for (const line of lines) {
      const parsed = parseCan11BitFrame(line);
      if (parsed !== null) {
        framedLines.push(parsed);
      }
    }

    if (framedLines.length > 0) {
      const targetId = expectedCanId !== null ? expectedCanId.trim().toUpperCase() : null;
      const firstCanId = framedLines[0]?.canId;
      const matchId = targetId ?? firstCanId;
      if (matchId === undefined) {
        return null;
      }
      const selectedFrames = framedLines.filter((frame) => frame.canId === matchId);
      if (selectedFrames.length === 0) {
        return null;
      }
      return assembleIsoTpFrames(selectedFrames.map((frame) => frame.data));
    }

    const singleHex = lines[0];
    if (
      singleHex !== undefined &&
      singleHex.length >= 4 &&
      singleHex.length % 2 === 0 &&
      HEX_REGEX.test(singleHex)
    ) {
      return hexToBytes(singleHex);
    }

    return null;
  },

  /**
   * Formats payload bytes as indexed hex pairs for terminal calibration:
   * "[00]=61 [01]=02 [02]=1A ..."
   */
  formatIndexedBytes(payload: Uint8Array): string {
    const parts: string[] = [];
    for (let idx = 0; idx < payload.length; idx += 1) {
      const val = (payload[idx] ?? 0) & 0xff;
      const idxStr = String(idx).padStart(2, "0");
      const valStr = val.toString(16).toUpperCase().padStart(2, "0");
      parts.push(`[${idxStr}]=${valStr}`);
    }
    return parts.join(" ");
  },
};
