import { z } from 'zod';

// What a cafe agrees to before its first admin gets in. The server keeps the words as they were on the day (cafe_agreements),
// so changing them here never changes what somebody signed. Give a changed text a new version.

export type Agreement = { version: string; intro: string; parts: { title: string; text: string[] }[] };

export const AGREEMENT: Agreement = {
  version: '2026-12-30',
  intro: 'This is an agreement between Card Table (“we”) and the cafe named above (“you”). By typing your name and tapping “I agree” you accept it for the cafe, and confirm that you are allowed to.',
  parts: [
    {
      title: '1. What you get',
      text: [
        'A Card Table page in your cafe’s name and colours, QR codes for your tables, the games, offers you write yourself, a view of your live tables, and numbers about how the tables are used.',
        'Card Table is new and still changing. We work to keep it running, but we can’t promise that it always will be.',
      ],
    },
    {
      title: '2. What it costs',
      text: ['It is free to start with. You owe nothing unless you and we have both agreed a price in writing first.'],
    },
    {
      title: '3. What we record at your tables',
      text: [
        'For each stay at a table: when it began and ended, how many phones joined and when, which games were played and for how long, offers shown and used, and the number of people and the bill amount if your staff enter them.',
        'These records have no guest names. Your staff can see the names guests typed while they are at the table.',
        'We delete the details (phones, games and offers) after 12 months. Each stay’s totals and bill stay.',
        'Card Table never takes payments. The bill screen only helps your staff; your own till and receipts are what count.',
      ],
    },
    {
      title: '4. Who may use the records',
      text: [
        'You may see and download your cafe’s records. We may see them to run and improve Card Table.',
        'We may share totals over many tables to show how game nights work. We won’t show your cafe’s own numbers to anyone else, or use your name or logo in our advertising, unless you say yes first.',
        'We never sell the records.',
      ],
    },
    {
      title: '5. What you take care of',
      text: [
        'Tell guests who ask that the tables are recorded as described here. Our privacy page says the same.',
        'Only use a logo, pictures and words that you have the right to use. They stay yours; you let us show them in Card Table.',
        'The offers you make are yours to honour, and so are the laws that apply to them and to your cafe.',
        'Put only your guest Wi-Fi in Card Table, never the network your till or office uses. Give staff links only to your own staff, and remove people who leave.',
      ],
    },
    {
      title: '6. Stopping',
      text: [
        'Either of us can end this at any time by telling the other in writing. We may pause a cafe’s page at once if it is misused.',
        'When it ends, your page and QR codes stop working. Ask us and we delete your cafe’s records within 30 days, unless the law makes us keep them.',
      ],
    },
    {
      title: '7. Changes and questions',
      text: [
        'If we want to change this agreement we ask you to accept the new one; until then this one counts.',
        'To reach us, answer the person who sent you the invite, or use the form on our Venues page.',
      ],
    },
  ],
};

/** What the invite sends along to accept it. */
export const AgreementSign = z.strictObject({ version: z.string().max(20), name: z.string().trim().min(2, 'type your full name').max(80) });
export type AgreementSign = z.infer<typeof AgreementSign>;
/** A signed one: `cafe` is the cafe's name that day. */
export type SignedAgreement = { cafe: string; agreement: Agreement; name: string; email: string; signedAt: string };
