import type { Metadata } from 'next';
import { Versus } from '../../../versus/Versus';

export const metadata: Metadata = { title: 'Solitaire versus', description: 'Play the same Solitaire deal as a friend, whenever you each like, and compare.' };

export default function VersusPage() {
  return <Versus />;
}
