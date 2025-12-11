// Stroke File Parser
// Based on tuhi's protocol.py StrokeFile implementation
import logger from './logger.js';
import {Buffer} from 'node:buffer';

const MAGIC_ID_SPARK = 0x74_62_38_62; // 'b8bt'
const MAGIC_ID_INTUOS = 0x65_69_82_67; // 'gieb'

class StrokeParser {
  constructor() {
    // Device dimensions (Spark/Slate defaults)
    this.width = 21_000;
    this.height = 14_800;
    this.pressure = 1023;
    this.pointSize = 10;
  }

  buildDrawingFromPaths(paths, fallbackTimestamp) {
    const drawingTimestamp = fallbackTimestamp ||
      Math.floor((paths.find(p => p.timestamp)?.timestamp || Date.now()) / 1000);

    const scaledStrokes = [];
    let maxX = 0;
    let maxY = 0;

    for (const path of paths) {
      const stroke = [];
      for (const point of path.points) {
        if (!point.valid || point.x === 0xFF_FF || point.y === 0xFF_FF) continue;
        const xRaw = point.x;
        const yRaw = point.y;
        maxX = Math.max(maxX, xRaw);
        maxY = Math.max(maxY, yRaw);
        stroke.push({
          p: Math.max(0, Math.min(0xFF_FF, Math.floor((point.p * 0x1_00_00) / this.pressure))),
          x: xRaw * this.pointSize,
          y: yRaw * this.pointSize
        });
      }
      if (stroke.length > 0) {
        scaledStrokes.push(stroke);
      }
    }

    if (scaledStrokes.length === 0) {
      return null;
    }

    const width = Math.max(maxX || this.width, this.width) * this.pointSize;
    const height = Math.max(maxY || this.height, this.height) * this.pointSize;

    return {
      dimensions: [width, height],
      strokes: scaledStrokes,
      timestamp: drawingTimestamp
    };
  }
  
  countBits(byte) {
    let count = 0;
    for (let index = 0; index < 8; index++) {
      if (byte & (1 << index)) count++;
    }
    return count;
  }
  
  ensureByteArray(data) {
    if (!data) return null;
    if (Array.isArray(data)) {
      return [...data];
    }
    if (Buffer.isBuffer(data)) {
      return [...data];
    }
    return [...Buffer.from(data)];
  }
  
  getLostPointSize(data) {
    const header = data[0] || 0;
    const nbytes = this.countBits(header);
    return 1 + nbytes;
  }

  getMaskSize(mask) {
    if (mask === 0) return 0;
    if (mask === 2) return 1; // 8-bit delta
    if (mask === 3) return 2; // 16-bit absolute
    return 0;
  }

  getPointSize(data) {
    if (data[1] === 0xFF && data[2] === 0xFF) {
      // Full point
      const header = data[0] & ~0x03;
      const xmask = (header & 0x0C) >> 2;
      const ymask = (header & 0x30) >> 4;
      const pmask = (header & 0xC0) >> 6;
      let size = 3; // header + 0xff 0xff
      size += this.getMaskSize(xmask);
      size += this.getMaskSize(ymask);
      size += this.getMaskSize(pmask);
      return size;
    } else {
      // Delta
      const header = data[0];
      const xmask = (header & 0x0C) >> 2;
      const ymask = (header & 0x30) >> 4;
      const pmask = (header & 0xC0) >> 6;
      let size = 1;
      size += this.getMaskSize(xmask);
      size += this.getMaskSize(ymask);
      size += this.getMaskSize(pmask);
      return size;
    }
  }

  getStrokeEndSize(data) {
    const header = data[0];
    const nbytes = this.countBits(header);
    return 1 + nbytes;
  }

  getStrokeHeaderSize(data) {
    const header = data[0] || 0;
    const nbytes = this.countBits(header);
    const payload = data.slice(1, 1 + nbytes);
    
    // Intuos Pro format: payload starts with 0xfa and optional pen id flag
    if (payload.length > 0 && payload[0] === 0xFA) {
      let size = 1 + nbytes;
      const flags = payload.length > 1 ? payload[1] : 0;
      const needsPenId = (flags & 0x80) !== 0;
      if (needsPenId) {
        size += 9; // Pen ID header + 8-byte payload
      }
      return size;
    }
    
    // Slate/Spark header (payload begins with 0xff 0xee 0xee)
    if (payload.length >= 3 && payload[0] === 0xFF && payload[1] === 0xEE && payload[2] === 0xEE) {
      return 1 + nbytes;
    }
    
    // Fallback - treat like generic packet
    return 1 + nbytes;
  }

