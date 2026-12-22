export interface CountryBillingProfile {
  code: string;
  currency: string;
  symbol: string;
  symbolPosition: 'prefix' | 'suffix';
  usdRate: number;
  decimals: number;
  label: string;
  paymentMethods: string[];
  accountLabel: string;
  accountPlaceholder: string;
  supportsMtnMomo: boolean;
  mtnTargetEnv?: string;
  mtnSamplePhone?: string;
}

export interface BillingSubject {
  code?: string;
  countryCode?: string;
  isRwanda?: boolean;
}

export const MTN_MOMO_COUNTRY_CODES = [
  'RW',
  'UG',
  'NG',
  'ZA',
  'GH',
  'CM',
  'CI',
  'ZM',
  'CG',
] as const;

const DEFAULT_BILLING: CountryBillingProfile = {
  code: 'US',
  currency: 'USD',
  symbol: '$',
  symbolPosition: 'prefix',
  usdRate: 1,
  decimals: 2,
  label: 'USD Billing',
  paymentMethods: ['Visa / Mastercard (USD)', 'Apple Pay / Google Pay', 'PayPal International'],
  accountLabel: 'Account / Card Reference',
  accountPlaceholder: 'CARD-4242 or PayPal Email',
  supportsMtnMomo: false,
};

export const COUNTRY_BILLING_MAP: Record<string, CountryBillingProfile> = {
  RW: {
    code: 'RW',
    currency: 'RWF',
    symbol: 'RWF',
    symbolPosition: 'suffix',
    usdRate: 1428,
    decimals: 0,
    label: 'RWF Billing',
    paymentMethods: ['MTN MoMo Rwanda (+250)', 'Airtel Money Rwanda (+250)', 'Bank Card (RWF)'],
    accountLabel: 'Phone Number (+250...)',
    accountPlaceholder: '078XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnrwanda',
    mtnSamplePhone: '0788123456',
  },
  BI: {
    code: 'BI',
    currency: 'BIF',
    symbol: 'FBu',
    symbolPosition: 'suffix',
    usdRate: 2950,
    decimals: 0,
    label: 'BIF Billing',
    paymentMethods: ['Lumicash Burundi (+257)', 'EcoCash Burundi (+257)', 'Visa / Mastercard (BIF)'],
    accountLabel: 'Phone Number (+257...)',
    accountPlaceholder: '79XXXXXX',
    supportsMtnMomo: false,
  },
  KE: {
    code: 'KE',
    currency: 'KES',
    symbol: 'KSh',
    symbolPosition: 'prefix',
    usdRate: 129,
    decimals: 0,
    label: 'KES Billing',
    paymentMethods: ['M-Pesa Kenya (+254)', 'Airtel Money Kenya', 'Visa / Mastercard (KES)'],
    accountLabel: 'M-Pesa / Phone (+254...)',
    accountPlaceholder: '07XXXXXXXX',
    supportsMtnMomo: false,
  },
  UG: {
    code: 'UG',
    currency: 'UGX',
    symbol: 'UGX',
    symbolPosition: 'suffix',
    usdRate: 3700,
    decimals: 0,
    label: 'UGX Billing',
    paymentMethods: ['MTN MoMo Uganda (+256)', 'Airtel Money Uganda', 'Visa / Mastercard (UGX)'],
    accountLabel: 'MTN MoMo Phone (+256...)',
    accountPlaceholder: '077XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnuganda',
    mtnSamplePhone: '0772123456',
  },
  TZ: {
    code: 'TZ',
    currency: 'TZS',
    symbol: 'TSh',
    symbolPosition: 'prefix',
    usdRate: 2650,
    decimals: 0,
    label: 'TZS Billing',
    paymentMethods: ['M-Pesa Tanzania (+255)', 'Tigo Pesa / Airtel Money', 'Visa / Mastercard (TZS)'],
    accountLabel: 'Mobile Money (+255...)',
    accountPlaceholder: '07XXXXXXXX',
    supportsMtnMomo: false,
  },
  CD: {
    code: 'CD',
    currency: 'CDF',
    symbol: 'FC',
    symbolPosition: 'suffix',
    usdRate: 2850,
    decimals: 0,
    label: 'CDF Billing',
    paymentMethods: ['M-Pesa DRC (+243)', 'Orange / Airtel Money', 'Visa / Mastercard (CDF)'],
    accountLabel: 'Mobile Money (+243...)',
    accountPlaceholder: '08XXXXXXXX',
    supportsMtnMomo: false,
  },
  NG: {
    code: 'NG',
    currency: 'NGN',
    symbol: '₦',
    symbolPosition: 'prefix',
    usdRate: 1600,
    decimals: 0,
    label: 'NGN Billing',
    paymentMethods: ['MTN MoMo PSB Nigeria (+234)', 'OPay / Bank Transfer (NGN)', 'Paystack Card (NGN)'],
    accountLabel: 'MTN MoMo Phone (+234...)',
    accountPlaceholder: '0803XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnnigeria',
    mtnSamplePhone: '08031234567',
  },
  GH: {
    code: 'GH',
    currency: 'GHS',
    symbol: '₵',
    symbolPosition: 'prefix',
    usdRate: 15.2,
    decimals: 2,
    label: 'GHS Billing',
    paymentMethods: ['MTN MoMo Ghana (+233)', 'Telecel Cash', 'Visa / Mastercard (GHS)'],
    accountLabel: 'MTN MoMo Phone (+233...)',
    accountPlaceholder: '024XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnghana',
    mtnSamplePhone: '0244123456',
  },
  CM: {
    code: 'CM',
    currency: 'XAF',
    symbol: 'FCFA',
    symbolPosition: 'suffix',
    usdRate: 605,
    decimals: 0,
    label: 'XAF Billing',
    paymentMethods: ['MTN MoMo Cameroon (+237)', 'Orange Money Cameroon', 'Visa / Mastercard (XAF)'],
    accountLabel: 'MTN MoMo Phone (+237...)',
    accountPlaceholder: '67XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtncameroon',
    mtnSamplePhone: '670123456',
  },
  CI: {
    code: 'CI',
    currency: 'XOF',
    symbol: 'CFA',
    symbolPosition: 'suffix',
    usdRate: 605,
    decimals: 0,
    label: 'XOF Billing',
    paymentMethods: ["MTN MoMo Côte d'Ivoire (+225)", 'Wave / Orange Money', 'Visa / Mastercard (XOF)'],
    accountLabel: 'MTN MoMo Phone (+225...)',
    accountPlaceholder: '05XXXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnivorycoast',
    mtnSamplePhone: '0501234567',
  },
  ZM: {
    code: 'ZM',
    currency: 'ZMW',
    symbol: 'ZK',
    symbolPosition: 'prefix',
    usdRate: 26.5,
    decimals: 2,
    label: 'ZMW Billing',
    paymentMethods: ['MTN MoMo Zambia (+260)', 'Airtel Money Zambia', 'Visa / Mastercard (ZMW)'],
    accountLabel: 'MTN MoMo Phone (+260...)',
    accountPlaceholder: '096XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnzambia',
    mtnSamplePhone: '0966123456',
  },
  CG: {
    code: 'CG',
    currency: 'XAF',
    symbol: 'FCFA',
    symbolPosition: 'suffix',
    usdRate: 605,
    decimals: 0,
    label: 'XAF Billing',
    paymentMethods: ['MTN MoMo Congo (+242)', 'Airtel Money Congo', 'Visa / Mastercard (XAF)'],
    accountLabel: 'MTN MoMo Phone (+242...)',
    accountPlaceholder: '06XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtncongo',
    mtnSamplePhone: '066123456',
  },
  ZA: {
    code: 'ZA',
    currency: 'ZAR',
    symbol: 'R',
    symbolPosition: 'prefix',
    usdRate: 18.2,
    decimals: 2,
    label: 'ZAR Billing',
    paymentMethods: ['MTN MoMo South Africa (+27)', 'SnapScan / Instant EFT', 'Visa / Mastercard (ZAR)'],
    accountLabel: 'MTN MoMo Phone (+27...)',
    accountPlaceholder: '083XXXXXXX',
    supportsMtnMomo: true,
    mtnTargetEnv: 'mtnsouthafrica',
    mtnSamplePhone: '0831234567',
  },
  US: {
    code: 'US',
    currency: 'USD',
    symbol: '$',
    symbolPosition: 'prefix',
    usdRate: 1,
    decimals: 2,
    label: 'US Dollar (USD) Billing',
    paymentMethods: ['Visa / Mastercard (USD)', 'Apple Pay / Google Pay', 'PayPal US'],
    accountLabel: 'Card / PayPal Reference',
    accountPlaceholder: 'CARD-4242 or PayPal Email',
    supportsMtnMomo: false,
  },
  GB: {
    code: 'GB',
    currency: 'GBP',
    symbol: '£',
    symbolPosition: 'prefix',
    usdRate: 0.79,
    decimals: 2,
    label: 'Pound Sterling (GBP) Billing',
    paymentMethods: ['Visa / Mastercard (GBP)', 'Apple Pay / Google Pay', 'PayPal UK'],
    accountLabel: 'Card / PayPal Reference',
    accountPlaceholder: 'CARD-4242 or PayPal Email',
    supportsMtnMomo: false,
  },
  FR: {
    code: 'FR',
    currency: 'EUR',
    symbol: '€',
    symbolPosition: 'prefix',
    usdRate: 0.92,
    decimals: 2,
    label: 'Euro (EUR) Billing',
    paymentMethods: ['Carte Bancaire / Visa (EUR)', 'SEPA Instant', 'PayPal France'],
    accountLabel: 'IBAN / Card / PayPal Ref',
    accountPlaceholder: 'FR76... or PayPal Email',
    supportsMtnMomo: false,
  },
  DE: {
    code: 'DE',
    currency: 'EUR',
    symbol: '€',
    symbolPosition: 'prefix',
    usdRate: 0.92,
    decimals: 2,
    label: 'Euro (EUR) Billing',
    paymentMethods: ['SEPA / Girocard (EUR)', 'Visa / Mastercard (EUR)', 'PayPal Germany'],
    accountLabel: 'IBAN / Card / PayPal Ref',
    accountPlaceholder: 'DE89... or PayPal Email',
    supportsMtnMomo: false,
  },
  CA: {
    code: 'CA',
    currency: 'CAD',
    symbol: 'C$',
    symbolPosition: 'prefix',
    usdRate: 1.38,
    decimals: 2,
    label: 'Canadian Dollar (CAD) Billing',
    paymentMethods: ['Interac e-Transfer', 'Visa / Mastercard (CAD)', 'PayPal Canada'],
    accountLabel: 'Interac Email / Card Ref',
    accountPlaceholder: 'you@example.ca or CARD-4242',
    supportsMtnMomo: false,
  },
  IN: {
    code: 'IN',
    currency: 'INR',
    symbol: '₹',
    symbolPosition: 'prefix',
    usdRate: 84,
    decimals: 0,
    label: 'Indian Rupee (INR) Billing',
    paymentMethods: ['UPI (GPay / PhonePe / Paytm)', 'RuPay / Visa / Mastercard', 'NetBanking'],
    accountLabel: 'UPI ID / Card Reference',
    accountPlaceholder: 'name@upi',
    supportsMtnMomo: false,
  },
  AE: {
    code: 'AE',
    currency: 'AED',
    symbol: 'AED',
    symbolPosition: 'prefix',
    usdRate: 3.67,
    decimals: 2,
    label: 'UAE Dirham (AED) Billing',
    paymentMethods: ['Apple Pay / Google Pay', 'Visa / Mastercard (AED)', 'PayPal'],
    accountLabel: 'Card / PayPal Reference',
    accountPlaceholder: 'CARD-4242 or PayPal Email',
    supportsMtnMomo: false,
  },
};

