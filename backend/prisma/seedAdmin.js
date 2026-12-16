const bcrypt = require('bcryptjs');
const loadEnv = require('../src/utils/loadEnv');

loadEnv();

const prisma = require('../src/db');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = (process.env.ADMIN_NAME || 'App Creator').trim();

  if (!email || !EMAIL_REGEX.test(email)) {
    console.error('Error: Set a valid ADMIN_EMAIL in your environment or backend/.env');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Error: Set ADMIN_PASSWORD (at least 8 characters) in your environment or backend/.env');
    process.exit(1);
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        name,
        password: hashedPassword,
        role: 'SUPER_ADMIN',
        company_id: null,
      },
    });
    console.log(`Updated existing SUPER_ADMIN account: ${email}`);
  } else {
    await prisma.user.create({
      data: {
        email,
        name,
        password: hashedPassword,
        role: 'SUPER_ADMIN',
        company_id: null,
      },
    });
    console.log(`Created SUPER_ADMIN account: ${email}`);
  }
}

seedAdmin()
  .catch((err) => {
    console.error('Failed to seed SUPER_ADMIN:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
