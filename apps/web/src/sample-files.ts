// Original fictional texts. Create a minimal Word package without author or machine metadata.
export const sampleNames = ['Services agreement.docx', 'Amendment.txt'] as const;

export async function sampleFiles(): Promise<File[]> {
  const { default: JSZip } = await import('jszip');
  const doc = new JSZip();
  const part = (name: string, xml: string) =>
    doc.file(name, xml, { date: new Date('2026-01-01T00:00:00Z'), createFolders: false });
  part(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  </Types>`,
  );
  part(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  </Relationships>`,
  );
  part(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body>
      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Services agreement · Fictional example</w:t></w:r></w:p>
      <w:p><w:r><w:t>1. From 1 February 2026, Harbour Studio will design exhibition catalogues for Reed Quay Gallery.</w:t></w:r></w:p>
      <w:p><w:r><w:t>2. Reed Quay Gallery will pay Harbour Studio €2,400 per catalogue within 21 days of delivery.</w:t></w:r></w:p>
      <w:p><w:r><w:t>3. Either party may terminate this agreement by giving 30 days’ written notice.</w:t></w:r></w:p>
    </w:body>
  </w:document>`,
  );
  const amendment = `Amendment to the services agreement · Fictional example

Harbour Studio and Reed Quay Gallery agree to replace clause 3.

From 1 June 2026, either party may terminate this agreement by giving 14 days’ written notice.

All other terms remain unchanged.`;
  return [
    new File([await doc.generateAsync({ type: 'arraybuffer' })], sampleNames[0], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
    new File([amendment], sampleNames[1], { type: 'text/plain' }),
  ];
}
