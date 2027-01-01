'use client';
import type { CafeSettings } from '@cardtable/schema';
import { type FormEvent, useState } from 'react';
import { AmountField } from '../bills/AmountField';
import { money, parseMoney } from '../bills/money';
import { cafeApi } from './lib';
import { SaveBar, changed, useAction, useUnsaved } from './parts';

/** The loyalty programme: on or off, and what earns a point. */
export function Loyalty({ cafe, onCafe }: { cafe: CafeSettings; onCafe: (c: CafeSettings) => void }) {
  const [on, setOn] = useState(cafe.loyaltyOn);
  const [text, setText] = useState('');
  const { busy, note, setNote, run } = useAction();
  const typed = text.trim() ? parseMoney(text, cafe.currency) : cafe.loyaltySpend;
  const bad = typeof typed !== 'number' || typed < 1;
  const spend = bad ? cafe.loyaltySpend : typed;
  const edit = changed({ loyaltyOn: cafe.loyaltyOn, loyaltySpend: cafe.loyaltySpend }, { loyaltyOn: on, loyaltySpend: spend });
  const dirty = Object.keys(edit).length > 0 || bad;
  useUnsaved(dirty);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      onCafe(await cafeApi<CafeSettings>(cafe.id, 'PATCH', '', edit));
      setText('');
      return 'Saved.';
    });
  };
  return (
    <form className="setup form" onSubmit={submit}>
      <p className="lead">Guests join at the table, with the mobile number they sign in to Banter with. They get points when your staff mark the bill as paid, so an amount has to be entered.</p>
      <label className="option">
        <input type="checkbox" checked={on} onChange={(e) => (setOn(e.target.checked), setNote(null))} />
        <span>
          Loyalty programme
          <small className="muted pc-block">On: every phone that joins a table is asked once.</small>
        </span>
      </label>
      <p className="pc-tight">
        Now <strong>{money(spend, cafe.currency)}</strong> earns 1 point: a bill of {money(spend * 100, cafe.currency)} gives 100 points.
      </p>
      <AmountField label="Change what earns 1 point" currency={cafe.currency} value={text} onChange={(v) => (setText(v), setNote(null))} />
      <p className="muted pc-tight">Members at one table choose: split the points evenly, or a lucky draw for one of them. Points can’t be spent here yet: you decide what they are worth to your guests.</p>
      <SaveBar note={note} busy={busy} disabled={!dirty || bad} />
    </form>
  );
}
