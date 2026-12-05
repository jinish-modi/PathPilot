import { cleanText, extractFromFile, sniff, validateText } from './extract';

const long = 'Senior engineer with real experience. '.repeat(10);
describe('extract', () => {
  it('detects type from magic bytes, not the file name', () => {
    expect(sniff(Buffer.from('%PDF-1.7 ...'), 'cv.docx')).toBe('pdf');
    expect(sniff(Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]), 'cv.pdf')).toBe('docx');
    expect(sniff(Buffer.from('plain text'), 'cv.txt')).toBe('text');
  });
  it('rejects executables and binaries renamed to pdf/txt', () => {
    expect(() => sniff(Buffer.from('MZ\u0090\u0000\u0003'), 'cv.pdf')).toThrow(/PDF or DOCX/);
    expect(() => sniff(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0]), 'cv.txt')).toThrow();
    expect(() => sniff(Buffer.from('hello'), 'cv.exe')).toThrow();
  });
  it('cleans control characters and blank-line runs', () => {
    expect(cleanText('a\u0000b\r\n\r\n\r\n\r\nc  \n')).toBe('ab\n\nc');
  });
  it('rejects text that is too short (scanned CV) or too long', () => {
    expect(() => validateText('tiny')).toThrow(/almost no text/);
    expect(() => validateText('x'.repeat(60_001))).toThrow(/too long/);
    expect(validateText(long)).toContain('Senior engineer');
  });
  it('a corrupt PDF becomes a friendly 422, not a 500', async () => {
    await expect(extractFromFile({ buffer: Buffer.from('%PDF-1.4 this is not really a pdf'), originalname: 'x.pdf' })).rejects.toThrow(/couldn't read/);
  });
  it('a corrupt DOCX becomes a friendly 422', async () => {
    await expect(extractFromFile({ buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 9, 9, 9, 9]), originalname: 'x.docx' })).rejects.toThrow(/couldn't read/);
  });
  it('reads a plain-text file', async () => {
    await expect(extractFromFile({ buffer: Buffer.from(long), originalname: 'cv.txt' })).resolves.toContain('Senior engineer');
  });
});
