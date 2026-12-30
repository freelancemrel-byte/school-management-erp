import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';

export interface ChargeRequest { amount: number; currency: string; reference: string; description?: string }
export interface ChargeResult { gateway: string; gatewayPaymentId: string; status: 'SUCCESS' | 'PENDING' }

/** Payment gateway abstraction. Card data is NEVER accepted or stored here. */
export interface PaymentAdapter {
  readonly name: string;
  charge(req: ChargeRequest): Promise<ChargeResult>;
}

@Injectable()
export class ManualPaymentAdapter implements PaymentAdapter {
  readonly name = 'manual';
  async charge(req: ChargeRequest): Promise<ChargeResult> {
    if (!Number.isFinite(req.amount) || req.amount <= 0) throw new BadRequestException('Charge amount must be positive');
    // Cash / bank transfer / cheque recorded by staff — already settled offline.
    return { gateway: 'manual', gatewayPaymentId: req.reference, status: 'SUCCESS' };
  }
}

@Injectable()
export class RazorpayPaymentAdapter implements PaymentAdapter {
  readonly name = 'razorpay';
  async charge(_req: ChargeRequest): Promise<ChargeResult> {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      throw new ServiceUnavailableException('Razorpay keys not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)');
    }
    // TODO: create Razorpay order via their SDK and verify webhook signature.
    throw new ServiceUnavailableException('Razorpay adapter not yet implemented — keys present but integration pending');
  }
}

@Injectable()
export class StripePaymentAdapter implements PaymentAdapter {
  readonly name = 'stripe';
  async charge(_req: ChargeRequest): Promise<ChargeResult> {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new ServiceUnavailableException('Stripe keys not configured (STRIPE_SECRET_KEY)');
    }
    // TODO: create Stripe PaymentIntent via their SDK; never handle raw cards.
    throw new ServiceUnavailableException('Stripe adapter not yet implemented — keys present but integration pending');
  }
}

@Injectable()
export class PaymentAdapterFactory {
  constructor(
    private readonly manual: ManualPaymentAdapter,
    private readonly razorpay: RazorpayPaymentAdapter,
    private readonly stripe: StripePaymentAdapter,
  ) {}
  forMethod(method: string, gateway?: string): PaymentAdapter {
    if (gateway === 'razorpay') return this.razorpay;
    if (gateway === 'stripe') return this.stripe;
    if (gateway) throw new ServiceUnavailableException(`Unknown payment gateway: ${gateway}`);
    // ONLINE/CARD with no gateway must never fall through to the manual
    // adapter and be recorded as settled without money moving.
    if (method === 'ONLINE' || method === 'CARD') {
      throw new ServiceUnavailableException(`Payment method ${method} requires a configured gateway`);
    }
    return this.manual;
  }
}
