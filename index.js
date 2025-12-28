#!/usr/bin/env node
import os from 'node:os';
import path from 'node:path';
import {hideBin} from 'yargs/helpers';
import yargs from 'yargs/yargs';

import config from './lib/config.js';
import logger, {setVerbose} from './lib/logger.js';
import WacomBLE from './lib/wacom-ble.js';


import download from './lib/cmds/download.js';
import register from './lib/cmds/register.js';
const cli = yargs(hideBin(process.argv)).scriptName('wacom-download').usage('$0 <command> [options]').version('1.0.0').help().wrap(null);

cli.command(
  ['download', '$0'],
  'Download notes from a registered Wacom device',
  y =>
    y
      .option('output', {
        alias: 'o',
        describe: 'Output directory for SVG files',
        type: 'string',
      })
      .option('timeout', {
        alias: 't',
        default: 30_000,
        describe: 'Scan timeout in milliseconds',
        type: 'number',
      })
      .option('verbose', {
        alias: 'v',
        default: false,
        describe: 'Enable verbose logging',
        type: 'boolean',
      }),
  async ({output, timeout, verbose}) => {
    try {
      if (verbose) {
        setVerbose(true);
      }
      await download({output, timeout, verbose});
    } catch (error) {
      logger.error(`Error: ${error.message}`);
      if (error.stack) {
        logger.detail(error.stack);
      }
      process.exit(1);
    }
  },
);

cli.command(
  'register',
  'Register a new Wacom device',
  y =>
    y
      .option('timeout', {
        alias: 't',
        default: 30_000,
        describe: 'Scan timeout in milliseconds',
        type: 'number',
      })
      .option('verbose', {
        alias: 'v',
        default: false,
        describe: 'Enable verbose logging',
        type: 'boolean',
      }),
  async ({timeout, verbose}) => {
    try {
      await register({timeout, verbose});
    } catch (error) {
      
      logger.error(`Registration failed: ${error.message}`);
      if (error.stack) {
        logger.detail(error.stack);
      }
      process.exit(1);
    }
  },
);

cli.command(
  'list',
  'List registered devices',
  () => {},
  () => {
    const devices = config.devices;
    const addresses = Object.keys(devices);

    if (addresses.length === 0) {
      logger.warn('No registered devices found.');
      return;
    }

    logger.headline('Registered devices:');
    
    for (const address of addresses) {
      const device = devices[address];
      logger.detail(`Address: ${device.address}`);
      logger.detail(`UUID: ${device.uuid}`);
      logger.detail(`Protocol: ${device.protocol}`);
      logger.detail(`Registered: ${device.registeredAt}`);
      logger.detail(`Notes directory: ${device.downloadDir || '(not set)'}`);
      logger.detail(`Orientation: ${device.orientation}`);
      
    }
  },
);

cli.command(
  'deregister <address>',
  'Deregister a Wacom device by its Bluetooth address',
  y =>
    y.positional('address', {
      describe: 'Bluetooth address to deregister',
      type: 'string',
    }),
  ({address}) => {
    try {
      if (!config.isValidAddress(address)) {
        logger.error(`Invalid Bluetooth address format: ${address}`);
        logger.detail('Expected format: XX:XX:XX:XX:XX:XX or XX-XX-XX-XX-XX-XX');
        process.exit(1);
      }

      const device = config.deregisterDevice(address);
      logger.success('Device deregistered successfully!');
      logger.detail(`Address: ${device.address}`);
      logger.detail(`UUID: ${device.uuid}`);
      logger.detail(`Protocol: ${device.protocol}`);
      logger.detail(`Was registered: ${device.registeredAt}`);
      process.exit(0);
    } catch (error) {
      logger.error(`Error: ${error.message}`);
      process.exit(1);
    }
  },
);

cli.command(
  'deregister-all',
  'Deregister all registered Wacom devices',
  () => {},
  () => {
    try {
      const devices = config.deregisterAllDevices();
      const addresses = Object.keys(devices);
      const count = addresses.length;

      logger.success(`Successfully deregistered ${count} device(s):`);
      
      for (const address of addresses) {
        const device = devices[address];
        logger.detail(`Address: ${device.address}`);
        logger.detail(`UUID: ${device.uuid}`);
        logger.detail(`Protocol: ${device.protocol}`);
        logger.detail(`Was registered: ${device.registeredAt}`);
        
      }
      process.exit(0);
    } catch (error) {
      logger.error(`Error: ${error.message}`);
      process.exit(1);
    }
  },
);

await cli.parseAsync();
