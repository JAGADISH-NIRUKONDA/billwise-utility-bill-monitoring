function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  spacingAfter?: number;
}

/**
 * Generates a clean, standards-compliant single-page PDF 1.4 buffer
 * with zero external dependencies using the built-in Helvetica fonts.
 */
export function buildSimplePdf(lines: PdfLine[]): Buffer {
  const pageWidth = 595; // A4 width in pt
  const pageHeight = 842; // A4 height in pt
  const marginX = 50;
  let y = pageHeight - 60;

  const contentCommands: string[] = [];
  for (const line of lines) {
    const fontSize = line.size ?? 11;
    const fontKey = line.bold ? '/F2' : '/F1';
    contentCommands.push('BT');
    contentCommands.push(`${fontKey} ${fontSize} Tf`);
    contentCommands.push(`1 0 0 1 ${marginX} ${y} Tm`);
    contentCommands.push(`(${escapePdfText(line.text)}) Tj`);
    contentCommands.push('ET');
    y -= fontSize + (line.spacingAfter ?? 8);
    if (y < 50) {
      break;
    }
  }

  const streamContent = contentCommands.join('\n');
  const streamLength = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let currentOffset = Buffer.byteLength(header, 'utf8');

  const bodyParts: string[] = [header];
  for (const obj of objects) {
    offsets.push(currentOffset);
    bodyParts.push(obj);
    currentOffset += Buffer.byteLength(obj, 'utf8');
  }

  const xrefOffset = currentOffset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  bodyParts.push(xrefLines.join(''));
  bodyParts.push(trailer);

  return Buffer.from(bodyParts.join(''), 'utf8');
}
