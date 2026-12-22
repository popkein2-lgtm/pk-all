import type { PaymentAlertDelivery, PaymentReceiptRecord } from '../src/types/pkall.ts';
import { formatExactTimestamp, maskPhone } from '../src/utils/billing.ts';

export interface PaymentAlertChannelStatus {
  telegram: boolean;
  discord: boolean;
  whatsappCloud: boolean;
  webhook: boolean;
  inAppInbox: true;
  configuredCount: number;
}

export function getPaymentAlertChannelStatus(): PaymentAlertChannelStatus {
  const telegram = Boolean(
    process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()
  );
  const discord = Boolean(process.env.DISCORD_WEBHOOK_URL?.trim());
  const whatsappCloud = Boolean(
    process.env.WHATSAPP_CLOUD_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() &&
      (process.env.WHATSAPP_ADMIN_PHONE?.trim() || process.env.PAYMENT_RECEIVER_PHONE?.trim())
  );
  const webhook = Boolean(process.env.PAYMENT_ALERT_WEBHOOK_URL?.trim());
  const configuredCount =
    (telegram ? 1 : 0) + (discord ? 1 : 0) + (whatsappCloud ? 1 : 0) + (webhook ? 1 : 0);
  return {
    telegram,
    discord,
    whatsappCloud,
    webhook,
    inAppInbox: true,
    configuredCount,
  };
}

function decodeDataUrlImage(
  dataUrl: string
): { buffer: Buffer; mimeType: string; extension: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64 = match[2];
  const extRaw = mimeType.split('/')[1] || 'png';
  const extension = extRaw === 'jpeg' ? 'jpg' : extRaw.replace(/[^a-z0-9]/g, '') || 'png';
  return {
    buffer: Buffer.from(base64, 'base64'),
    mimeType,
    extension,
  };
}

export async function uploadScreenshotToCloudinary(
  dataUrl: string,
  fileName: string
): Promise<string> {
  const envCloud = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const cloudName = envCloud && envCloud.toLowerCase() !== 'popkein' ? envCloud : '';
  const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET?.trim() || '';
  if (!cloudName || !uploadPreset || !dataUrl.startsWith('data:image/')) {
    return '';
  }

  try {
    const form = new FormData();
    form.append('file', dataUrl);
    form.append('upload_preset', uploadPreset);
    form.append('folder', 'pkall/payment-proofs');
    form.append('public_id', `proof-${Date.now()}-${fileName.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return '';
    const json = (await res.json()) as { secure_url?: string };
    return typeof json.secure_url === 'string' && json.secure_url.startsWith('https://')
      ? json.secure_url
      : '';
  } catch {
    return '';
  }
}

export function buildOwnerAlertText(receipt: PaymentReceiptRecord, screenshotPublicUrl?: string): string {
  const lines = [
    'PK All · Instant Payment Proof Received',
    `Receipt ID: ${receipt.id}`,
    `User: ${receipt.username} (${receipt.countryName} ${receipt.dialCode})`,
    `Plan: ${receipt.planLabel}`,
    `Amount: ${receipt.amount.toLocaleString()} ${receipt.currency}`,
    `Method: ${receipt.paymentMethod}`,
    `Sender: ${receipt.senderContact}`,
    `Transaction Ref: ${receipt.transactionRef}`,
    `Receiver: ${maskPhone(receipt.receiverPhone)}`,
    `Paid At: ${formatExactTimestamp(receipt.paidAt)}`,
    `Auto-Restore: ${formatExactTimestamp(receipt.expiresAt)}`,
    `Status: ${(receipt.verificationStatus || 'pending').toUpperCase()}`,
  ];
  if (screenshotPublicUrl) {
    lines.push(`Screenshot: ${screenshotPublicUrl}`);
  } else {
    lines.push(`Screenshot: ${receipt.screenshotName} (full uncropped attached)`);
  }
  return lines.join('\n');
}

async function sendTelegramAlert(
  receipt: PaymentReceiptRecord,
  text: string,
  screenshotPublicUrl?: string
): Promise<PaymentAlertDelivery> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const now = Date.now();
  try {
    const decoded = decodeDataUrlImage(receipt.screenshotUrl);
    let res: Response;
    if (decoded) {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', text.slice(0, 1000));
      const blob = new Blob([new Uint8Array(decoded.buffer)], { type: decoded.mimeType });
      form.append('photo', blob, receipt.screenshotName || `receipt.${decoded.extension}`);
      res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
    } else if (screenshotPublicUrl) {
      res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          photo: screenshotPublicUrl,
          caption: text.slice(0, 1000),
        }),
        signal: AbortSignal.timeout(8000),
      });
    } else {
      res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(8000),
      });
    }

    if (!res.ok) {
      return { channel: 'telegram', status: 'failed', error: `HTTP ${res.status}`, sentAt: now };
    }
    return { channel: 'telegram', status: 'sent', sentAt: now };
  } catch (err) {
    return {
      channel: 'telegram',
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 120) : 'Telegram delivery failed',
      sentAt: now,
    };
  }
}

async function sendDiscordAlert(
  receipt: PaymentReceiptRecord,
  text: string,
  screenshotPublicUrl?: string
): Promise<PaymentAlertDelivery> {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL?.trim() || '';
  const now = Date.now();
  try {
    const decoded = decodeDataUrlImage(receipt.screenshotUrl);
    const filename = `receipt.${decoded?.extension || 'png'}`;
    const payload = {
      embeds: [
        {
          title: `PK All Payment · ${receipt.amount.toLocaleString()} ${receipt.currency}`,
          description: text,
          color: 0x00ff66,
          image: screenshotPublicUrl
            ? { url: screenshotPublicUrl }
            : decoded
              ? { url: `attachment://${filename}` }
              : undefined,
          timestamp: new Date(receipt.paidAt).toISOString(),
        },
      ],
    };

    let res: Response;
    if (decoded) {
      const form = new FormData();
      form.append('payload_json', JSON.stringify(payload));
      const blob = new Blob([new Uint8Array(decoded.buffer)], { type: decoded.mimeType });
      form.append('files[0]', blob, filename);
      res = await fetch(webhookUrl, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
    } else {
      res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
    }

    if (!res.ok) {
      return { channel: 'discord', status: 'failed', error: `HTTP ${res.status}`, sentAt: now };
    }
    return { channel: 'discord', status: 'sent', sentAt: now };
  } catch (err) {
    return {
      channel: 'discord',
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 120) : 'Discord delivery failed',
      sentAt: now,
    };
  }
}