export function getCountryBilling(subject?: BillingSubject | null): CountryBillingProfile {
  if (!subject) return DEFAULT_BILLING;
  const code = (subject.countryCode || subject.code || '').trim().toUpperCase();
  if (code && COUNTRY_BILLING_MAP[code]) {
    return COUNTRY_BILLING_MAP[code];
  }
  if (subject.isRwanda) return COUNTRY_BILLING_MAP.RW;
  return DEFAULT_BILLING;
}

export function isMtnMomoMethod(method?: string): boolean {
  return Boolean(method && /\bmtn\b/i.test(method));
}

export function convertUsdToLocal(
  priceUsd: number,
  billing: CountryBillingProfile,
  priceRwfOverride?: number
): number {
  if (billing.code === 'RW' && typeof priceRwfOverride === 'number') {
    return priceRwfOverride;
  }
  const raw = priceUsd * billing.usdRate;
  if (billing.decimals === 0) {
    return Math.round(raw);
  }
  return Number(raw.toFixed(billing.decimals));
}

export const PAYMENT_RECEIVER_PHONE = '+250783749045';
export const PAYMENT_RECEIVER_LOCAL = '0783749045';
export const PAYMENT_RECEIVER_DISPLAY = '+250 783 749 045';
export const PAYMENT_RECEIVER_WA = '250783749045';