  getUnknownPacketSize(data) {
    if (data.length === 0) {
      return 1;
    }
    const header = data[0];
    const nbytes = this.countBits(header);
    return 1 + nbytes;
  }

  identifyPacketType(data) {
    if (data.length === 0) return 'UNKNOWN';
    
    const header = data[0];
    const payloadLength = this.countBits(header);
    const payload = data.slice(1, 1 + payloadLength);
    
    // Known file headers (b8bt/slate or gieb/intuos)
    if (data.length >= 4) {
      const sig = [data[0], data[1], data[2], data[3]];
      const sparkSig = [0x62, 0x38, 0x62, 0x74];
      const intuosSig = [0x67, 0x82, 0x69, 0x65];
      if (sig.every((b, index) => b === sparkSig[index]) || sig.every((b, index) => b === intuosSig[index])) {
        return 'FILE_HEADER';
      }
    }
    
    // EOF: payload filled with 0xff (at least 8 bytes)
    if (payload.length >= 8 && payload.slice(0, 8).every(b => b === 0xFF)) {
      return 'EOF';
    }
    
    // Stroke end marker: 0xfc followed by six 0xff bytes
    if (data.length >= 7 && data[0] === 0xFC && data.slice(1, 7).every(b => b === 0xFF)) {
      return 'STROKE_END';
    }
    
    // Lost point marker: payload starts with 0xdd 0xdd
    if (payload.length >= 2 && payload[0] === 0xDD && payload[1] === 0xDD) {
      return 'LOST_POINT';
    }
    
    // Delta packets have the lower two bits cleared
    if ((header & 0x03) === 0) {
      return 'DELTA';
    }
    
    // Stroke header patterns (intuos vs slate)
    if (payload.length > 0 && payload[0] === 0xFA) {
      return 'STROKE_HEADER';
    }
    if (payload.length >= 3 && payload[0] === 0xFF && payload[1] === 0xEE && payload[2] === 0xEE) {
      return 'STROKE_HEADER';
    }
    
    // Full point packets include 0xff 0xff marker
    if (payload.length >= 2 && payload[0] === 0xFF && payload[1] === 0xFF) {
      return 'POINT';
    }
    
    return 'UNKNOWN';
  }

  parse(data, timestamp) {
    const bytes = this.ensureByteArray(data);
    
    if (!bytes || bytes.length < 4) {
      throw new Error('Invalid stroke data');
    }

    const smartPadDrawing = this.tryParseSmartPad(bytes, timestamp);
    if (smartPadDrawing) {
      return smartPadDrawing;
    }

    const header = this.parseFileHeader(bytes);
    const payload = bytes.slice(header.size);
    
    const strokes = this.parseStrokes(payload);
    
    return {
      dimensions: [this.width * this.pointSize, this.height * this.pointSize],
      strokes,
      timestamp: timestamp || header.timestamp || Math.floor(Date.now() / 1000)
    };
  }

  parseFileHeader(data) {
    // Check file format signature - compare bytes directly
    // Spark/Slate format: [0x62, 0x38, 0x62, 0x74] = 'b8bt'
    // Intuos Pro format: [0x67, 0x82, 0x69, 0x65] = 'gieb'
    if (data.length < 4) {
      throw new Error('File data too short for header');
    }
    
    const sigBytes = [data[0], data[1], data[2], data[3]];
    const sparkSig = [0x62, 0x38, 0x62, 0x74];
    const intuosSig = [0x67, 0x82, 0x69, 0x65];
    
    const isSpark = sigBytes.every((b, index) => b === sparkSig[index]);
    const isIntuos = sigBytes.every((b, index) => b === intuosSig[index]);
    
    if (isSpark) {
      // Spark/Slate format - 4 byte header, no timestamp in header
      return { size: 4, timestamp: null };
    } else if (isIntuos) {
      // Intuos Pro format has timestamp and stroke count (16 bytes total)
      if (data.length < 16) {
        throw new Error('Intuos Pro format requires at least 16 bytes for header');
      }
      // Timestamp is little-endian 32-bit at offset 4
      const timestamp = data[4] | (data[5] << 8) | (data[6] << 16) | (data[7] << 24);
      // Stroke count is little-endian 32-bit at offset 10
      const strokeCount = data[10] | (data[11] << 8) | (data[12] << 16) | (data[13] << 24);
      return { size: 16, strokeCount, timestamp };
    } else {
      // Show hex representation for debugging
      const sigHex = sigBytes.map(b => '0x' + b.toString(16).padStart(2, '0')).join(' ');
      throw new Error(`Unknown file format: [${sigHex}] (expected [0x62 0x38 0x62 0x74] or [0x67 0x82 0x69 0x65])`);
    }
  }

