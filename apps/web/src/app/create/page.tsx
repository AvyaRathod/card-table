'use client';
import { useRouter } from 'next/navigation';
import { Create } from '../../lobby/Create';

export default function CreatePage() {
  const router = useRouter();
  return (
    <main className="home">
      <Create onCreated={(code) => router.push(`/room#${code}`)} />
    </main>
  );
}
