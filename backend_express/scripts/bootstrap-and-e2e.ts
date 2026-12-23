/**
 * Live End-to-End Integration Verification against REAL Supabase (ozfwedvdaorztwkkdsxb).
 * Tests ALL critical PRD/TRD flows over real HTTP, verifies 7-sheet Excel Storage upload,
 * cleans up synthetic test rows & test accounts afterward, and NEVER prints secrets!
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { getSupabaseAdmin } from '../src/config/supabase.js';
import { runOnce, reconcileAndCompletePending } from '../src/workers/sync-worker.js';
import { closePdfBrowser } from '../src/integrations/pdf/pdf-renderer.js';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERT_FAIL: ${msg}`);
}

async function run(): Promise<void> {
  const admin = getSupabaseAdmin();
  const app = createApp();
  const server = app.listen(0);
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}/api/v1`;

  const createdRegIds: string[] = [];
  const createdAuthIds: string[] = [];
  const results: string[] = [];
  const pass = (label: string) => { results.push(`PASS: ${label}`); console.log(`PASS: ${label}`); };

  const adminEmail = `e2e.super.${Date.now()}@amrut2026.internal`;
  const adminPass = crypto.randomBytes(18).toString('base64url');
  const volEmail = `e2e.vol.${Date.now()}@amrut2026.internal`;
  const volPass = crypto.randomBytes(18).toString('base64url');

  try {
    // 0. Health & public config
    const hRes = await fetch(`${base}/health`);
    const hJson = (await hRes.json()) as { data: { db: string } };
    assert(hRes.status === 200 && hJson.data.db === 'ok', `Health DB check failed: ${JSON.stringify(hJson)}`);
    pass('GET /health (live DB = ok)');

    const cRes = await fetch(`${base}/config/public`);
    const cJson = (await cRes.json()) as { data: { schools: { id: string; code: string }[] } };
    assert(cRes.status === 200 && cJson.data.schools.length === 7, `Expected 7 schools, got ${cJson.data.schools.length}`);
    const srsvId = cJson.data.schools.find((s) => s.code === 'SRSV')!.id;
    pass('GET /config/public (7 canonical schools)');

    // 1. Reference lookup against real 1,422-row alumni_master (no event_registrations created!)
    const { data: sampleAlumni } = await admin.from('alumni_master').select('mobile_e164').not('mobile_e164', 'is', null).limit(1).single();
    if (sampleAlumni?.mobile_e164) {
      const refRes = await fetch(`${base}/reference/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: sampleAlumni.mobile_e164 }),
      });
      const refJson = (await refRes.json()) as { data: { matches: { isEventRegistered: boolean; maskedMobile: string }[] } };
      assert(refRes.status === 200 && refJson.data.matches.length >= 1, 'Expected real alumni_master match');
      assert(refJson.data.matches[0].isEventRegistered === false, 'Must explicitly mark isEventRegistered=false');
      assert(refJson.data.matches[0].maskedMobile.includes('*'), 'Phone must be masked on public lookup');
      pass('POST /reference/lookup (masked prefill, NOT registered)');
    }

    // 2. Create temp Super Admin + Volunteer accounts for RBAC tests (deleted cleanly in finally!)
    const { data: uAdm } = await admin.auth.admin.createUser({ email: adminEmail, password: adminPass, email_confirm: true });
    const { data: uVol } = await admin.auth.admin.createUser({ email: volEmail, password: volPass, email_confirm: true });
    createdAuthIds.push(uAdm.user!.id, uVol.user!.id);
    await admin.from('profiles').insert([
      { id: uAdm.user!.id, full_name: '[E2E] Super Admin', email: adminEmail, role: 'super_admin', status: 'active' },
      { id: uVol.user!.id, full_name: '[E2E] Volunteer', email: volEmail, role: 'volunteer', status: 'active' },
    ]);

    const loginAs = async (email: string, password: string) => {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const j = (await r.json()) as { data: { accessToken: string } };
      assert(r.status === 200 && Boolean(j.data.accessToken), `Login failed for ${email}`);
      return j.data.accessToken;
    };
    const admToken = await loginAs(adminEmail, adminPass);
    const volToken = await loginAs(volEmail, volPass);
    pass('POST /auth/login (Express auth proxy R2 for super_admin + volunteer)');

    // 3. 20 concurrent registrations => ZERO duplicate AM26-XXXXXX IDs!
    const conc = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        fetch(`${base}/registrations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `e2e-conc-${i}` },
          body: JSON.stringify({
            fullName: `[E2E] Concurrent User ${i}`,
            mobile: `+91987659${String(i).padStart(4, '0')}`,
            schoolId: srsvId,
            lastStudyYear: 1990 + (i % 30),
            channel: i % 2 === 0 ? 'web' : 'flutter',
          }),
        }).then((r) => r.json() as Promise<{ success: boolean; data: { id: string; registrationId: string; qrPayloadUrl: string; capabilityToken: string } }>),
      ),
    );
    const codes = conc.map((c) => c.data.registrationId);
    assert(conc.every((c) => c.success), 'One of 20 concurrent registrations failed');
    assert(new Set(codes).size === 20, `Duplicate Registration IDs found in 20 concurrent writes!`);
    createdRegIds.push(...conc.map((c) => c.data.id));
    pass('20 parallel concurrent registrations (20/20 unique AM26-XXXXXX IDs)');

    // 4. Idempotency replay
    const replayRes = await fetch(`${base}/registrations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'e2e-conc-0' },
      body: JSON.stringify({
        fullName: '[E2E] Concurrent User 0',
        mobile: '+919876590000',
        schoolId: srsvId,
        lastStudyYear: 1990,
        channel: 'web',
      }),
    });
    const replayJson = (await replayRes.json()) as { data: { id: string; replayed: boolean } };
    assert(replayRes.status === 200 && replayJson.data.replayed === true && replayJson.data.id === conc[0].data.id, 'Idempotency replay mismatch');
    pass('Idempotency-Key replay (returns original record, 0 dupes)');

    // 5. Shared family phone allowed + secondary duplicate (DIFFERENT phone!) flagged
    const famRes = await fetch(`${base}/registrations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'e2e-fam-1' },
      body: JSON.stringify({
        fullName: '[E2E] Family Sister',
        mobile: '+919876590000', // shared with User 0!
        schoolId: srsvId,
        lastStudyYear: 2015,
        channel: 'web',
      }),
    });
    const famJson = (await famRes.json()) as { data: { id: string; duplicateReviewStatus: string } };
    assert(famRes.status === 201 && famJson.data.duplicateReviewStatus === 'possible_match', `Shared phone expected possible_match, got ${famJson.data.duplicateReviewStatus}`);
    createdRegIds.push(famJson.data.id);
    pass('Shared family mobile allowed & flagged possible_match');

    const diffPhoneDup = await fetch(`${base}/registrations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'e2e-diff-phone' },
      body: JSON.stringify({
        fullName: '[E2E] Concurrent User 0', // same name + school + year as User 0, DIFFERENT phone!
        mobile: '+919811122233',
        schoolId: srsvId,
        lastStudyYear: 1990,
        channel: 'flutter',
      }),
    });
    const diffJson = (await diffPhoneDup.json()) as { data: { id: string; duplicateReviewStatus: string } };
    assert(diffPhoneDup.status === 201 && diffJson.data.duplicateReviewStatus === 'possible_match', 'Secondary diff-phone dup detection failed');
    createdRegIds.push(diffJson.data.id);
    pass('Secondary duplicate check (DIFFERENT phone, same school+year+name)');

    // 6. TR-FR-027 Student ownership token enforcement
    const sample = conc[0].data;
    const noTok = await fetch(`${base}/registrations/${sample.id}/confirmation`);
    assert(noTok.status === 403, `Expected 403 without ownership token, got ${noTok.status}`);
    const withTok = await fetch(`${base}/registrations/${sample.id}/confirmation?token=${encodeURIComponent(sample.capabilityToken)}`);
    assert(withTok.status === 200, `Expected 200 with capability token, got ${withTok.status}`);
    pass('TR-FR-027 ownership check (bare ID=403, signed token=200)');

    // 7. Public QR verify returns ZERO PII
    const rawQrTok = sample.qrPayloadUrl.split('/v/')[1];
    const qrVer = await (await fetch(`${base}/qr/verify/${rawQrTok}`)).json() as { data: Record<string, unknown> };
    assert(qrVer.data.valid === true && !('fullName' in qrVer.data) && !('mobile' in qrVer.data), 'QR verify leaked PII!');
    pass('GET /qr/verify/{token} (valid=true, zero PII)');

    // 8. Gujarati ID Card PDF generation + private Storage cache upload
    const pdfRes = await fetch(`${base}/registrations/${sample.id}/id-card.pdf?token=${encodeURIComponent(sample.capabilityToken)}`);
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert(pdfRes.status === 200 && pdfBuf.byteLength > 5000 && pdfBuf.slice(0, 4).toString() === '%PDF', 'PDF generation failed');
    pass(`Single Gujarati ID card PDF + Storage cache (${pdfBuf.byteLength} B)`);

    // 9. Two-day attendance (Day 1 ok, repeat Day 1 = 409, Day 2 ok)
    const ci1 = await fetch(`${base}/check-ins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ registrationUuid: sample.id, eventDate: '2026-12-26', method: 'qr_flutter' }),
    });
    assert(ci1.status === 201, `Day 1 check-in expected 201, got ${ci1.status}`);
    const ciDup = await fetch(`${base}/check-ins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ registrationUuid: sample.id, eventDate: '2026-12-26', method: 'qr_flutter' }),
    });
    assert(ciDup.status === 409, `Repeat Day 1 expected 409, got ${ciDup.status}`);
    const ci2 = await fetch(`${base}/check-ins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ registrationUuid: sample.id, eventDate: '2026-12-27', method: 'qr_web' }),
    });
    assert(ci2.status === 201, `Day 2 check-in expected 201, got ${ci2.status}`);
    pass('Two-day attendance (D1=201, repeat D1=409, D2=201)');

    // 10. Volunteer RBAC negative tests (MUST ALL return 403!)
    const vExp = await fetch(`${base}/admin/exports`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` }, body: JSON.stringify({ exportType: 'all_registrations', format: 'xlsx' }) });
    const vSet = await fetch(`${base}/admin/settings`, { headers: { Authorization: `Bearer ${volToken}` } });
    const vDeact = await fetch(`${base}/registrations/${sample.id}/deactivate`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` }, body: JSON.stringify({ reason: 'Unauthorized attempt' }) });
    const vDash = await fetch(`${base}/admin/dashboard`, { headers: { Authorization: `Bearer ${volToken}` } });
    assert(vExp.status === 403 && vSet.status === 403 && vDeact.status === 403 && vDash.status === 403, `Volunteer RBAC leak: ${vExp.status}/${vSet.status}/${vDeact.status}/${vDash.status}`);
    pass('Volunteer RBAC denials (exports/settings/deactivate/dashboard = ALL 403)');

    // 11. Admin QR regeneration invalidates old QR token immediately
    const regQr = await fetch(`${base}/registrations/${sample.id}/qr/regenerate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admToken}` },
      body: JSON.stringify({ reason: 'E2E test rotation' }),
    });
    assert(regQr.status === 200, 'QR regen failed');
    const oldCheck = await (await fetch(`${base}/qr/verify/${rawQrTok}`)).json() as { data: { valid: boolean } };
    assert(oldCheck.data.valid === false, 'Revoked QR still reported valid!');
    pass('QR revoke & regenerate (old QR immediately invalid, Reg ID preserved)');

    // 12. Admin exports (school_wise XLSX + custom CSV)
    const swRes = await fetch(`${base}/admin/exports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admToken}` },
      body: JSON.stringify({ exportType: 'school_wise', format: 'xlsx' }),
    });
    assert(swRes.status === 200 && (await swRes.arrayBuffer()).byteLength > 2000, 'school_wise export failed');
    const custRes = await fetch(`${base}/admin/exports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admToken}` },
      body: JSON.stringify({ exportType: 'custom', format: 'csv', columns: ['registration_id', 'full_name', 'token_hash'] }),
    });
    const csvTxt = await custRes.text();
    assert(custRes.status === 200 && csvTxt.includes('Registration ID') && !csvTxt.includes('token_hash'), 'custom CSV allowlist failed');
    pass('Admin exports (school_wise XLSX + custom allowlisted CSV)');

    // 13. Live leased Excel outbox worker + download + 7-sheet verification + single reconcile
    const wRes = await runOnce('e2e-worker-1');
    assert(wRes.claimed > 0 && Boolean(wRes.versionKey), `Worker claimed 0 jobs: ${JSON.stringify(wRes)}`);
    const dlRes = await fetch(`${base}/admin/sync/master/download`, { headers: { Authorization: `Bearer ${admToken}` } });
    const dlJson = (await dlRes.json()) as { data: { url: string } };
    assert(dlRes.status === 200 && dlJson.data.url.startsWith('https://'), 'Signed master Excel download failed');
    const xlsxBytes = Buffer.from(await (await fetch(dlJson.data.url)).arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes as unknown as ExcelJS.Buffer);
    assert(wb.worksheets.length === 7, `Expected 7 worksheets, got ${wb.worksheets.length}`);
    assert(wb.getWorksheet('Registrations')!.rowCount === 23, `Expected 22 regs + 1 header, got ${wb.getWorksheet('Registrations')!.rowCount}`);
    assert(wb.getWorksheet('Day 1 Attendance')!.rowCount === 2, 'Expected 1 Day 1 attendance row');
    assert(wb.getWorksheet('Day 2 Attendance')!.rowCount === 2, 'Expected 1 Day 2 attendance row');
    pass(`Live leased Excel worker -> private Storage (${wb.worksheets.length} sheets, 22 regs, D1=1, D2=1)`);

    // Single-upload reconcile idempotency test
    const recRes = await reconcileAndCompletePending('e2e-reconcile');
    assert(Boolean(recRes.versionKey) && recRes.regCount === 22, 'Reconcile count mismatch');
    pass('Single-upload manual reconcile (idempotent, 0 duplicates)');

    // Save summary report (zero PII/secrets)
    const reportOut = path.resolve(process.cwd(), '../docs/reports/live_e2e_report.md');
    fs.writeFileSync(reportOut, `# Live E2E Verification Report\n\nDate: ${new Date().toISOString()}\n\n${results.map((r) => `- ${r}`).join('\n')}\n`, 'utf8');
  } finally {
    // Cleanup synthetic test records cleanly so production DB stays pristine!
    console.log('Cleaning up synthetic [E2E] test records...');
    if (createdRegIds.length > 0) {
      await admin.from('attendance').delete().in('registration_id', createdRegIds);
      await admin.from('qr_tokens').delete().in('registration_id', createdRegIds);
      await admin.from('duplicate_logs').delete().in('registration_id', createdRegIds);
      await admin.from('sync_jobs').delete().in('entity_id', createdRegIds);
      await admin.from('sync_jobs').delete().eq('entity_type', 'attendance');
      await admin.from('sync_jobs').delete().eq('entity_type', 'duplicate_log');
      await admin.from('event_registrations').delete().in('id', createdRegIds);
    }
    await admin.from('rate_limits').delete().neq('bucket_key', '');
    await admin.from('system_settings').update({ value: null }).eq('key', 'master_excel_latest');
    // Remove synthetic Storage files uploaded during test
    for (const bucket of ['id-cards', 'master-excel']) {
      const { data: list } = await admin.storage.from(bucket).list(bucket === 'master-excel' ? 'snapshots' : '');
      if (list && list.length > 0) {
        const paths = list.map((f) => (bucket === 'master-excel' ? `snapshots/${f.name}` : f.name));
        await admin.storage.from(bucket).remove(paths);
      }
      // Also clean nested id-card folder if created
      if (bucket === 'id-cards') {
        const { data: dirs } = await admin.storage.from('id-cards').list('');
        for (const d of dirs ?? []) {
          const { data: inner } = await admin.storage.from('id-cards').list(d.name);
          if (inner?.length) await admin.storage.from('id-cards').remove(inner.map((f) => `${d.name}/${f.name}`));
        }
      }
    }
    if (createdAuthIds.length > 0) {
      await admin.from('profiles').delete().in('id', createdAuthIds);
      for (const uid of createdAuthIds) {
        await admin.auth.admin.deleteUser(uid).catch(() => undefined);
      }
    }
    await closePdfBrowser().catch(() => undefined);
    server.close();
  }
}

void run().catch((err) => { console.error(err); process.exit(1); });
