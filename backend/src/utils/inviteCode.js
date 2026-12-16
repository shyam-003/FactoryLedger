const crypto = require('crypto');

function generateInviteCode() {
  return 'COMP-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

async function generateUniqueInviteCode(prismaClient, maxAttempts = 10) {
  for (let i = 0; i < maxAttempts; i += 1) {
    const code = generateInviteCode();
    const existing = await prismaClient.company.findUnique({
      where: { invite_code: code },
      select: { id: true },
    });
    if (!existing) {
      return code;
    }
  }
  throw new Error('Failed to generate a unique company invite code');
}

module.exports = {
  generateInviteCode,
  generateUniqueInviteCode,
};
