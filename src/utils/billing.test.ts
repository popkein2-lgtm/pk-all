import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMomoPayoutPayload, maskPhone } from './billing.ts';

test('maskPhone masks middle digits matching spec', () => {
  assert.equal(maskPhone('250783749045'), '25078****045');
  assert.equal(maskPhone('+250 783 749 045'), '25078****045');
});

test('buildMomoPayoutPayload produces exact MoMo payout shape', () => {
  const sandboxPayload = buildMomoPayoutPayload({
    amount: 500,
    orderId: 'order-123',
    targetEnv: 'sandbox',
    receiverPhone: '250783749045',
  });
  assert.deepEqual(sandboxPayload, {
    amount: '500',
    currency: 'EUR',
    externalId: 'order-123',
    payee: {
      partyIdType: 'MSISDN',
      partyId: '250783749045',
    },
    payerMessage: 'Payout',
    payeeNote: 'Order payout',
  });

  const prodPayload = buildMomoPayoutPayload({
    amount: 1500,
    orderId: 'order-456',
    targetEnv: 'mtnrwanda',
    receiverPhone: '+250783749045',
  });
  assert.equal(prodPayload.currency, 'RWF');
  assert.equal(prodPayload.amount, '1500');
  assert.equal(prodPayload.payee.partyId, '250783749045');
});
