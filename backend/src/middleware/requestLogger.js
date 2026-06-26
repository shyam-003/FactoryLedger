const logger = require('../utils/logger');

const requestLogger = (req, res, next) => {
  const start = Date.now();
  const { method, originalUrl } = req;
  const ip = req.ip || req.connection.remoteAddress || 'unknown';

  res.on('finish', () => {
    const duration = Date.now() - start;
    const { statusCode } = res;
    const userEmail = req.user ? ` (${req.user.email})` : '';
    
    // Choose status indicator
    let statusText = `${statusCode}`;
    
    const message = `${method} ${originalUrl} - Status: ${statusText} - Duration: ${duration}ms - IP: ${ip}${userEmail}`;

    if (statusCode >= 500) {
      logger.error(message);
    } else if (statusCode >= 400) {
      logger.warn(message);
    } else {
      logger.info(message);
    }
  });

  next();
};

module.exports = requestLogger;
