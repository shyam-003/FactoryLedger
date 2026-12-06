const fs = require('fs');
const path = require('path');

const LOGS_DIR = process.env.LOG_DIR || path.join(__dirname, '../../logs');
const LOG_FILE = path.join(LOGS_DIR, 'app.log');

// Ensure logs directory exists
try {
  if (!fs.existsSync(LOGS_DIR)) {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
  }
} catch (err) {
  console.error('Failed to create logs directory:', err);
}

// Colors for terminal formatting
const colors = {
  reset: '\x1b[0m',
  info: '\x1b[36m', // Cyan
  warn: '\x1b[33m', // Yellow
  error: '\x1b[31m', // Red
  debug: '\x1b[90m', // Gray
};

const writeLog = (level, message, error = null) => {
  const timestamp = new Date().toISOString();
  let logText = `[${timestamp}] [${level.toUpperCase()}] ${message}`;
  let consoleText = `[${timestamp}] ${colors[level] || ''}[${level.toUpperCase()}]${colors.reset} ${message}`;

  if (error) {
    const errorDetails = error.stack ? error.stack : JSON.stringify(error);
    logText += `\nError Details: ${errorDetails}`;
    consoleText += `\n${colors.error}Error Details:${colors.reset} ${errorDetails}`;
  }

  // Only print warnings/errors to the console; info/debug still go to the log file.
  if (level === 'warn' || level === 'error') {
    console.log(consoleText);
  }

  // Append to log file asynchronously
  fs.appendFile(LOG_FILE, logText + '\n', (err) => {
    if (err) {
      console.error('Failed to write to log file:', err);
    }
  });
};

const logger = {
  info: (msg) => writeLog('info', msg),
  warn: (msg) => writeLog('warn', msg),
  error: (msg, err) => writeLog('error', msg, err),
  debug: (msg) => writeLog('debug', msg),
};

module.exports = logger;
