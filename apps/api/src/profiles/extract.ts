import { PayloadTooLargeException, UnprocessableEntityException, UnsupportedMediaTypeException } from '@nestjs/common';

export const MAX_TEXT_CHARS = 60_000;
export const MIN_TEXT_CHARS = 150;

export type FileKind = 'pdf' | 'docx' | 'text';

/** Decide the type from the file's bytes, never from the name or the browser's content-type. */
export function sniff(buf: Buffer, filename = ''): FileKind {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return 'docx';
  const looksText = !buf.subarray(0, 4096).includes(0) && /\.(txt|md|text)$/i.test(filename);
  if (looksText) return 'text';
  throw new UnsupportedMediaTypeException('Upload a PDF or DOCX file, or paste your CV as text.');
}

export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractFromFile(file: { buffer: Buffer; originalname: string }): Promise<string> {
  const kind = sniff(file.buffer, file.originalname);
  let raw: string;
  try {
    if (kind === 'pdf') {
      // Import the inner module: pdf-parse's index runs a debug routine when imported without a parent.
      const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (b: Buffer) => Promise<{ text: string }>;
      raw = (await pdfParse(file.buffer)).text;
    } else if (kind === 'docx') {
      const mammoth = require('mammoth') as { extractRawText(o: { buffer: Buffer }): Promise<{ value: string }> };
      raw = (await mammoth.extractRawText({ buffer: file.buffer })).value;
    } else {
      raw = file.buffer.toString('utf8');
    }
  } catch {
    throw new UnprocessableEntityException("We couldn't read that file. Try another export, or paste your CV as text.");
  }
  return validateText(raw);
}

export function validateText(raw: string): string {
  const text = cleanText(raw);
  if (text.length < MIN_TEXT_CHARS) {
    throw new UnprocessableEntityException('We found almost no text in that CV. Scanned images are not supported yet: paste your CV as text instead.');
  }
  if (text.length > MAX_TEXT_CHARS) throw new PayloadTooLargeException(`CV text is too long (max ${MAX_TEXT_CHARS.toLocaleString('en')} characters).`);
  return text;
}

