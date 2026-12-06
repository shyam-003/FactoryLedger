const { calculateTaxBreakdown } = require('./tax');

describe('calculateTaxBreakdown', () => {
  test('supports legacy total_amount-only payload', () => {
    expect(calculateTaxBreakdown({ total_amount: '1500.50' })).toEqual({
      value: {
        taxable_amount: 1500.5,
        cgst_rate: 0,
        cgst_amount: 0,
        sgst_rate: 0,
        sgst_amount: 0,
        igst_rate: 0,
        igst_amount: 0,
        transport_amount: 0,
        round_off: 0,
        total_amount: 1500.5
      }
    });
  });

  test('computes CGST 9% + SGST 9% + transport (untaxed) + auto round-off up', () => {
    // 1000.50 -> cgst 90.05, sgst 90.05, transport 50 => 1230.60 -> round +0.40 => 1231
    expect(
      calculateTaxBreakdown({
        taxable_amount: '1000.50',
        cgst_rate: '9',
        sgst_rate: '9',
        transport_amount: '50',
        auto_round_off: true
      })
    ).toEqual({
      value: {
        taxable_amount: 1000.5,
        cgst_rate: 9,
        cgst_amount: 90.05,
        sgst_rate: 9,
        sgst_amount: 90.05,
        igst_rate: 0,
        igst_amount: 0,
        transport_amount: 50,
        round_off: 0.4,
        total_amount: 1231
      }
    });
  });

  test('computes auto round-off down (negative round_off)', () => {
    // 1000.20 * 9% = 90.02 each => 1180.24 -> round -0.24 => 1180
    expect(
      calculateTaxBreakdown({
        taxable_amount: 1000.2,
        cgst_rate: 9,
        sgst_rate: 9,
        auto_round_off: true
      })
    ).toEqual({
      value: {
        taxable_amount: 1000.2,
        cgst_rate: 9,
        cgst_amount: 90.02,
        sgst_rate: 9,
        sgst_amount: 90.02,
        igst_rate: 0,
        igst_amount: 0,
        transport_amount: 0,
        round_off: -0.24,
        total_amount: 1180
      }
    });
  });

  test('computes IGST without CGST/SGST', () => {
    expect(
      calculateTaxBreakdown({
        taxable_amount: 2000,
        igst_rate: 18,
        transport_amount: 150.25,
        auto_round_off: false
      })
    ).toEqual({
      value: {
        taxable_amount: 2000,
        cgst_rate: 0,
        cgst_amount: 0,
        sgst_rate: 0,
        sgst_amount: 0,
        igst_rate: 18,
        igst_amount: 360,
        transport_amount: 150.25,
        round_off: 0,
        total_amount: 2510.25
      }
    });
  });

  test('allows explicit manual CGST/SGST and negative round_off overrides', () => {
    expect(
      calculateTaxBreakdown({
        taxable_amount: 1000.5,
        cgst_rate: 9,
        cgst_amount: 90.04,
        sgst_rate: 9,
        sgst_amount: 90.04,
        round_off: -0.58
      })
    ).toEqual({
      value: {
        taxable_amount: 1000.5,
        cgst_rate: 9,
        cgst_amount: 90.04,
        sgst_rate: 9,
        sgst_amount: 90.04,
        igst_rate: 0,
        igst_amount: 0,
        transport_amount: 0,
        round_off: -0.58,
        total_amount: 1180
      }
    });
  });

  test('applies GST on (taxable + transport) when gst_on_transport is true', () => {
    // (1000 + 200) * 9% = 108 each => 1000 + 200 + 108 + 108 = 1416
    expect(
      calculateTaxBreakdown({
        taxable_amount: 1000,
        transport_amount: 200,
        cgst_rate: 9,
        sgst_rate: 9,
        gst_on_transport: true
      })
    ).toEqual({
      value: {
        taxable_amount: 1000,
        cgst_rate: 9,
        cgst_amount: 108,
        sgst_rate: 9,
        sgst_amount: 108,
        igst_rate: 0,
        igst_amount: 0,
        transport_amount: 200,
        round_off: 0,
        total_amount: 1416
      }
    });
  });

  test('rejects combining CGST/SGST with IGST', () => {
    const result = calculateTaxBreakdown({
      taxable_amount: 1000,
      cgst_rate: 9,
      sgst_rate: 9,
      igst_rate: 18
    });
    expect(result.error).toMatch(/both CGST\/SGST and IGST/i);
  });

  test('rejects amounts with more than 2 decimal places', () => {
    expect(calculateTaxBreakdown({ taxable_amount: '100.123' }).error).toMatch(/2 decimal/i);
    expect(calculateTaxBreakdown({ taxable_amount: '100', transport_amount: '10.999' }).error).toMatch(/2 decimal/i);
    expect(calculateTaxBreakdown({ taxable_amount: '100', round_off: '-0.125' }).error).toMatch(/2 decimal/i);
  });
});
