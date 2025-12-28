import os from "node:os"
import path from "node:path"
import collectProfilePreferences from './collect-profile-preferences.js';
import config from "../config.js"
import logger from "../logger.js"
import WacomBLE from "../wacom-ble.js"

async function register({ timeout, verbose }) {
  logger.headline("=== Wacom Device Registration ===")

  logger.info("Instructions:")
  logger.detail("1. Hold the button on your Wacom device for 6+ seconds")
  logger.detail("2. Wait until the LED starts blinking (blue light)")
  logger.detail("3. Keep the LED blinking while registration proceeds")
  logger.detail("4. Make sure Bluetooth is enabled on your computer")

  logger.info("Scanning for Wacom devices...")
  if (verbose) {
    logger.detail("Verbose mode enabled: showing all discovered BLE devices")
  }
  const wacom = new WacomBLE(verbose)
  const timeoutMs = Number(timeout)

  const device = await wacom.scanAndConnect(timeoutMs, true)
  if (!device) {
    logger.error("No Wacom device found or connection failed")
    process.exit(1)
  }

  if (device.registered) {
    logger.note("Device is already registered!")
    const savedConfig = config.getDevice(device.address)
    logger.detail(`UUID: ${savedConfig.uuid}`)
    logger.detail(`Protocol: ${savedConfig.protocol}`)

    logger.note("To re-register, you may need to reset the device first.")
    await wacom.disconnect()
    process.exit(0)
  }

  logger.success(`Found unregistered device: ${device.name || device.id}`)
  logger.detail(`Address: ${device.address}`)

  // Register the device
  const registrationResult = await wacom.registerDevice()

  await wacom.disconnect()

  const savedDevice = config.getDevice(registrationResult.address) || {}
  const preferences = await collectProfilePreferences({
    downloadDir:
      savedDevice.downloadDir ||
      path.resolve(path.join(os.homedir(), "wacom-notes")),
    orientation: savedDevice.orientation || "landscape"
  })
  const updatedProfile = config.updateDevice(
    registrationResult.address,
    preferences
  )

  logger.success("Registration complete and preferences saved!")
  logger.detail(`Notes directory: ${updatedProfile.downloadDir}`)
  logger.detail(`Tablet orientation: ${updatedProfile.orientation}`)
  logger.note('You can now use "wacom-download download" to sync your notes.')
  process.exit(0)
}
export default register
