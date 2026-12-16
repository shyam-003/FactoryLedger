const jwt = require('jsonwebtoken');

jest.mock('../db', () => ({
  user: {
    findUnique: jest.fn(),
  },
  company: {
    findUnique: jest.fn(),
  },
}));

const prisma = require('../db');
const { auth, authOnly, isSuperAdmin } = require('./auth');

function makeRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('auth middleware', () => {
  const origSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-key';
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      password_changed_at: null,
    });
  });

  afterAll(() => {
    process.env.JWT_SECRET = origSecret;
  });

  test('authOnly + isSuperAdmin allows SUPER_ADMIN without company_id', async () => {
    const token = jwt.sign(
      { id: 'admin-1', email: 'admin@app.com', role: 'SUPER_ADMIN', company_id: null, name: 'Creator' },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = jest.fn();

    await authOnly(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user.role).toBe('SUPER_ADMIN');

    const next2 = jest.fn();
    isSuperAdmin(req, res, next2);
    expect(next2).toHaveBeenCalledTimes(1);
  });

  test('auth blocks SUPER_ADMIN from company-scoped endpoints', async () => {
    const token = jwt.sign(
      { id: 'admin-1', email: 'admin@app.com', role: 'SUPER_ADMIN', company_id: null, name: 'Creator' },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = jest.fn();

    await auth(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  test('auth blocks PENDING company with COMPANY_PENDING code', async () => {
    prisma.company.findUnique.mockResolvedValue({
      id: 'comp-1',
      approval_status: 'PENDING',
      rejection_reason: null,
    });
    const token = jwt.sign(
      { id: 'u-1', email: 'owner@acme.com', role: 'OWNER', company_id: 'comp-1', name: 'Owner' },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = jest.fn();

    await auth(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'COMPANY_PENDING' }));
  });

  test('auth blocks REJECTED company with COMPANY_REJECTED code and reason', async () => {
    prisma.company.findUnique.mockResolvedValue({
      id: 'comp-2',
      approval_status: 'REJECTED',
      rejection_reason: 'Not authorized',
    });
    const token = jwt.sign(
      { id: 'u-2', email: 'owner2@acme.com', role: 'OWNER', company_id: 'comp-2', name: 'Owner2' },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = jest.fn();

    await auth(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'COMPANY_REJECTED', reason: 'Not authorized' })
    );
  });

  test('auth passes APPROVED company', async () => {
    prisma.company.findUnique.mockResolvedValue({
      id: 'comp-3',
      approval_status: 'APPROVED',
      rejection_reason: null,
    });
    const token = jwt.sign(
      { id: 'u-3', email: 'owner3@acme.com', role: 'OWNER', company_id: 'comp-3', name: 'Owner3' },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = jest.fn();

    await auth(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('auth rejects JWT minted before password_changed_at', async () => {
    const oldIat = Math.floor(Date.now() / 1000) - 120;
    prisma.user.findUnique.mockResolvedValue({
      id: 'u-4',
      password_changed_at: new Date(),
    });
    const token = jwt.sign(
      { id: 'u-4', email: 'owner4@acme.com', role: 'OWNER', company_id: 'comp-4', name: 'Owner4', iat: oldIat },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = jest.fn();

    await auth(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.stringContaining('Password was recently changed') })
    );
  });
});
