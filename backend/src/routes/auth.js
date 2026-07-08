const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();

const generateInviteCode = () => {
  return 'COMP-' + Math.random().toString(36).substring(2, 8).toUpperCase();
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Register
router.post('/register', async (req, res) => {
  console.log("REGISTER HIT");
  const { email, password, name, role, company_name, invite_code } = req.body;
  try {
    if (!email || !password || !name || !role) {
      return res.status(400).json({ error: 'Please provide email, password, name, and role.' });
    }
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered.' });
    }

    let companyId;
    if (role === 'OWNER') {
      if (!company_name) {
        return res.status(400).json({ error: 'Company name is required for owners.' });
      }
      // Create company
      const company = await prisma.company.create({
        data: {
          name: company_name,
          invite_code: generateInviteCode(),
        },
      });
      companyId = company.id;
    } else if (role === 'ACCOUNTANT') {
      if (!invite_code) {
        return res.status(400).json({ error: 'Invite code is required for accountants.' });
      }
      const company = await prisma.company.findUnique({
        where: { invite_code },
      });
      if (!company) {
        return res.status(400).json({ error: 'Invalid company invite code.' });
      }
      companyId = company.id;
    } else {
      return res.status(400).json({ error: 'Invalid role.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name,
        role,
        company_id: companyId,
      },
      include: {
        company: true,
      },
    });

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, company_id: user.company_id, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        company: {
          name: user.company.name,
          invite_code: user.company.invite_code,
        },
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

// Login
router.post('/login', async (req, res) => {
  console.log("LOGIN HIT");
  const { email, password } = req.body;
  try {
    if (!email || !password) {
      return res.status(400).json({ error: 'Please provide email and password.' });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { company: true },
    });
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, company_id: user.company_id, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        company: {
          name: user.company.name,
          invite_code: user.company.invite_code,
        },
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed.' });
  }
});

// Get profile
router.get('/me', auth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { company: true },
    });
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      company: {
        name: user.company.name,
        invite_code: user.company.invite_code,
      },
    });
  } catch (error) {
    console.error('Fetch profile error:', error);
    res.status(500).json({ error: 'Failed to fetch profile.' });
  }
});

module.exports = router;
