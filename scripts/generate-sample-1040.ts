/**
 * Generate a realistic synthetic Form 1040 PDF the regex parser can read.
 *
 * Persona: Alex Sample, single, age 34, W-2 employee with employer 401(k),
 *          HDHP enrolled, ~$95K wages, modest interest/dividends. This profile
 *          triggers most strategies (401(k) max, IRA, HSA, Saver's Credit
 *          excluded by income, TLH n/a since no losses).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import PDFDocument from 'pdfkit';

interface Field {
  line: string;
  label: string;
  amount?: number | string;
}

const TAX_YEAR = 2024;

const FIELDS: Field[] = [
  { line: '1a', label: 'Total amount from Form(s) W-2, box 1', amount: 95000 },
  { line: '1z', label: 'Total wages (lines 1a + 1h)', amount: 95000 },
  { line: '2a', label: 'Tax-exempt interest', amount: 0 },
  { line: '2b', label: 'Taxable interest', amount: 420 },
  { line: '3a', label: 'Qualified dividends', amount: 1800 },
  { line: '3b', label: 'Ordinary dividends', amount: 2100 },
  { line: '4a', label: 'IRA distributions', amount: 0 },
  { line: '4b', label: 'IRA distributions (taxable)', amount: 0 },
  { line: '5a', label: 'Pensions and annuities', amount: 0 },
  { line: '5b', label: 'Pensions and annuities (taxable)', amount: 0 },
  { line: '6a', label: 'Social security benefits', amount: 0 },
  { line: '6b', label: 'Social security benefits (taxable)', amount: 0 },
  { line: '7', label: 'Capital gain or (loss). Attach Schedule D if required', amount: 350 },
  { line: '8', label: 'Other income from Schedule 1, line 10', amount: 0 },
  { line: '9', label: 'Total income. Add lines 1z, 2b, 3b, 4b, 5b, 6b, 7, and 8', amount: 97870 },
  { line: '10', label: 'Adjustments to income from Schedule 1, line 26', amount: 4300 },
  { line: '11', label: 'Adjusted gross income. Subtract line 10 from line 9', amount: 93570 },
  { line: '12', label: 'Standard deduction or itemized deductions', amount: 14600 },
  { line: '13', label: 'Qualified business income deduction from Form 8995', amount: 0 },
  { line: '14', label: 'Add lines 12 and 13', amount: 14600 },
  { line: '15', label: 'Taxable income. Subtract line 14 from line 11', amount: 78970 },
  { line: '16', label: 'Tax (see instructions)', amount: 12453 },
  { line: '17', label: 'Amount from Schedule 2, line 3', amount: 0 },
  { line: '18', label: 'Add lines 16 and 17', amount: 12453 },
  { line: '19', label: 'Child tax credit and credit for other dependents', amount: 0 },
  { line: '20', label: 'Amount from Schedule 3, line 8', amount: 0 },
  { line: '21', label: 'Add lines 19 and 20', amount: 0 },
  { line: '22', label: 'Subtract line 21 from line 18', amount: 12453 },
  { line: '23', label: 'Other taxes from Schedule 2, line 21', amount: 0 },
  { line: '24', label: 'Total tax. Add lines 22 and 23', amount: 12453 },
  { line: '25a', label: 'Federal income tax withheld from Form W-2', amount: 13200 },
  { line: '33', label: 'Total payments', amount: 13200 },
  { line: '34', label: 'Overpayment. If line 33 is more than line 24, subtract line 24 from line 33', amount: 747 },
  { line: '35a', label: 'Amount of line 34 you want refunded to you', amount: 747 },
  { line: '37', label: 'Amount you owe', amount: 0 },
];

const fmt = (v: number | string | undefined): string => {
  if (v === undefined || v === '') return '';
  if (typeof v === 'string') return v;
  if (v === 0) return '0';
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
};

async function generate(outPath: string) {
  // compress: false → plain text content stream that pdf-parse 1.x can read reliably
  const doc = new PDFDocument({ size: 'LETTER', margin: 50, compress: false });
  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c));

  // Header
  doc.fontSize(18).font('Helvetica-Bold').text('Form 1040', { continued: true });
  doc.fontSize(10).font('Helvetica').text('  U.S. Individual Income Tax Return  ', { continued: true });
  doc.fontSize(14).font('Helvetica-Bold').text(String(TAX_YEAR));
  doc.moveDown(0.3);
  doc.fontSize(8).font('Helvetica').text('Department of the Treasury — Internal Revenue Service');
  doc.moveDown();

  // Filing info
  doc.fontSize(10).font('Helvetica-Bold').text('Filing Status: ', { continued: true });
  doc.font('Helvetica').text('Single');
  doc.font('Helvetica-Bold').text('Name: ', { continued: true });
  doc.font('Helvetica').text('Alex M Sample');
  doc.font('Helvetica-Bold').text('SSN: ', { continued: true });
  doc.font('Helvetica').text('XXX-XX-1234');
  doc.font('Helvetica-Bold').text('Address: ', { continued: true });
  doc.font('Helvetica').text('100 Demo St, Sample City, CA 94000');
  doc.moveDown(0.8);

  // Section header
  doc
    .fontSize(11)
    .font('Helvetica-Bold')
    .text('Income, Deductions, and Tax — see instructions');
  doc.moveDown(0.3);

  // Each line as: "<line>  <label>    $<amount>"
  doc.fontSize(10).font('Helvetica');
  for (const f of FIELDS) {
    const left = `${f.line}  ${f.label}`;
    const right = fmt(f.amount);
    doc.text(`${left}    $${right}`);
  }

  doc.moveDown();
  doc.fontSize(8).font('Helvetica-Oblique').text('— End of Form 1040 (synthetic sample) —', {
    align: 'center',
  });

  doc.end();

  await new Promise<void>((resolve) => doc.on('end', () => resolve()));
  const buffer = Buffer.concat(chunks);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, buffer);
  return buffer.length;
}

const out = path.resolve('test-pdfs/sample-1040.pdf');
generate(out).then((bytes) => {
  console.log(`✓ wrote ${out} (${(bytes / 1024).toFixed(1)} KB)`);
  console.log(`
  Persona: Alex Sample (single, age 34, CA)
    Wages       $95,000
    AGI         $93,570
    Taxable     $78,970
    Total tax   $12,453
    Refund      $747

  Upload at http://localhost:3000/upload
`);
});
