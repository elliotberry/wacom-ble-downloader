// UUID generator for Wacom device registration
// Generates a 6-byte (12 hex character) UUID

import crypto from 'node:crypto';

const UUIDGenerator = {
  generate() {
    // Generate 6 random bytes
    const bytes = crypto.randomBytes(6);
    // Convert to hex string (12 characters)
    return bytes.toString('hex').toUpperCase();
  },

  toBytes(uuid) {
    if (!this.validate(uuid)) {
      throw new Error(`Invalid UUID format: ${uuid}`);
    }
    // Convert hex string to array of bytes
    const bytes = [];
    for (let index = 0; index < uuid.length; index += 2) {
      bytes.push(Number.parseInt(uuid.substring(index, index + 2), 16));
    }
    return bytes;
  },

  validate(uuid) {
    // UUID must be 12 hex characters
    return /^[0-9A-F]{12}$/i.test(uuid);
  },
};

export default UUIDGenerator;