  parsePoint(data, lastPoint, lastDelta) {
    let header = data[0];
    const result = { dp: undefined, dx: undefined, dy: undefined, p: undefined, x: undefined, y: undefined };
    
    // Check if this is a POINT (has 0xff 0xff) or DELTA
    const isPoint = data.length > 2 && data[1] === 0xFF && data[2] === 0xFF;
    
    // For POINT packets, clear bottom 2 bits of header (as tuhi does)
    if (isPoint) {
      header = header & ~0x03;
    }
    
    // For POINT packets, skip the 0xff 0xff bytes
    const offset = isPoint ? 3 : 1;
    
    const xmask = (header & 0x0C) >> 2;
    const ymask = (header & 0x30) >> 4;
    const pmask = (header & 0xC0) >> 6;
    
    let pos = offset;
    
    // Parse x coordinate
    if (xmask === 3) {
      // Absolute coordinate (little-endian 16-bit, unsigned)
      if (data.length >= pos + 2) {
        result.x = data[pos] | (data[pos + 1] << 8);
        pos += 2;
      }
    } else if (xmask === 2 && // 8-bit signed delta
      // Equivalent to: int.from_bytes(bytes([data[pos]]), byteorder='little', signed=True)
      data.length >= pos + 1) {
        // Sign-extend 8-bit to 32-bit signed: (byte << 24) >> 24
        const delta = (data[pos] << 24) >> 24;
        result.dx = delta;
        pos += 1;
      }
    // xmask === 0 means no data for this coordinate - don't update result
    
    // Parse y coordinate
    if (ymask === 3) {
      // Absolute coordinate (little-endian 16-bit, unsigned)
      if (data.length >= pos + 2) {
        result.y = data[pos] | (data[pos + 1] << 8);
        pos += 2;
      }
    } else if (ymask === 2 && // 8-bit signed delta
      data.length >= pos + 1) {
        const delta = (data[pos] << 24) >> 24;
        result.dy = delta;
        pos += 1;
      }
    
    // Parse pressure coordinate
    if (pmask === 3) {
      // Absolute coordinate (little-endian 16-bit, unsigned)
      if (data.length >= pos + 2) {
        result.p = data[pos] | (data[pos + 1] << 8);
        pos += 2;
      }
    } else if (pmask === 2 && // 8-bit signed delta
      data.length >= pos + 1) {
        const delta = (data[pos] << 24) >> 24;
        result.dp = delta;
        pos += 1;
      }
    
    return result;
  }

