import { getServerConfig } from '../config/env';
import { EmailDeliveryResult, EmailMessage } from '../types';

export interface EmailProviderAdapter {
  readonly providerName: string;
  isConfigured(): boolean;
  sendEmail(message: EmailMessage): Promise<EmailDeliveryResult>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class ConfiguredEmailProvider implements EmailProviderAdapter {
  get providerName(): string {
    return getServerConfig().emailProvider;
  }

  isConfigured(): boolean {
    const cfg = getServerConfig();
    if (cfg.emailProvider === 'resend') return Boolean(cfg.resendApiKey);
    if (cfg.emailProvider === 'sendgrid') return Boolean(cfg.sendgridApiKey);
    if (cfg.emailProvider === 'webhook') {
      if (!cfg.emailWebhookUrl) return false;
      try {
        const parsed = new URL(cfg.emailWebhookUrl);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    }
    return false;
  }

  async sendEmail(message: EmailMessage): Promise<EmailDeliveryResult> {
    const cfg = getServerConfig();

    if (!message.to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.to.trim())) {
      return {
        delivered: false,
        provider: cfg.emailProvider,
        error: 'Invalid recipient email address.',
        retryable: false,
      };
    }

    if (cfg.emailProvider === 'resend') {
      return this.sendViaResend(message, cfg);
    }
    if (cfg.emailProvider === 'sendgrid') {
      return this.sendViaSendGrid(message, cfg);
    }
    if (cfg.emailProvider === 'webhook') {
      return this.sendViaWebhook(message, cfg);
    }

    return {
      delivered: false,
      provider: 'disabled',
      error: 'Email delivery provider is not configured (EMAIL_PROVIDER=disabled).',
      retryable: false,
    };
  }

  private async sendViaResend(
    message: EmailMessage,
    cfg: ReturnType<typeof getServerConfig>
  ): Promise<EmailDeliveryResult> {
    if (!cfg.resendApiKey) {
      return {
        delivered: false,
        provider: 'resend',
        error: 'RESEND_API_KEY is not configured.',
        retryable: false,
      };
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.resendApiKey}`,
        },
        body: JSON.stringify({
          from: cfg.emailFrom,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        return {
          delivered: false,
          provider: 'resend',
          error: `Resend API responded with HTTP ${response.status}`,
          retryable,
        };
      }

      const data = (await response.json()) as { id?: string };
      return {
        delivered: true,
        provider: 'resend',
        messageId: data.id,
      };
    } catch (err) {
      return {
        delivered: false,
        provider: 'resend',
        error: (err as Error)?.message || 'Network error calling Resend API',
        retryable: true,
      };
    }
  }

  private async sendViaSendGrid(
    message: EmailMessage,
    cfg: ReturnType<typeof getServerConfig>
  ): Promise<EmailDeliveryResult> {
    if (!cfg.sendgridApiKey) {
      return {
        delivered: false,
        provider: 'sendgrid',
        error: 'SENDGRID_API_KEY is not configured.',
        retryable: false,
      };
    }

    try {
      const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.sendgridApiKey}`,
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: message.to }] }],
          from: { email: cfg.emailFrom },
          subject: message.subject,
          content: [
            { type: 'text/plain', value: message.text },
            { type: 'text/html', value: message.html },
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        return {
          delivered: false,
          provider: 'sendgrid',
          error: `SendGrid API responded with HTTP ${response.status}`,
          retryable,
        };
      }

      return {
        delivered: true,
        provider: 'sendgrid',
        messageId: response.headers.get('x-message-id') || undefined,
      };
    } catch (err) {
      return {
        delivered: false,
        provider: 'sendgrid',
        error: (err as Error)?.message || 'Network error calling SendGrid API',
        retryable: true,
      };
    }
  }

  private async sendViaWebhook(
    message: EmailMessage,
    cfg: ReturnType<typeof getServerConfig>
  ): Promise<EmailDeliveryResult> {
    if (!cfg.emailWebhookUrl) {
      return {
        delivered: false,
        provider: 'webhook',
        error: 'EMAIL_WEBHOOK_URL is not configured.',
        retryable: false,
      };
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (cfg.emailWebhookSecret) {
        headers['X-Webhook-Secret'] = cfg.emailWebhookSecret;
      }

      const response = await fetch(cfg.emailWebhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from: cfg.emailFrom,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          metadata: message.metadata || {},
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const retryable = response.status >= 500 || response.status === 429;
        return {
          delivered: false,
          provider: 'webhook',
          error: `Email webhook responded with HTTP ${response.status}`,
          retryable,
        };
      }

      const data = (await response.json().catch(() => ({}))) as { id?: string; messageId?: string };
      return {
        delivered: true,
        provider: 'webhook',
        messageId: data.id || data.messageId,
      };
    } catch (err) {
      return {
        delivered: false,
        provider: 'webhook',
        error: (err as Error)?.message || 'Network error calling email webhook',
        retryable: true,
      };
    }
  }
}

export function renderNotificationEmailHtml(subject: string, summaryText: string): string {
  return `<!DOCTYPE html>
<html>
  <body style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 560px; margin: 0 auto; padding: 24px;">
    <h2 style="color: #3e3ce8; margin-bottom: 12px;">ResumeAI Notification</h2>
    <h3 style="margin-top: 0;">${escapeHtml(subject)}</h3>
    <p style="color: #334155;">${escapeHtml(summaryText)}</p>
    <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
    <p style="font-size: 12px; color: #64748b;">
      You can manage your email and job match alert preferences anytime in your ResumeAI Settings page.
    </p>
  </body>
</html>`;
}

export const defaultEmailProvider = new ConfiguredEmailProvider();
