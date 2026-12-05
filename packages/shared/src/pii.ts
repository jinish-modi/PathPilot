/** Strip contact details before text is sent to an LLM; the plan does not need them. */
export function stripPii(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/https?:\/\/[^\s)]+/gi, (u) => (/linkedin\.com|github\.com/i.test(u) ? '[profile-link]' : u))
    .replace(/(?<![\w.])\+?\(?\d[\d \t().-]{6,}\d(?![\w])/g, (m) => {
      const digits = m.replace(/\D/g, '').length;
      // 10+ digits, or an explicit + prefix with 8+; a year range like 2019-2021 has 8 and no +.
      return digits >= 10 || (m.trim().startsWith('+') && digits >= 8) ? '[phone]' : m;
    })
    .replace(/\b\d{1,5}[A-Za-z]?,?\s+[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,3}\s+(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Boulevard|Blvd|Nagar|Marg)\b\.?/g, '[address]');
}