  parseStrokes(data) {
    const strokes = [];
    let currentStroke = [];
    let lastPoint = { p: 0, x: 0, y: 0 };
    let lastDelta = { p: 0, x: 0, y: 0 };
    let offset = 0;

    while (offset < data.length) {
      const packetType = this.identifyPacketType(data.slice(offset));
      
      if (packetType === 'EOF') {
        if (currentStroke.length > 0) {
          strokes.push(currentStroke);
        }
        break;
      } else if (packetType === 'STROKE_END') {
        if (currentStroke.length > 0) {
          strokes.push(currentStroke);
          currentStroke = [];
        }
        offset += this.getStrokeEndSize(data.slice(offset));
        // Note: tuhi does NOT reset last_point or lastDelta after stroke end
      } else if (packetType === 'LOST_POINT') {
        offset += this.getLostPointSize(data.slice(offset));
        // We currently ignore lost points but keep parsing aligned
      } else if (packetType === 'STROKE_HEADER') {
        if (currentStroke.length > 0) {
          strokes.push(currentStroke);
          currentStroke = [];
        }
        // Only reset delta, NOT lastPoint (as tuhi does)
        // The first point after STROKE_HEADER should be a POINT packet with absolute coordinates
        lastDelta = { p: 0, x: 0, y: 0 };
        offset += this.getStrokeHeaderSize(data.slice(offset));
      } else if (packetType === 'POINT' || packetType === 'DELTA') {
        const result = this.parsePoint(data.slice(offset), lastPoint, lastDelta);
        // result contains { x, y, p, dx, dy, dp }
        // Following tuhi's logic exactly from _parse_data:
        // Start with previous cumulative deltas and absolute coordinates
        let dx = lastDelta.x;
        let dy = lastDelta.y;
        let dp = lastDelta.p;
        let x = lastPoint.x;
        let y = lastPoint.y;
        let p = lastPoint.p;
        
        // Update cumulative deltas OR set absolute coordinates
        if (result.dx !== undefined) {
          // Delta: add to cumulative delta
          dx += result.dx;
        } else if (result.x !== undefined) {
          // Absolute coordinate: set it and reset delta
          x = result.x;
          dx = 0;
        }
        
        if (result.dy !== undefined) {
          // Delta: add to cumulative delta
          dy += result.dy;
        } else if (result.y !== undefined) {
          // Absolute coordinate: set it and reset delta
          y = result.y;
          dy = 0;
        }
        
        if (result.dp !== undefined) {
          // Delta: add to cumulative delta
          dp += result.dp;
        } else if (result.p !== undefined) {
          // Absolute coordinate: set it and reset delta
          p = result.p;
          dp = 0;
        }
        
        // dx,dy,dp are cumulative deltas for this packet
        // x,y,p are most recent known absolute coordinates
        // Add those together to get the real coordinates (in raw device units)
        const finalPointRaw = {
          p: p + dp,
          x: x + dx,
          y: y + dy
        };
        
        // Update lastPoint and lastDelta for next iteration (keep in raw device coordinates)
        // lastPoint becomes the final calculated point (this becomes the baseline for next iteration)
        lastPoint = finalPointRaw;
        lastDelta = { p: dp, x: dx, y: dy };
        
        // Scale coordinates by point size (convert to micrometers) for storage
        const finalPoint = {
          p: Math.floor((finalPointRaw.p * 0x1_00_00) / this.pressure),
          x: finalPointRaw.x * this.pointSize,
          y: finalPointRaw.y * this.pointSize
        };
        
        currentStroke.push(finalPoint);
        offset += this.getPointSize(data.slice(offset));
      } else {
        // Unknown packet, skip entire payload to stay aligned
        offset += this.getUnknownPacketSize(data.slice(offset));
      }
    }

    return strokes;
  }

  readUInt32LE(data, offset) {
    return (
      (data[offset] | 0) |
      ((data[offset + 1] | 0) << 8) |
      ((data[offset + 2] | 0) << 16) |
      ((data[offset + 3] | 0) << 24)
    ) >>> 0;
  }
  
  tryParseSmartPad(bytes, timestamp) {
    const magic = this.readUInt32LE(bytes, 0);
    if (magic !== MAGIC_ID_SPARK && magic !== MAGIC_ID_INTUOS) {
      return null;
    }

    const payloadOffset = magic === MAGIC_ID_SPARK ? 4 : 16;
    let decompressed;
    try {
      decompressed = SmartPadDecompressor.decompress(bytes, payloadOffset);
    } catch (error) {
      logger.warn(`Smartpad decompression failed: ${error.message}`);
      return null;
    }

    if (!decompressed || decompressed.length === 0) {
      return null;
    }

    let paths;
    const fileTimestamp = timestamp ? new Date(timestamp * 1000) : null;
    try {
      paths = magic === MAGIC_ID_SPARK ? SmartPadFileParserColumbia.parse(decompressed, fileTimestamp) : SmartPadFileParser020102.parse(decompressed);
    } catch (error) {
      logger.warn(`Smartpad parsing failed: ${error.message}`);
      return null;
    }

    if (!paths || paths.length === 0) {
      return null;
    }

    return this.buildDrawingFromPaths(paths, timestamp);
  }
}

