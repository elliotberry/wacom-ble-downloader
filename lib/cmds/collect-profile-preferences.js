import inquirer from "inquirer"
import os from "node:os"
import path from "node:path"
import logger from "../logger.js"

async function collectProfilePreferences(defaults = {}) {
  const defaultDir =
    defaults.downloadDir ?
      path.resolve(defaults.downloadDir)
    : path.resolve(path.join(os.homedir(), "wacom-notes"))
  const defaultOrientation =
    defaults.orientation === "portrait" ? "portrait" : "landscape"

  logger.headline("Device preferences")
  logger.info(
    "Answer a few quick questions so we know where to save notes and how your tablet is oriented."
  )

  const orientationChoices = [
    {
      name: `Landscape${defaultOrientation === "landscape" ? " (default)" : ""}`,
      value: "landscape"
    },
    {
      name: `Portrait (rotates exported SVG 90 degrees clockwise)${defaultOrientation === "portrait" ? " (default)" : ""}`,
      value: "portrait"
    }
  ]

  const answers = await inquirer.prompt([
    {
      default: defaultDir,
      filter: (input) => path.resolve((input || "").trim() || defaultDir),
      message: "Where should notes be saved?",
      name: "downloadDir",
      type: "input"
    },
    {
      choices: orientationChoices,
      default: defaultOrientation,
      message: "Tablet orientation",
      name: "orientation",
      type: "list"
    }
  ])

  logger.info(`Notes will be downloaded to: ${answers.downloadDir}`)
  logger.info(`Tablet orientation set to: ${answers.orientation}`)

  return {
    downloadDir: answers.downloadDir,
    orientation: answers.orientation
  }
}

export default collectProfilePreferences
