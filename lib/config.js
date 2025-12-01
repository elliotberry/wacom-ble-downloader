// Configuration storage for registered devices
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import logger from './logger.js';

const DEFAULT_ORIENTATION = 'landscape';
const DEFAULT_DOWNLOAD_DIR = path.join(os.homedir(), 'wacom-downloaded-notes');

class Config {
  constructor() {
    // Use ~/.wacom-downloader as config directory
    this.configDir = path.join(os.homedir(), '.wacom-downloader');
    this.configFile = path.join(this.configDir, 'devices.json');
    this.devices = {};
    this.ready = this.loadFromDisk();
  }

  async loadFromDisk() {
    try {
      const data = await fs.readFile(this.configFile, 'utf8');
      const parsed = JSON.parse(data);
      this.devices = {};

      Object.keys(parsed).forEach((address) => {
        const normalizedAddress = this.normalizeAddress(address);
        const device = parsed[address] || {};
        this.devices[normalizedAddress] = {
          ...device,
          address: normalizedAddress
        };
        this.applyDeviceDefaults(normalizedAddress);
      });
    } catch (error) {
      if (error.code !== 'ENOENT') {
        logger.warn(`Failed to load config: ${error.message}`);
      }
      this.devices = {};
    }

    return this.devices;
  }

  async ensureReady() {
    if (!this.ready) {
      this.ready = this.loadFromDisk();
    }
    return this.ready;
  }

  async load() {
    this.ready = this.loadFromDisk();
    await this.ready;
    return this.devices;
  }

  async save() {
    try {
      await fs.mkdir(this.configDir, { recursive: true });
      await fs.writeFile(this.configFile, JSON.stringify(this.devices, null, 2), 'utf8');
    } catch (error) {
      logger.error(`Failed to save config: ${error.message}`);
      throw error;
    }
  }

  async getDevice(address) {
    await this.ensureReady();
    if (!address) {
      return null;
    }
    const normalizedAddress = this.normalizeAddress(address);
    const device = this.devices[normalizedAddress];
    if (!device) {
      return null;
    }
    this.applyDeviceDefaults(normalizedAddress);
    return this.devices[normalizedAddress];
  }

  async registerDevice(address, uuid, protocol, profile = {}) {
    await this.ensureReady();
    const normalizedAddress = this.normalizeAddress(address);
    if (!this.isValidAddress(normalizedAddress)) {
      throw new Error(`Invalid Bluetooth address: ${address}`);
    }
    if (!uuid || uuid.length !== 12) {
      throw new Error(`Invalid UUID: ${uuid} (must be 12 hex characters)`);
    }

    this.devices[normalizedAddress] = {
      address: normalizedAddress,
      uuid: uuid,
      protocol: protocol,
      registeredAt: new Date().toISOString(),
      downloadDir: profile.downloadDir || DEFAULT_DOWNLOAD_DIR,
      orientation: this.normalizeOrientation(profile.orientation)
    };
    await this.save();
    return this.devices[normalizedAddress];
  }

  async updateDevice(address, updates = {}) {
    await this.ensureReady();
    const normalizedAddress = this.normalizeAddress(address);
    const existing = this.devices[normalizedAddress];
    if (!existing) {
      throw new Error(`Device with address ${address} is not registered`);
    }

    const next = {
      ...existing
    };

    if (Object.prototype.hasOwnProperty.call(updates, 'downloadDir')) {
      next.downloadDir = updates.downloadDir || null;
    }

    if (Object.prototype.hasOwnProperty.call(updates, 'orientation')) {
      next.orientation = this.normalizeOrientation(updates.orientation);
    } else {
      next.orientation = this.normalizeOrientation(next.orientation);
    }

    this.devices[normalizedAddress] = next;
    await this.save();
    return this.devices[normalizedAddress];
  }

  async deregisterDevice(address) {
    await this.ensureReady();
    const normalizedAddress = this.normalizeAddress(address);
    
    if (!this.devices[normalizedAddress]) {
      throw new Error(`Device with address ${address} is not registered`);
    }

    const device = this.devices[normalizedAddress];
    delete this.devices[normalizedAddress];
    await this.save();

    return device;
  }

  async deregisterAllDevices() {
    await this.ensureReady();
    const devices = { ...this.devices };
    const count = Object.keys(devices).length;
    
    if (count === 0) {
      throw new Error('No registered devices found');
    }

    this.devices = {};
    await this.save();

    return devices;
  }

  isValidAddress(address) {
    if (!address) {
      return false;
    }

    const trimmed = address.trim();
    const macPattern = /^([0-9A-F]{2}[:-]){5}([0-9A-F]{2})$/i;
    if (macPattern.test(trimmed)) {
      return true;
    }

    const stripped = this.normalizeAddress(trimmed);
    return /^[0-9A-F]{12}$/i.test(stripped) || /^[0-9A-F]{32}$/i.test(stripped);
  }

  normalizeAddress(address) {
    if (!address) {
      return '';
    }
    // Remove non-hex characters for consistent storage
    return address.replace(/[^0-9A-F]/gi, '').toUpperCase();
  }

  normalizeOrientation(value) {
    return value && value.toLowerCase() === 'portrait' ? 'portrait' : DEFAULT_ORIENTATION;
  }

  applyDeviceDefaults(address) {
    const device = this.devices[address];
    if (!device) {
      return;
    }
    if (!device.address) {
      device.address = address;
    }
    device.orientation = this.normalizeOrientation(device.orientation);
    if (typeof device.downloadDir !== 'string' || device.downloadDir.trim() === '') {
      device.downloadDir = DEFAULT_DOWNLOAD_DIR;
    }
  }
}

export default new Config();