class SmartPadDecompressor {
  constructor(data) {
    this.data = data;
    this.workBuffer = new Int32Array(12);
    this.predict = new Int32Array(4);
    this.bits = new Int32Array(4);
    this.output = [];
  }
  
  static decompress(data, offset) {
    const instance = new SmartPadDecompressor(data);
    return instance.decompressFrom(offset);
  }
  
  decompressFrom(readIndex) {
    this.output = [];
    let t0 = 0;
    let t1 = 4;
    let t2 = 8;
    
    while (readIndex < this.data.length) {
      const dataTag = this.data[readIndex++];
      this.bits[0] = dataTag & 0x03;
      this.bits[1] = (dataTag >> 2) & 0x03;
      this.bits[2] = (dataTag >> 4) & 0x03;
      this.bits[3] = (dataTag >> 6) & 0x03;
      
      for (let index = 0; index < 4; index++) {
        const previous = this.workBuffer[t1 + index] & 0xFF_FF;
        const previous2 = this.workBuffer[t2 + index] & 0xFF_FF;
        const predicted = ((previous * 2) - previous2) & 0xFF_FF;
        this.predict[index] = predicted;
      }
      
      for (let index = 0; index < 4; index++) {
        let value;
        switch (this.bits[index]) {
          case 0:
          case 1: {
            value = this.predict[index];
            break;
          }
          case 2: {
            const diff = this.signExtend8(this.data[readIndex++] | 0);
            value = (this.predict[index] + diff) & 0xFF_FF;
            break;
          }
          case 3: {
            const shData = this.readShort(readIndex);
            readIndex += 2;
            const signed = this.signExtend16(shData);
            this.workBuffer[t2 + index] = signed;
            this.workBuffer[t1 + index] = signed;
            value = shData & 0xFF_FF;
            break;
          }
          default: {
            value = this.predict[index];
          }
        }
        this.workBuffer[t0 + index] = this.signExtend16(value & 0xFF_FF);
      }
      
      for (let index = 0; index < 4; index++) {
        const value = this.workBuffer[t0 + index] & 0xFF_FF;
        this.output.push(value & 0xFF, (value >> 8) & 0xFF);
      }
      
      const temporary = t2;
      t2 = t1;
      t1 = t0;
      t0 = temporary;
    }
    
    return this.output;
  }
  
  readShort(index) {
    const lsb = this.data[index] | 0;
    const msb = this.data[index + 1] | 0;
    return ((msb << 8) | lsb) & 0xFF_FF;
  }
  
  signExtend16(value) {
    return (value << 16) >> 16;
  }
  
  signExtend8(value) {
    return (value << 24) >> 24;
  }
}

class ByteReader {
  constructor(bytes, offset = 0) {
    this.bytes = bytes;
    this.index = offset;
  }

  assertAvailable(count) {
    if (this.remaining() < count) {
      throw new Error('Unexpected end of data while parsing Smartpad file');
    }
  }

  readByte() {
    this.assertAvailable(1);
    return this.bytes[this.index++];
  }

  readUInt() {
    this.assertAvailable(4);
    const b0 = this.bytes[this.index];
    const b1 = this.bytes[this.index + 1];
    const b2 = this.bytes[this.index + 2];
    const b3 = this.bytes[this.index + 3];
    this.index += 4;
    return ((b3 << 24) >>> 0) | ((b2 << 16) >>> 0) | ((b1 << 8) >>> 0) | (b0 >>> 0);
  }

  readUnixTimestamp() {
    const seconds = this.readUInt();
    const subSecondUnits = this.readUShort();
    return seconds * 1000 + Math.floor(subSecondUnits / 10);
  }

  readUShort() {
    this.assertAvailable(2);
    const value = this.bytes[this.index] | (this.bytes[this.index + 1] << 8);
    this.index += 2;
    return value >>> 0;
  }

  remaining() {
    return this.bytes.length - this.index;
  }

  skip(count) {
    this.assertAvailable(count);
    this.index += count;
  }
}

