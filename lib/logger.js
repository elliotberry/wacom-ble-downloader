import chalk from 'chalk';
import {Spinner} from 'cli-spinner';
var verboseActive = false;
const spinnerGlyphs = '|/-\\';
let activeSpinner = null;

const stopActiveSpinner = () => {
  if (activeSpinner) {
    activeSpinner.stop(true);
    activeSpinner = null;
  }
};

const logFactory = (symbol, color, writer = console.log) => (message = '', ...arguments_) => {
  stopActiveSpinner();
  writer(`${color(symbol)} ${message}`, ...arguments_);
};

function setVerbose(value) {
  verboseActive = Boolean(value);
}
function isVerbose() {
  return verboseActive;
}
const verbose = (message = '', ...arguments_) => {
  if (verboseActive) {
    stopActiveSpinner();
    console.log(`${chalk.gray('›')} ${chalk.gray(message)}`, ...arguments_);
  }
}
const info = logFactory('ℹ', chalk.cyanBright);
const success = logFactory('✓', chalk.greenBright);
const warn = logFactory('!', chalk.yellowBright);
const error = logFactory('✗', chalk.redBright, console.error);
const note = logFactory('•', chalk.magentaBright);

const headline = (message = '') => {
  stopActiveSpinner();
  console.log(chalk.bold.white(message));
};

const detail = (message = '', ...arguments_) => {
  stopActiveSpinner();
  console.log(`${chalk.gray('›')} ${chalk.gray(message)}`, ...arguments_);
};

const divider = () => {
  stopActiveSpinner();
  console.log(chalk.gray('─'.repeat(40)));
};

const blank = () => {
  stopActiveSpinner();
  console.log('');
};

const startSpinner = (text) => {
  stopActiveSpinner();
  const spinner = new Spinner(`${chalk.gray(text)} %s`);
  spinner.setSpinnerString(spinnerGlyphs);
  spinner.start();
  activeSpinner = spinner;

  const finalize = () => {
    if (activeSpinner === spinner) {
      spinner.stop(true);
      activeSpinner = null;
    } else {
      spinner.stop(true);
    }
  };

  return {
    fail: (message) => {
      finalize();
      error(message || text);
    },
    stop: finalize,
    succeed: (message) => {
      finalize();
      success(message || text);
    },
    update: (message) => {
      spinner.setSpinnerTitle(`${chalk.gray(message)} `);
    }
  };
};

export default {
  blank,
  detail,
  divider,
  error,
  headline,
  info,
  isVerbose,
  note,
  startSpinner,
  success,
  verbose,
  warn
};

export {
  blank,
  detail,
  divider,
  error,
  headline,
  info,
  isVerbose,
  note,
  setVerbose,
  startSpinner,
  success,
  verbose,
  warn};