export function maskPhone(msisdn: string): string {
  const clean = String(msisdn || '').replace(/\D/g, '');
  if (clean.length <= 8) return clean || '****';
  return `${clean.slice(0, 5)}****${clean.slice(-3)}`;
}

export const PAYMENT_RECEIVER_MASKED = maskPhone(PAYMENT_RECEIVER_WA);

export interface MomoPayoutPayload {
  amount: string;
  currency: 'EUR' | 'RWF';
  externalId: string;
  payee: {
    partyIdType: 'MSISDN';
    partyId: string;
  };
  payerMessage: string;
  payeeNote: string;
}

export function buildMomoPayoutPayload(params: {
  amount: number | string;
  orderId: string;
  targetEnv?: string;
  receiverPhone?: string;
}): MomoPayoutPayload {
  const currency: 'EUR' | 'RWF' = params.targetEnv === 'sandbox' ? 'EUR' : 'RWF';
  const partyId = String(params.receiverPhone || PAYMENT_RECEIVER_WA).replace(/\D/g, '');
  return {
    amount: String(params.amount),
    currency,
    externalId: params.orderId,
    payee: {
      partyIdType: 'MSISDN',
      partyId,
    },
    payerMessage: 'Payout',
    payeeNote: 'Order payout',
  };
}

