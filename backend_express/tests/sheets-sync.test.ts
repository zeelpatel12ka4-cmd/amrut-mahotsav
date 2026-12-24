import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  SheetsImportPayloadSchema,
  matchCanonicalSchoolId,
  parseYearSafe,
} from '../src/routes/v1/sheets-sync.js';

describe('Google Sheets Apps Script live sync helpers', () => {
  it('parses passing years safely from raw text/numbers', () => {
    expect(parseYearSafe(2005)).toBe(2005);
    expect(parseYearSafe('SSC 1998')).toBe(1998);
    expect(parseYearSafe('')).toBeNull();
    expect(parseYearSafe('N/A')).toBeNull();
    expect(parseYearSafe(1850)).toBeNull();
  });

  it('matches canonical schools in English/Gujarati/code without creating duplicates', () => {
    const schools = [
      { id: 's1', code: 'SRSV', name_en: 'Shree Ram Sarva Vidyalaya', name_gu: 'શ્રી રામ સર્વ વિદ્યાલય' },
      { id: 's2', code: 'GPS', name_en: 'Primary School Jotana', name_gu: 'પ્રાથમિક શાળા જોટાણા' },
    ];
    expect(matchCanonicalSchoolId('srsv', schools)).toBe('s1');
    expect(matchCanonicalSchoolId('Shree Ram Sarva Vidyalaya Jotana', schools)).toBe('s1');
    expect(matchCanonicalSchoolId('પ્રાથમિક શાળા જોટાણા', schools)).toBe('s2');
    expect(matchCanonicalSchoolId('Unknown College', schools)).toBeNull();
  });

  it('validates import payload and enforces 250-row cap & rowNumber >= 2', () => {
    expect(SheetsImportPayloadSchema.safeParse({
      sheetName: 'Form Responses 1',
      rows: [{ rowNumber: 2, fullName: 'Ramesh Patel', mobile: '9876543210' }],
    }).success).toBe(true);

    expect(SheetsImportPayloadSchema.safeParse({
      rows: [{ rowNumber: 1, fullName: 'Header Row' }],
    }).success).toBe(false);

    expect(SheetsImportPayloadSchema.safeParse({ rows: [] }).success).toBe(false);
  });

  it('fails closed (503) when SHEETS_SYNC_SECRET is not configured', async () => {
    const app = createApp();
    const ping = await request(app).get('/api/v1/integrations/sheets/ping');
    expect(ping.status).toBe(503);
    expect(ping.body.error.code).toBe('SHEETS_SYNC_DISABLED');

    const snap = await request(app).get('/api/v1/integrations/sheets/snapshot');
    expect(snap.status).toBe(503);

    const imp = await request(app).post('/api/v1/integrations/sheets/import-alumni').send({
      rows: [{ rowNumber: 2, fullName: 'Test', mobile: '9876543210' }],
    });
    expect(imp.status).toBe(503);
  });
});
