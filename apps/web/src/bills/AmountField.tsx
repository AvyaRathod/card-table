'use client';
import { money, parseMoney, signOf } from './money';

/** The amount being typed, and under it how it is read. */
export function AmountField({ label, currency, value, onChange, disabled }: { label: string; currency: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const read = value.trim() ? parseMoney(value, currency) : null;
  const sign = signOf(currency);
  return (
    <label className="bill-field">
      {label}
      <span className="bill-input">
        <b>{sign}</b>
        <input inputMode="decimal" autoComplete="off" enterKeyHint="done" maxLength={24} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        {sign !== currency && <small>{currency}</small>}
      </span>
      <small aria-live="polite">{typeof read === 'number' ? `Read as ${money(read, currency)}` : read?.error}</small>
    </label>
  );
}
