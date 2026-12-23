import { Resend } from 'resend';

export const MAIL = Symbol('MAIL');

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** The login code inside `text`; only the fake keeps it, for the test mailbox. */
  code?: string;
}

export interface MailProvider {
  send(message: MailMessage): Promise<void>;
}

export class FakeMail implements MailProvider {
  readonly messages: (MailMessage & { sentAt: Date })[] = [];

  async send(message: MailMessage): Promise<void> {
    this.messages.push({ ...message, sentAt: new Date() });
  }
}

export class ResendMail implements MailProvider {
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.client = new Resend(apiKey);
  }

  async send({ to, subject, text }: MailMessage): Promise<void> {
    const { error } = await this.client.emails.send({ from: this.from, to, subject, text });
    // The provider's message may repeat the address, so only its error name leaves this class.
    if (error) throw new Error(`mail provider refused the message: ${error.name}`);
  }
}
