export interface IdCardData {
  registrationId: string;
  fullName: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  qrSvg: string;
  eventDay1: string;
  eventDay2: string;
  mobileVerified: boolean;
}

export interface CardLayoutConfig {
  preset: 'CR80_8UP_A4' | 'A6_4UP_A4';
  widthMm: number;
  heightMm: number;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCardHtml(card: IdCardData, compact: boolean): string {
  return `
  <article class="id-card ${compact ? 'cr80' : 'a6'}">
    <div class="card-stripe"></div>
    <header class="card-header">
      <div class="legacy-pill">1952 – 2026</div>
      <div class="brand-gu">અમૃત મહોત્સવ ૨૦૨૬</div>
      <div class="brand-en">AMRUT MAHOTSAV 2026</div>
      <div class="campus">Jotana Kelavani Mandal • Reunion Pass</div>
    </header>
    <main class="card-body">
      <div class="reg-badge">${escapeHtml(card.registrationId)}</div>
      <div class="attendee-name">${escapeHtml(card.fullName)}</div>
      <div class="meta-grid">
        <div class="meta-row">
          <span class="lbl">શાળા / School</span>
          <span class="val">${escapeHtml(card.schoolNameGu)}</span>
          ${card.schoolNameEn && card.schoolNameEn !== card.schoolNameGu ? `<span class="val-sub">${escapeHtml(card.schoolNameEn)}</span>` : ''}
        </div>
        <div class="meta-row">
          <span class="lbl">અભ્યાસ પૂર્ણ વર્ષ / Last Study Year</span>
          <span class="val">${escapeHtml(card.lastStudyYear ? String(card.lastStudyYear) : '—')}</span>
        </div>
      </div>
      <div class="qr-box">
        ${card.qrSvg}
        <div class="qr-caption">Valid for ${escapeHtml(card.eventDay1)} &amp; ${escapeHtml(card.eventDay2)}</div>
      </div>
    </main>
    <footer class="card-footer">
      <span>${card.mobileVerified ? 'Verified Contact' : 'Unverified Mobile • Show at Desk'}</span>
      <span>No Photo Required</span>
    </footer>
  </article>`;
}

/**
 * Photo-free Gujarati-compatible HTML/CSS template for single & bulk A4 ID cards.
 * Uses locally embedded @fontsource/noto-sans-gujarati WOFF2 so HarfBuzz shapes
 * Gujarati conjuncts (અભ્યાસ, શૈક્ષણિક, વ્યવસાય) accurately across every OS.
 */
export function buildIdCardDocumentHtml(
  cards: IdCardData[],
  layout: CardLayoutConfig,
  fontFacesCss: string,
  bulkSheet: boolean,
): string {
  const isCr80 = layout.preset === 'CR80_8UP_A4';
  const pageRule = bulkSheet
    ? '@page { size: A4 portrait; margin: 8mm; }'
    : `@page { size: ${layout.widthMm}mm ${layout.heightMm}mm; margin: 0; }`;

  const bodyCards = cards.map((c) => renderCardHtml(c, isCr80)).join('\n');

  return `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="utf-8" />
<title>Amrut Mahotsav 2026 — ID Card${bulkSheet ? 's' : ''}</title>
<style>
  ${fontFacesCss}
  ${pageRule}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Noto Sans Gujarati', 'Segoe UI', system-ui, sans-serif;
    background: ${bulkSheet ? '#ffffff' : '#faf6f0'};
    color: #1f1417;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    ${bulkSheet
      ? `display: grid; grid-template-columns: repeat(2, 1fr); gap: 5mm; justify-items: center; align-items: start;`
      : `display: flex; justify-content: center; align-items: center; min-height: 100vh;`}
  }
  .id-card {
    background: #fffdf9;
    border: 1.5px solid #6b1426;
    border-radius: 10px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    break-inside: avoid;
    page-break-inside: avoid;
    position: relative;
  }
  .id-card.a6 { width: 96mm; height: 138mm; }
  .id-card.cr80 { width: 85.6mm; height: 54mm; }
  .card-stripe { height: 5px; background: linear-gradient(90deg, #6b1426, #c8962e, #6b1426); }
  .card-header {
    background: linear-gradient(160deg, #5e1020 0%, #861c32 100%);
    color: #fff8ed;
    text-align: center;
    padding: 10px 10px 8px;
  }
  .legacy-pill {
    display: inline-block;
    font-size: 9px;
    letter-spacing: 1.2px;
    font-weight: 700;
    color: #3d1118;
    background: #e7c268;
    border-radius: 999px;
    padding: 1px 10px;
    margin-bottom: 4px;
  }
  .brand-gu { font-size: 17px; font-weight: 700; line-height: 1.3; }
  .brand-en { font-size: 10px; font-weight: 600; letter-spacing: 1.4px; color: #f6e1ad; margin-top: 1px; }
  .campus { font-size: 8.5px; opacity: 0.88; margin-top: 2px; }
  .card-body {
    flex: 1;
    padding: 14px 14px 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    text-align: center;
    gap: 8px;
  }
  .reg-badge {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.8px;
    color: #6b1426;
    background: #f5e6c8;
    border: 1px solid #d7b159;
    border-radius: 6px;
    padding: 2px 12px;
  }
  .attendee-name {
    font-size: 16px;
    font-weight: 700;
    color: #1f1417;
    line-height: 1.35;
    max-width: 100%;
    word-break: break-word;
  }
  .meta-grid {
    width: 100%;
    border-top: 1px dashed #d8c7a9;
    border-bottom: 1px dashed #d8c7a9;
    padding: 6px 2px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .meta-row { display: flex; flex-direction: column; align-items: center; }
  .lbl { font-size: 8px; text-transform: uppercase; letter-spacing: 0.5px; color: #7a5c54; font-weight: 600; }
  .val { font-size: 11px; font-weight: 600; color: #2a181c; line-height: 1.35; }
  .val-sub { font-size: 9px; color: #5c4045; }
  .qr-box {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
  }
  .qr-box svg { width: 40mm; height: 40mm; border: 1px solid #e6d7bd; border-radius: 8px; padding: 3px; background: #fff; }
  .qr-caption { font-size: 8px; color: #5c4045; font-weight: 500; }
  .card-footer {
    background: #f5ece0;
    border-top: 1px solid #e5d5bc;
    padding: 5px 10px;
    font-size: 7.5px;
    color: #5c4045;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>
  <div class="sheet">
    ${bodyCards}
  </div>
</body>
</html>`;
}