export function buildRwandaMtnUssd(amountRwf: number): string {
  const safeAmount = Math.max(100, Math.round(amountRwf));
  return `*182*1*1*${PAYMENT_RECEIVER_LOCAL}*${safeAmount}#`;
}

export function buildRwandaMtnTelHref(amountRwf: number): string {
  return `tel:${encodeURIComponent(buildRwandaMtnUssd(amountRwf))}`;
}

export function formatExactTimestamp(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function addCalendarMonths(fromMs: number, months: number): number {
  const base = new Date(fromMs);
  const targetDay = base.getDate();
  const next = new Date(base.getTime());
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const daysInTargetMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(targetDay, daysInTargetMonth));
  return next.getTime();
}

export function buildWhatsAppReceiptUrl(details: {
  username: string;
  countryName: string;
  planLabel: string;
  amountFormatted: string;
  paymentMethod: string;
  senderContact: string;
  transactionRef: string;
  paidAtFormatted?: string;
  expiresAtFormatted?: string;
  screenshotAttached?: boolean;
}): string {
  const lines = [
    'PK All Payment Receipt (Remove Watermark)',
    `User: ${details.username}`,
    `Country: ${details.countryName}`,
    `Plan: ${details.planLabel}`,
    `Amount Paid: ${details.amountFormatted}`,
    `Method: ${details.paymentMethod}`,
    `Sender: ${details.senderContact}`,
    `Transaction Ref: ${details.transactionRef}`,
    `Receiver Phone: ${maskPhone(PAYMENT_RECEIVER_WA)}`,
  ];
  if (details.paidAtFormatted) {
    lines.push(`Paid At: ${details.paidAtFormatted}`);
  }
  if (details.expiresAtFormatted) {
    lines.push(`Watermark Auto-Returns: ${details.expiresAtFormatted}`);
  }
  if (details.screenshotAttached) {
    lines.push('Screenshot: Attached in PK All (uncropped)');
  }
  return `https://wa.me/${PAYMENT_RECEIVER_WA}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function extractTransactionRef(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';

  // Match common mobile money & remittance SMS labels (MTN MoMo, Airtel, M-Pesa, WorldRemit, etc.)
  const labeledMatch = cleaned.match(
    /(?:tx(?:n)?\s*id|financial\s*transaction\s*id|transaction\s*(?:id|no|number|ref(?:erence)?)|ref(?:erence)?|receipt\s*(?:no|id|#)?|confirmation(?:\s*code)?|id)\s*[:#=-]?\s*([A-Z0-9][A-Z0-9._-]{3,32})/i,
  );
  if (labeledMatch?.[1]) {
    return labeledMatch[1].replace(/[.,;]+$/, '');
  }

  // If the pasted value is already a compact single token/code, keep it as-is
  if (!/\s/.test(cleaned) && cleaned.length <= 40) {
    return cleaned;
  }

  // Otherwise grab the first plausible alphanumeric confirmation token (6+ chars with a digit)
  const tokenMatch = cleaned.match(/\b(?=[A-Z0-9._-]*\d)[A-Z0-9][A-Z0-9._-]{5,28}\b/i);
  if (tokenMatch?.[0]) {
    return tokenMatch[0].replace(/[.,;]+$/, '');
  }

  return cleaned.slice(0, 48);
}

export function formatLocalPrice(
  priceUsd: number,
  subject?: BillingSubject | null,
  priceRwfOverride?: number
): string {
  const billing = getCountryBilling(subject);
  const amount = convertUsdToLocal(priceUsd, billing, priceRwfOverride);
  const formattedNumber = amount.toLocaleString(undefined, {
    minimumFractionDigits: billing.decimals,
    maximumFractionDigits: billing.decimals,
  });
  if (billing.symbolPosition === 'suffix') {
    return `${formattedNumber} ${billing.symbol}`;
  }
  if (billing.symbol === billing.currency) {
    return `${billing.symbol} ${formattedNumber}`;
  }
  return `${billing.symbol}${formattedNumber} ${billing.currency}`;
}
