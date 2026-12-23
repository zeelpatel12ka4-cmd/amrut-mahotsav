import fs from 'node:fs';
import path from 'node:path';
import { renderQrSvg, generateOpaqueQrToken, buildQrVerificationUrl } from '../src/utils/qr-crypto.js';
import { renderIdCardsPdf, renderIdCardsPreviewPng, closePdfBrowser } from '../src/integrations/pdf/pdf-renderer.js';

async function run(): Promise<void> {
  const qrSvg = await renderQrSvg(buildQrVerificationUrl(generateOpaqueQrToken()));
  const sampleCard = {
    registrationId: 'AM26-000001',
    fullName: 'પટેલ રમેશભાઈ — અભ્યાસ / શૈક્ષણિક / વ્યવસાય QA',
    schoolNameGu: 'શ્રી જાનકી કન્યા વિદ્યાલય',
    schoolNameEn: 'Shree Janki Kanya Vidyalaya',
    lastStudyYear: 2005,
    qrSvg,
    eventDay1: '2026-12-26',
    eventDay2: '2026-12-27',
    mobileVerified: false,
  };
  const outDir = path.resolve(process.cwd(), '../docs/reports');
  fs.mkdirSync(outDir, { recursive: true });
  const pdfBuf = await renderIdCardsPdf([sampleCard], { preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148 }, false);
  fs.writeFileSync(path.join(outDir, 'sample_gujarati_id_card.pdf'), pdfBuf);
  await renderIdCardsPreviewPng([sampleCard], path.join(outDir, 'sample_gujarati_id_card.png'));
  await closePdfBrowser();
  console.log(`Generated Gujarati ID card PDF (${pdfBuf.byteLength} bytes) and PNG preview.`);
}

void run().catch((err) => { console.error(err); process.exit(1); });
