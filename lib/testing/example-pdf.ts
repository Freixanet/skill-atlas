export const exampleExcerpt = 'El estudiante describe una accion valida durante su turno.';

export function examplePdf() {
  const page = `BT /F1 14 Tf 50 700 Td (${exampleExcerpt}) Tj ET\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${page.length} >>\nstream\n${page}endstream`,
  ];
  let payload = '%PDF-1.6\n';
  const positions = objects.map((object, index) => {
    const offset = payload.length;
    payload += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const xref = payload.length;
  payload += `xref\n0 6\n0000000000 65535 f \n${positions.join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(payload);
}
