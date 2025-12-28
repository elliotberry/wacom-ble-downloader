import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import config from "../config.js"
import logger from "../logger.js"
import WacomBLE from "../wacom-ble.js"

async function download({ output, timeout, verbose }) {
  logger.info("Scanning for Wacom devices...")
  logger.detail(
    "Make sure your device is powered on. You may need to press the button briefly to wake it up."
  )
  if (verbose) {
    logger.detail("Verbose mode enabled: showing all discovered BLE devices")
  }
  const wacom = new WacomBLE()
  const timeoutMs = Number(timeout)

  const device = await wacom.scanAndConnect(timeoutMs, false)
  if (!device) {
    logger.error("No Wacom device found or connection failed")
    process.exit(1)
  }

  if (!device.registered) {
    logger.error("Error: Device is not registered!")
    logger.note(
      "Please register the device first using: wacom-download register"
    )
    await wacom.disconnect()
    process.exit(1)
  }

  logger.success(`Found registered device: ${device.name || device.id}`)

  const savedConfig = config.getDevice(device.address)
  let outputDir = output ? path.resolve(output) : null

  if (outputDir) {
  } else {
    outputDir =
      savedConfig?.downloadDir ?
        path.resolve(savedConfig.downloadDir)
      : path.resolve(path.join(os.homedir(), "wacom-notes"))
  }

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true })
    logger.verbose(`Created output directory: ${outputDir}`)
  }

  const orientation = savedConfig?.orientation || "landscape"
  // if (orientation === 'portrait') {
  //   logger.info('Portrait orientation selected: rotating SVG output 90° clockwise.');
  //  }

  logger.info("Connecting...")

  // Download all notes (they are saved immediately during download)
  const notes = await wacom.downloadAllNotes(outputDir, { orientation })

  await wacom.disconnect()
  process.exit(0)
}
export default download