import { useCallback } from 'react'
import { Banknote, QrCode } from 'lucide-react'
import { peso } from '@/lib/format'
import { cn } from '@/shared/cn'
import { AnimatedNumber, Card, ErrorNote, Input, SelectCard } from '@/shared/ui'
import { StepActions } from '../components/StepActions'
import { amountPaidNow, type PayNow, type WizardDispatch, type WizardState } from '../useTransactionWizard'
import { QrPicker } from '@/features/payments/QrPicker'

interface PaymentStepProps {
  state: WizardState
  dispatch: WizardDispatch
  total: number
  submitting: boolean
  error: string | null
  onConfirm: () => void
}

const payOptions: { key: PayNow; label: string }[] = [
  { key: 'full', label: 'Pay in full' },
  { key: 'part', label: 'Pay part now' },
  { key: 'none', label: 'Pay later' },
]

export function PaymentStep({ state, dispatch, total, submitting, error, onConfirm }: PaymentStepProps) {
  // A balance can only be kept on a customer's account, so pay later and part payment need a returning customer (BR18).
  const canOwe = state.customerType === 'returning' && state.customer !== null
  const paidNow = amountPaidNow(state, total)
  const balance = paidNow === undefined ? 0 : paidNow === null ? null : Math.round((total - paidNow) * 100) / 100
  const valid = paidNow !== null
  const setQr = useCallback((value: string | null) => dispatch({ type: 'setQrAccount', value }), [dispatch])

  return (
    <Card title="Payment">
      <div className="rounded-lg bg-blue-50 py-5 text-center">
        <p className="text-sm text-slate-600">Total Amount</p>
        <AnimatedNumber value={total} format={peso} className="mt-1 block text-3xl font-medium text-blue-600" />
      </div>

      <div role="radiogroup" aria-label="When the customer pays" className="mt-5 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        {payOptions.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={state.payNow === o.key}
            disabled={o.key !== 'full' && !canOwe}
            onClick={() => dispatch({ type: 'setPayNow', value: o.key })}
            className={cn(
              'rounded-md py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40',
              state.payNow === o.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {!canOwe && <p className="mt-1.5 text-xs text-slate-500">Walk-ins pay in full. Choose a returning customer to pay part now or later.</p>}

      {state.payNow === 'part' && (
        <div className="mt-4">
          <Input
            label="Amount paid now (PHP)"
            inputMode="decimal"
            placeholder="0.00"
            value={state.partInput}
            onChange={(e) => dispatch({ type: 'setPartInput', value: e.target.value })}
          />
        </div>
      )}

      {state.payNow !== 'none' && (
        <>
          <p className="mt-5 mb-2 text-sm font-medium">Select Payment Method</p>
          <div role="radiogroup" className="grid grid-cols-2 gap-3">
            <SelectCard
              group="payment"
              icon={<Banknote />}
              label="Cash"
              selected={state.paymentMethod === 'cash'}
              onSelect={() => dispatch({ type: 'setPayment', value: 'cash' })}
            />
            <SelectCard
              group="payment"
              icon={<QrCode />}
              label="QR Code"
              hint="Customer scans"
              selected={state.paymentMethod === 'qr'}
              onSelect={() => dispatch({ type: 'setPayment', value: 'qr' })}
            />
          </div>
          {state.paymentMethod === 'qr' && (
            <div className="mt-3 space-y-3">
              <QrPicker value={state.qrAccountId} onChange={setQr} />
              <Input
                label="Reference no. (optional)"
                maxLength={50}
                value={state.reference}
                onChange={(e) => dispatch({ type: 'setReference', value: e.target.value })}
              />
            </div>
          )}
        </>
      )}

      {state.payNow !== 'full' && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {balance === null
            ? 'Enter an amount more than zero and less than the total.'
            : `${peso(balance)} stays on the order as a balance. Collect it from Orders or at pickup.`}
        </p>
      )}

      {error && (
        <div className="mt-4">
          <ErrorNote message={error} />
        </div>
      )}
      <StepActions
        onBack={() => dispatch({ type: 'back' })}
        onNext={onConfirm}
        nextLabel={state.payNow === 'none' ? 'Save unpaid order' : state.payNow === 'part' ? 'Confirm part payment' : 'Confirm Payment'}
        nextVariant="success"
        nextDisabled={!valid}
        loading={submitting}
      />
    </Card>
  )
}
