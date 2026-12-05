import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config/config';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

@Injectable()
export class EmailService {
  private readonly log = new Logger(EmailService.name);
  /** Outbox for tests and the console provider. */
  readonly sent: Email[] = [];
  constructor(@Inject(CONFIG) private readonly cfg: AppConfig) {}

  async send(mail: Email): Promise<void> {
    if (this.cfg.EMAIL_PROVIDER === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.RESEND_API_KEY}` },
        body: JSON.stringify({ from: this.cfg.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}`);
      return;
    }
    this.sent.push(mail);
    if (this.sent.length > 200) this.sent.shift();
    this.log.log(`[console email] to=${mail.to} subject="${mail.subject}"`);
  }
}