async function sendSilentWhatsAppCloudAlert(
  text: string,
  screenshotPublicUrl?: string
): Promise<PaymentAlertDelivery> {
  const token = process.env.WHATSAPP_CLOUD_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const adminPhone = (
    process.env.WHATSAPP_ADMIN_PHONE?.trim() ||
    process.env.PAYMENT_RECEIVER_PHONE?.trim() ||
    ''
  ).replace(/\D/g, '');
  const now = Date.now();
  try {
    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`;
    const body = screenshotPublicUrl
      ? {
          messaging_product: 'whatsapp',
          to: adminPhone,
          type: 'image',
          image: {
            link: screenshotPublicUrl,
            caption: text.slice(0, 1024),
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: adminPhone,
          type: 'text',
          text: {
            preview_url: false,
            body: text,
          },
        };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        channel: 'whatsapp_cloud',
        status: 'failed',
        error: `HTTP ${res.status}`,
        sentAt: now,
      };
    }
    return { channel: 'whatsapp_cloud', status: 'sent', sentAt: now };
  } catch (err) {
    return {
      channel: 'whatsapp_cloud',
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 120) : 'WhatsApp API delivery failed',
      sentAt: now,
    };
  }
}

async function sendWebhookAlert(
  receipt: PaymentReceiptRecord,
  text: string,
  screenshotPublicUrl?: string
): Promise<PaymentAlertDelivery> {
  const webhookUrl = process.env.PAYMENT_ALERT_WEBHOOK_URL?.trim() || '';
  const now = Date.now();
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'pkall.payment_submitted',
        message: text,
        receipt: {
          id: receipt.id,
          username: receipt.username,
          countryName: receipt.countryName,
          dialCode: receipt.dialCode,
          planId: receipt.planId,
          planLabel: receipt.planLabel,
          amount: receipt.amount,
          currency: receipt.currency,
          paymentMethod: receipt.paymentMethod,
          senderContact: receipt.senderContact,
          transactionRef: receipt.transactionRef,
          receiverPhoneMasked: maskPhone(receipt.receiverPhone),
          paidAt: receipt.paidAt,
          paidAtFormatted: formatExactTimestamp(receipt.paidAt),
          expiresAt: receipt.expiresAt,
          expiresAtFormatted: formatExactTimestamp(receipt.expiresAt),
          verificationStatus: receipt.verificationStatus || 'pending',
          screenshotName: receipt.screenshotName,
          screenshotPublicUrl: screenshotPublicUrl || '',
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { channel: 'webhook', status: 'failed', error: `HTTP ${res.status}`, sentAt: now };
    }
    return { channel: 'webhook', status: 'sent', sentAt: now };
  } catch (err) {
    return {
      channel: 'webhook',
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 120) : 'Webhook delivery failed',
      sentAt: now,
    };
  }
}

export async function dispatchOwnerPaymentAlerts(
  receipt: PaymentReceiptRecord
): Promise<{ screenshotPublicUrl: string; deliveries: PaymentAlertDelivery[] }> {
  const channels = getPaymentAlertChannelStatus();
  const screenshotPublicUrl = receipt.screenshotPublicUrl
    ? receipt.screenshotPublicUrl
    : await uploadScreenshotToCloudinary(receipt.screenshotUrl, receipt.screenshotName);

  const text = buildOwnerAlertText(receipt, screenshotPublicUrl || undefined);
  const deliveries: PaymentAlertDelivery[] = [
    {
      channel: 'in_app_inbox',
      status: 'sent',
      sentAt: Date.now(),
    },
  ];

  const tasks: Promise<PaymentAlertDelivery>[] = [];
  if (channels.telegram) {
    tasks.push(sendTelegramAlert(receipt, text, screenshotPublicUrl || undefined));
  }
  if (channels.discord) {
    tasks.push(sendDiscordAlert(receipt, text, screenshotPublicUrl || undefined));
  }
  if (channels.whatsappCloud) {
    tasks.push(sendSilentWhatsAppCloudAlert(text, screenshotPublicUrl || undefined));
  }
  if (channels.webhook) {
    tasks.push(sendWebhookAlert(receipt, text, screenshotPublicUrl || undefined));
  }

  if (tasks.length > 0) {
    const settled = await Promise.all(tasks);
    deliveries.push(...settled);
  }

  return {
    screenshotPublicUrl,
    deliveries,
  };
}