const SmartPadFileParser020102 = {
  NEW_LAYER_MASK: 0x40,
  parse(data) {
    if (!data || data.length === 0 || data.length % 8 !== 0) {
      throw new Error('Unexpected data length for Smartpad file (new format)');
    }

    const reader = new ByteReader(data);
    const paths = [];
    let currentStroke = null;

    while (reader.remaining() > 0) {
      const tag = reader.readByte();

      if (tag === 0xFF) {
        reader.assertAvailable(7);
        const tag2 = reader.readByte();
        if (tag2 !== 0xFF) {
          throw new Error('Invalid stroke point marker');
        }
        const x = reader.readUShort();
        const y = reader.readUShort();
        const p = reader.readUShort();

        if (x === 0xFF_FF && y === 0xFF_FF && p === 0xFF_FF) {
          currentStroke = null;
          continue;
        }

        if (!currentStroke) {
          throw new Error('Missing stroke header before point data');
        }

        currentStroke.points.push({ p, valid: true, x, y });
      } else if (tag === 0xFA) {
        reader.assertAvailable(7);
        const flags = reader.readByte();
        const timestamp = reader.readUnixTimestamp();

        if ((flags & this.PEN_ID_MASK) !== 0) {
          reader.skip(8); // skip pen ID
        }

        currentStroke = {
          newLayer: (flags & this.NEW_LAYER_MASK) !== 0,
          penType: flags & this.PEN_TYPE_MASK,
          points: [],
          timestamp
        };
        paths.push(currentStroke);
      } else if (tag === 0xDD) {
        reader.assertAvailable(7);
        const marker = reader.readByte();
        if (marker !== 0xDD) {
          throw new Error('Invalid lost point marker');
        }
        const lostPoints = reader.readUShort();
        reader.skip(4);

        if (currentStroke) {
          for (let index = 0; index < lostPoints; index++) {
            currentStroke.points.push({ p: 0xFF_FF, valid: false, x: 0xFF_FF, y: 0xFF_FF });
          }
        }
      } else {
        // Unknown marker - stop parsing to avoid corrupt output
        break;
      }
    }

    return paths;
  },
  PEN_ID_MASK: 0x80,
  PEN_TYPE_MASK: 0x3F
};

const SmartPadFileParserColumbia = {
  createStrokeForMissing(paths) {
    const stroke = {
      newLayer: false,
      penType: 0,
      points: [],
      timestamp: Date.now()
    };
    paths.push(stroke);
    return stroke;
  },
  LOST_POINTS_MARKER: 0xDD_DF, // 56831
  parse(data, fileTimestamp) {
    if (!data || data.length === 0 || data.length % 8 !== 0) {
      throw new Error('Unexpected data length for Smartpad file (legacy format)');
    }

    const reader = new ByteReader(data);
    const paths = [];
    const baseTime = fileTimestamp ? fileTimestamp.getTime() : Date.now();
    let currentStroke = null;

    while (reader.remaining() >= 2) {
      const value = reader.readUShort();

      if (value === this.STROKE_POINT) {
        reader.assertAvailable(6);
        const x = reader.readUShort();
        const y = reader.readUShort();
        const p = reader.readUShort();

        if (x === 0xFF_FF && y === 0xFF_FF && p === 0xFF_FF) {
          currentStroke = null;
          continue;
        }

        if (!currentStroke) {
          currentStroke = this.createStrokeForMissing(paths);
        }

        currentStroke.points.push({ p, valid: true, x, y });
      } else if (value === this.STROKE_HEAD) {
        reader.assertAvailable(6);
        reader.skip(2);
        const offset = reader.readUInt();
        const strokeTimestamp = baseTime + Math.round(offset * this.POINT_REPORT_RATE);

        currentStroke = {
          newLayer: false,
          penType: 0,
          points: [],
          timestamp: strokeTimestamp
        };
        paths.push(currentStroke);
      } else if (value === this.LOST_POINTS_MARKER) {
        reader.assertAvailable(6);
        if (!currentStroke) {
          currentStroke = this.createStrokeForMissing(paths);
        }
        reader.skip(4);
        const lost = reader.readUShort();
        for (let index = 0; index < lost; index++) {
          currentStroke.points.push({ p: 0xFF_FF, valid: false, x: 0xFF_FF, y: 0xFF_FF });
        }
      } else {
        break;
      }
    }

    return paths;
  },
  POINT_REPORT_RATE: 5,
  STROKE_HEAD: 0xEE_FF, // 61183
  STROKE_POINT: 0xFF_FF
};

export default StrokeParser;

