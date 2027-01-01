'use client';
import { AGREEMENT, type Agreement, type AgreementSign, type SignedAgreement } from '@cardtable/schema';
import { type FormEvent, useState } from 'react';
import { PrintSheet } from './PrintSheet';
import { cafeApi } from './lib';
import { NoteLine, useAction } from './parts';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });

function Words({ cafe, agreement }: { cafe: string; agreement: Agreement }) {
  return (
    <>
      <p>
        <strong>For {cafe}</strong> · version {agreement.version}
      </p>
      <p>{agreement.intro}</p>
      {agreement.parts.map((p) => (
        <section key={p.title}>
          <h2>{p.title}</h2>
          {p.text.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </section>
      ))}
    </>
  );
}

/** The agreement as paper: signed, or with lines to sign on. */
function AgreementSheet({ cafe, agreement, signed, onClose }: { cafe: string; agreement: Agreement; signed?: SignedAgreement; onClose: () => void }) {
  return (
    <PrintSheet label="Agreement" print="Save as PDF" onClose={onClose} hint="Your print window opens. Pick “Save as PDF” there, or print it.">
      <article className="agreement-paper">
        <h1>Banter cafe agreement</h1>
        <Words cafe={cafe} agreement={agreement} />
        <footer>
          {signed ? (
            <>
              <p className="agreement-name">{signed.name}</p>
              <p className="ph-no-capture">
                Signed electronically for {cafe} on {when(signed.signedAt)}, by the account {signed.account}.
              </p>
            </>
          ) : (
            <p>Not signed yet.</p>
          )}
        </footer>
      </article>
    </PrintSheet>
  );
}

/** Before a cafe's first admin joins: read it, type your name, agree. */
export function AgreementForm({ cafe, onSign }: { cafe: string; onSign: (s: AgreementSign) => void }) {
  const [name, setName] = useState('');
  const [paper, setPaper] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSign({ version: AGREEMENT.version, name: name.trim() });
  };
  return (
    <form className="form agreement" onSubmit={submit}>
      <h1>Welcome, {cafe}</h1>
      <p className="lead">First, please read our agreement. Then type your name at the end to agree.</p>
      <button type="button" className="btn" onClick={() => setPaper(true)}>
        Save as PDF
      </button>
      <div className="agreement-text">
        <Words cafe={cafe} agreement={AGREEMENT} />
      </div>
      <label>
        Your full name, as your signature
        <input required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {name.trim() && (
        <p className="agreement-name" aria-hidden="true">
          {name.trim()}
        </p>
      )}
      <div className="start-bar">
        <button type="submit" className="primary" disabled={name.trim().length < 2}>
          I agree
        </button>
      </div>
      {paper && <AgreementSheet cafe={cafe} agreement={AGREEMENT} onClose={() => setPaper(false)} />}
    </form>
  );
}

/** The cafe's signed agreement, to read again or save. */
export function SignedLink({ cafeId }: { cafeId: string }) {
  const [signed, setSigned] = useState<SignedAgreement | null>(null);
  const { busy, note, run } = useAction();
  const open = () =>
    run(async () => {
      const r = await cafeApi<{ signed: SignedAgreement | null }>(cafeId, 'GET', '/agreement');
      setSigned(r.signed);
      if (!r.signed) return 'Nobody has signed the agreement yet. The cafe’s first admin signs it when they open their invite link.';
    });
  return (
    <>
      <button type="button" className="link" disabled={busy} onClick={() => void open()}>
        Your agreement
      </button>
      <NoteLine note={note} />
      {signed && <AgreementSheet cafe={signed.cafe} agreement={signed.agreement} signed={signed} onClose={() => setSigned(null)} />}
    </>
  );
}
