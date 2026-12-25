import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

export interface SSLCommerzConfig {
  storeId: string;
  storePassword: string;
  isLive: boolean;
}

export interface SSLCommerzInitRequest {
  config: SSLCommerzConfig;
  transactionId: string;
  amount: number;
  currency: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  productName: string;
  productCategory: string;
}

export interface SSLCommerzInitResult {
  gatewayUrl: string;
  sessionKey?: string;
}

export interface SSLCommerzValidationResult {
  valid: boolean;
  status: string;
  tranId: string;
  valId: string;
  amount: number;
  currency: string;
  bankTranId?: string;
  cardType?: string;
  cardBrand?: string;
  cardIssuer?: string;
}

const TIMEOUT_MS = 15_000;

function getAllowedGatewayHostname(isLive: boolean): string {
  return isLive ? 'securepay.sslcommerz.com' : 'sandbox.sslcommerz.com';
}

function assertValidGatewayUrl(rawUrl: string, isLive: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(
      502,
      'Payment gateway returned an invalid checkout URL.',
      ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
    );
  }

  const expectedHost = getAllowedGatewayHostname(isLive);
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== expectedHost) {
    throw new AppError(
      502,
      'Payment gateway returned an untrusted checkout destination.',
      ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
    );
  }

  return parsed.toString();
}

export async function initiateSSLCommerzSession(
  params: SSLCommerzInitRequest,
): Promise<SSLCommerzInitResult> {
  const { config } = params;
  if (!config.storeId.trim() || !config.storePassword.trim()) {
    throw new AppError(
      503,
      'SSLCommerz payment gateway is not configured on this server.',
      ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
    );
  }

  const host = getAllowedGatewayHostname(config.isLive);
  const endpoint = `https://${host}/gwprocess/v4/api.php`;

  const body = new URLSearchParams({
    store_id: config.storeId,
    store_passwd: config.storePassword,
    total_amount: String(params.amount),
    currency: params.currency,
    tran_id: params.transactionId,
    success_url: params.successUrl,
    fail_url: params.failUrl,
    cancel_url: params.cancelUrl,
    ipn_url: params.ipnUrl,
    shipping_method: 'NO',
    product_name: params.productName.slice(0, 200),
    product_category: params.productCategory.slice(0, 80),
    product_profile: 'non-physical-goods',
    cus_name: params.customerName.slice(0, 80),
    cus_email: params.customerEmail,
    cus_add1: 'Dhaka',
    cus_city: 'Dhaka',
    cus_country: 'Bangladesh',
    cus_phone: params.customerPhone || '01700000000',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AppError(
        502,
        'Unable to initialize SSLCommerz payment session.',
        ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
      );
    }

    const payload = (await response.json()) as {
      status?: string;
      GatewayPageURL?: string;
      sessionkey?: string;
      failedreason?: string;
    };

    if (payload.status !== 'SUCCESS' || !payload.GatewayPageURL) {
      throw new AppError(
        502,
        payload.failedreason || 'SSLCommerz rejected the payment session request.',
        ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
      );
    }

    return {
      gatewayUrl: assertValidGatewayUrl(payload.GatewayPageURL, config.isLive),
      ...(payload.sessionkey ? { sessionKey: payload.sessionkey } : {}),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      502,
      'Payment gateway connection failed. Please try again shortly.',
      ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function validateSSLCommerzTransaction(params: {
  config: SSLCommerzConfig;
  valId: string;
}): Promise<SSLCommerzValidationResult> {
  const { config, valId } = params;
  if (!config.storeId.trim() || !config.storePassword.trim()) {
    throw new AppError(
      503,
      'SSLCommerz payment gateway is not configured on this server.',
      ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
    );
  }

  const host = getAllowedGatewayHostname(config.isLive);
  const url = new URL(`https://${host}/validator/api/validationserverAPI.php`);
  url.searchParams.set('val_id', valId);
  url.searchParams.set('store_id', config.storeId);
  url.searchParams.set('store_passwd', config.storePassword);
  url.searchParams.set('format', 'json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AppError(
        502,
        'Unable to verify payment with SSLCommerz.',
        ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
      );
    }

    const data = (await response.json()) as {
      status?: string;
      tran_id?: string;
      val_id?: string;
      amount?: string | number;
      currency?: string;
      bank_tran_id?: string;
      card_type?: string;
      card_brand?: string;
      card_issuer?: string;
    };

    const status = String(data.status ?? '').toUpperCase();
    const valid = status === 'VALID' || status === 'VALIDATED';

    return {
      valid,
      status,
      tranId: String(data.tran_id ?? ''),
      valId: String(data.val_id ?? valId),
      amount: Number(data.amount ?? 0),
      currency: String(data.currency ?? 'BDT').toUpperCase(),
      ...(data.bank_tran_id ? { bankTranId: String(data.bank_tran_id) } : {}),
      ...(data.card_type ? { cardType: String(data.card_type) } : {}),
      ...(data.card_brand ? { cardBrand: String(data.card_brand) } : {}),
      ...(data.card_issuer ? { cardIssuer: String(data.card_issuer) } : {}),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      502,
      'Payment verification request failed.',
      ERROR_CODES.PAYMENT_GATEWAY_UNAVAILABLE,
    );
  } finally {
    clearTimeout(timer);
  }
}
