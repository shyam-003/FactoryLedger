const startOfDay = (value) => {
  const date = value ? new Date(value) : new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

const isFutureDate = (value) => startOfDay(value) > startOfDay();

const normalizeText = (value) => (value || '').trim().toLowerCase();

const sameText = (left, right) => normalizeText(left) === normalizeText(right);

const sameOptionalText = (left, right) => normalizeText(left || '') === normalizeText(right || '');

const requireNotFutureDate = (res, value, label = 'Date') => {
  if (value && isFutureDate(value)) {
    res.status(400).json({ error: `${label} cannot be in the future` });
    return false;
  }
  return true;
};

const requireOwner = (req, res) => {
  if (!req.user || req.user.role !== 'OWNER') {
    res.status(403).json({ error: 'Access denied. Owner privileges required.' });
    return false;
  }
  return true;
};

module.exports = {
  normalizeText,
  requireNotFutureDate,
  requireOwner,
  sameOptionalText,
  sameText,
  startOfDay
};
